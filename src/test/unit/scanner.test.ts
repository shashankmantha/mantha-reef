import * as assert from 'assert';
import * as path from 'path';

import { scanText } from '../../scanner/engine';
import { LoadedRule, loadRuleDirectory } from '../../scanner/ruleLoader';

// out/test/unit -> repository root
const RULES_DIR = path.resolve(__dirname, '..', '..', '..', 'rules');

function languageFor(rule: LoadedRule): string {
	return rule.languages.includes('*') ? 'plaintext' : rule.languages[0];
}

suite('shipped rules', () => {
	const rules = loadRuleDirectory(RULES_DIR);

	test('load, compile and have unique ids', () => {
		assert.ok(rules.length >= 30, `expected at least 30 rules, got ${rules.length}`);
	});

	test('every rule has at least one match and one noMatch example', () => {
		for (const rule of rules) {
			assert.ok(rule.examples && rule.examples.match.length > 0, `${rule.id} has no match example`);
			assert.ok(rule.examples && rule.examples.noMatch.length > 0, `${rule.id} has no noMatch example`);
		}
	});

	for (const rule of rules) {
		test(`${rule.id} examples`, () => {
			const languageId = languageFor(rule);
			for (const text of rule.examples?.match ?? []) {
				const ids = scanText(text, [rule], { languageId }).findings.map(f => f.ruleId);
				assert.ok(ids.includes(rule.id), `${rule.id} should match: ${text}`);
			}
			for (const text of rule.examples?.noMatch ?? []) {
				const ids = scanText(text, [rule], { languageId }).findings.map(f => f.ruleId);
				assert.ok(!ids.includes(rule.id), `${rule.id} should not match: ${text}`);
			}
		});
	}
});

suite('scanner engine', () => {
	const rules = loadRuleDirectory(RULES_DIR);

	test('finds an AWS key in any language', () => {
		const result = scanText('const key = "AKIAABCDEFGHIJKLMNOP";', rules, { languageId: 'plaintext' });
		assert.deepStrictEqual(result.findings.map(f => f.ruleId), ['MR-SECRET-AWS-KEY']);
		assert.strictEqual(result.findings[0].startColumn, 13);
	});

	test('only applies language rules to their languages', () => {
		const jsOnly = rules.filter(r => r.id === 'MR-JS-EVAL');
		assert.strictEqual(scanText('eval(input)', jsOnly, { languageId: 'python' }).findings.length, 0);
		assert.strictEqual(scanText('eval(input)', jsOnly, { languageId: 'javascript' }).findings.length, 1);
	});

	test('honours ignore comments on the same or previous line', () => {
		const js = { languageId: 'javascript' };
		assert.strictEqual(scanText('eval(x) // mantha-reef-ignore MR-JS-EVAL', rules, js).findings.length, 0);
		assert.strictEqual(scanText('// mantha-reef-ignore\neval(x)', rules, js).findings.length, 0);
		assert.strictEqual(scanText('eval(x) // mantha-reef-ignore MR-TLS-VERIFY-OFF', rules, js).findings.length, 1);
	});

	test('reports truncation instead of looking clean', () => {
		const result = scanText('a\nb\nc', rules, { languageId: 'plaintext', maxLines: 2 });
		assert.strictEqual(result.linesScanned, 2);
		assert.ok(result.truncatedReason);
	});
});
