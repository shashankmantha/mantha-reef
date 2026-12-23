import * as assert from 'assert';

import { parseRule, RuleLoadError } from '../../scanner/ruleLoader';

const base = {
	id: 'MR-TEST',
	title: 'Test',
	severity: 'info',
	languages: ['*'],
	pattern: 'abc',
	explanation: 'x',
};

suite('rule loader', () => {
	test('accepts a minimal rule', () => {
		const rule = parseRule(base, 'test.yaml', 0);
		assert.strictEqual(rule.pattern.source, 'abc');
	});

	test('rejects bad severities, ids, flags and regexes', () => {
		assert.throws(() => parseRule({ ...base, severity: 'critical' }, 't.yaml', 0), RuleLoadError);
		assert.throws(() => parseRule({ ...base, id: 'lowercase' }, 't.yaml', 0), RuleLoadError);
		assert.throws(() => parseRule({ ...base, flags: 'g' }, 't.yaml', 0), RuleLoadError);
		assert.throws(() => parseRule({ ...base, pattern: '(' }, 't.yaml', 0), RuleLoadError);
		assert.throws(() => parseRule({ ...base, languages: 'python' }, 't.yaml', 0), RuleLoadError);
	});
});
