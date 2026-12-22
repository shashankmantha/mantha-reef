import { Finding, Rule, ScanResult } from './types';

const IGNORE_RE = /mantha-reef-ignore(?:\s+([A-Za-z0-9_,\- ]+))?/;
const MAX_LINE_LENGTH = 4000;
const MAX_MATCH_TEXT = 120;

export interface ScanOptions {
	languageId: string;
	maxLines?: number;
}

function appliesTo(rule: Rule, languageId: string): boolean {
	return rule.languages.includes('*') || rule.languages.includes(languageId);
}

/** True when `line` or the line above carries an ignore comment for this rule (or for all rules). */
function isIgnored(lines: string[], index: number, ruleId: string): boolean {
	for (const candidate of [lines[index], index > 0 ? lines[index - 1] : undefined]) {
		if (candidate === undefined) {
			continue;
		}
		const match = IGNORE_RE.exec(candidate);
		if (!match) {
			continue;
		}
		if (!match[1]) {
			return true;
		}
		const ids = match[1].split(/[\s,]+/).filter(Boolean);
		if (ids.includes(ruleId)) {
			return true;
		}
	}
	return false;
}

export function scanText(text: string, rules: Rule[], options: ScanOptions): ScanResult {
	const lines = text.split(/\r?\n/);
	const maxLines = options.maxLines ?? 20000;
	const active = rules.filter(rule => appliesTo(rule, options.languageId));
	const findings: Finding[] = [];
	const limit = Math.min(lines.length, maxLines);

	for (let index = 0; index < limit; index++) {
		const line = lines[index].length > MAX_LINE_LENGTH ? lines[index].slice(0, MAX_LINE_LENGTH) : lines[index];

		for (const rule of active) {
			if (rule.unless && rule.unless.test(line)) {
				continue;
			}
			const pattern = new RegExp(rule.pattern.source, rule.pattern.flags.replace(/[gy]/g, '') + 'g');
			let match: RegExpExecArray | null;
			while ((match = pattern.exec(line)) !== null) {
				if (match[0].length === 0) {
					pattern.lastIndex++;
					continue;
				}
				if (!isIgnored(lines, index, rule.id)) {
					findings.push({
						ruleId: rule.id,
						title: rule.title,
						severity: rule.severity,
						cwe: rule.cwe,
						line: index,
						startColumn: match.index,
						endColumn: match.index + match[0].length,
						match: match[0].slice(0, MAX_MATCH_TEXT),
						explanation: rule.explanation,
						fix: rule.fix,
					});
				}
			}
		}
	}

	return {
		findings,
		linesScanned: limit,
		totalLines: lines.length,
		truncatedReason: limit < lines.length ? `only the first ${limit} of ${lines.length} lines were scanned` : undefined,
	};
}
