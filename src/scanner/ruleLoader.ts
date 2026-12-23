import * as fs from 'fs';
import * as path from 'path';
import { load } from 'js-yaml';

import { Rule, Severity } from './types';

/** Pure module (no vscode import) so the unit tests can load the shipped rules. */

const SEVERITIES: readonly Severity[] = ['threat', 'suspicious', 'info'];
const ID_RE = /^MR-[A-Z0-9-]{2,64}$/;
const ALLOWED_FLAGS = /^[imsu]*$/;

export interface RuleExamples {
	match: string[];
	noMatch: string[];
}

export interface LoadedRule extends Rule {
	file: string;
	examples?: RuleExamples;
}

export class RuleLoadError extends Error {}

function requireString(value: unknown, field: string, where: string): string {
	if (typeof value !== 'string' || value.trim() === '') {
		throw new RuleLoadError(`${where}: "${field}" must be a non-empty string`);
	}
	return value;
}

function optionalString(value: unknown, field: string, where: string): string | undefined {
	return value === undefined || value === null ? undefined : requireString(value, field, where);
}

function stringList(value: unknown, field: string, where: string): string[] {
	if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
		throw new RuleLoadError(`${where}: "${field}" must be a list of strings`);
	}
	return value as string[];
}

function compile(source: string, flags: string, field: string, where: string): RegExp {
	if (!ALLOWED_FLAGS.test(flags)) {
		throw new RuleLoadError(`${where}: flags may only use i, m, s and u`);
	}
	try {
		return new RegExp(source, flags);
	} catch (error) {
		throw new RuleLoadError(`${where}: "${field}" is not a valid regular expression: ${String(error)}`);
	}
}

export function parseRule(raw: unknown, file: string, index: number): LoadedRule {
	const where = `${path.basename(file)} rule ${index + 1}`;
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		throw new RuleLoadError(`${where}: each rule must be a mapping`);
	}
	const r = raw as Record<string, unknown>;
	const id = requireString(r.id, 'id', where);
	const at = `${path.basename(file)} ${id}`;
	if (!ID_RE.test(id)) {
		throw new RuleLoadError(`${at}: id must look like MR-SOMETHING`);
	}
	const severity = requireString(r.severity, 'severity', at) as Severity;
	if (!SEVERITIES.includes(severity)) {
		throw new RuleLoadError(`${at}: severity must be one of ${SEVERITIES.join(', ')}`);
	}
	const flags = optionalString(r.flags, 'flags', at) ?? '';
	const unless = optionalString(r.unless, 'unless', at);

	let examples: RuleExamples | undefined;
	if (r.examples !== undefined) {
		if (!r.examples || typeof r.examples !== 'object') {
			throw new RuleLoadError(`${at}: "examples" must be a mapping`);
		}
		const e = r.examples as Record<string, unknown>;
		examples = {
			match: e.match === undefined ? [] : stringList(e.match, 'examples.match', at),
			noMatch: e.noMatch === undefined ? [] : stringList(e.noMatch, 'examples.noMatch', at),
		};
	}

	return {
		id,
		title: requireString(r.title, 'title', at),
		severity,
		cwe: optionalString(r.cwe, 'cwe', at),
		languages: stringList(r.languages, 'languages', at),
		pattern: compile(requireString(r.pattern, 'pattern', at), flags, 'pattern', at),
		unless: unless === undefined ? undefined : compile(unless, flags, 'unless', at),
		explanation: requireString(r.explanation, 'explanation', at),
		fix: optionalString(r.fix, 'fix', at),
		file,
		examples,
	};
}

export function loadRuleFile(file: string): LoadedRule[] {
	const parsed = load(fs.readFileSync(file, 'utf8'), { filename: file });
	if (parsed === undefined || parsed === null) {
		return [];
	}
	if (!Array.isArray(parsed)) {
		throw new RuleLoadError(`${path.basename(file)}: the file must be a list of rules`);
	}
	return parsed.map((raw, index) => parseRule(raw, file, index));
}

/** Loads every .yaml / .yml file in a folder, in name order. Duplicate ids are an error. */
export function loadRuleDirectory(directory: string): LoadedRule[] {
	const files = fs
		.readdirSync(directory)
		.filter(name => /\.ya?ml$/i.test(name))
		.sort()
		.map(name => path.join(directory, name));
	const rules = files.flatMap(loadRuleFile);
	const seen = new Set<string>();
	for (const rule of rules) {
		if (seen.has(rule.id)) {
			throw new RuleLoadError(`duplicate rule id ${rule.id}`);
		}
		seen.add(rule.id);
	}
	return rules;
}
