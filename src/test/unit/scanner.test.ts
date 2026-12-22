import * as assert from 'assert';

import { scanText } from '../../scanner/engine';
import { BUILTIN_RULES } from '../../scanner/rules/builtin';

suite('scanner engine', () => {
	test('finds an AWS key in any language', () => {
		const result = scanText('const key = "AKIAABCDEFGHIJKLMNOP";', BUILTIN_RULES, { languageId: 'plaintext' });
		assert.deepStrictEqual(result.findings.map(f => f.ruleId), ['MR-SECRET-AWS-KEY']);
		assert.strictEqual(result.findings[0].startColumn, 13);
	});

	test('only applies language rules to their languages', () => {
		assert.strictEqual(scanText('eval(input)', BUILTIN_RULES, { languageId: 'python' }).findings.length, 0);
		assert.strictEqual(scanText('eval(input)', BUILTIN_RULES, { languageId: 'javascript' }).findings.length, 1);
	});

	test('honours ignore comments on the same or previous line', () => {
		const same = 'eval(x) // mantha-reef-ignore MR-JS-EVAL';
		const above = '// mantha-reef-ignore\neval(x)';
		const other = 'eval(x) // mantha-reef-ignore MR-TLS-VERIFY-OFF';
		assert.strictEqual(scanText(same, BUILTIN_RULES, { languageId: 'javascript' }).findings.length, 0);
		assert.strictEqual(scanText(above, BUILTIN_RULES, { languageId: 'javascript' }).findings.length, 0);
		assert.strictEqual(scanText(other, BUILTIN_RULES, { languageId: 'javascript' }).findings.length, 1);
	});

	test('reports truncation instead of looking clean', () => {
		const result = scanText('a\nb\nc', BUILTIN_RULES, { languageId: 'plaintext', maxLines: 2 });
		assert.strictEqual(result.linesScanned, 2);
		assert.ok(result.truncatedReason);
	});

	test('catches indicators ported from Mantha Ray', () => {
		const text = 'url = "stratum+tcp://pool.example:3333"\nrun("powershell -enc AAAA")';
		const ids = scanText(text, BUILTIN_RULES, { languageId: 'python' }).findings.map(f => f.ruleId);
		assert.deepStrictEqual(ids, ['MR-IOC-MINER-POOL', 'MR-IOC-LOLBIN']);
	});
});
