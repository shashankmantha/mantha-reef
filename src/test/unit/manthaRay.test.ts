import * as assert from 'assert';

import {
	parseFinalLine,
	parseProgressLine,
	realClamavFindings,
	statusRank,
	summarizeReport,
} from '../../mantharay/contract';

suite('Mantha Ray contract', () => {
	test('ranks suspicious_capabilities between needs_review and high_concern', () => {
		assert.ok(statusRank('suspicious_capabilities') > statusRank('needs_review'));
		assert.ok(statusRank('suspicious_capabilities') < statusRank('high_concern'));
		assert.strictEqual(statusRank('something_new'), -1);
	});

	test('skips queue lines and unknown types instead of failing', () => {
		assert.strictEqual(parseProgressLine('{"type":"queue","stage":"capa","files":[]}'), undefined);
		assert.strictEqual(parseProgressLine('not json'), undefined);
		const event = parseProgressLine('{"type":"progress","stage":"yara","status":"running","message":"x"}');
		assert.strictEqual(event?.stage, 'yara');
	});

	test('accepts only well-formed case ids in the final line', () => {
		assert.deepStrictEqual(parseFinalLine('{"ok":true,"case_id":"case-20261216T223000Z-0123abcd","status":"needs_review"}'), {
			ok: true,
			case_id: 'case-20261216T223000Z-0123abcd',
			status: 'needs_review',
		});
		assert.strictEqual(parseFinalLine('{"ok":true,"case_id":"../../etc","status":"x"}'), undefined);
		assert.deepStrictEqual(parseFinalLine('{"ok":false,"error":"boom"}'), { ok: false, error: 'boom' });
	});

	test('drops ClamAV limit alerts', () => {
		const kept = realClamavFindings([
			{ relative_path: 'big.bin', signature: 'Heuristics.Limits.Exceeded.MaxFileSize' },
			{ relative_path: 'bad.exe', signature: 'Win.Trojan.Example' },
		]);
		assert.deepStrictEqual(kept.map(f => f.relative_path), ['bad.exe']);
	});

	test('marks targeted reports as partial', () => {
		const whole = summarizeReport({ schema_version: '0.2.15', status: 'no_indicators_detected', selection: null });
		const targeted = summarizeReport({ schema_version: '0.2.15', status: 'no_indicators_detected', selection: { patterns: ['a'] } });
		assert.strictEqual(whole.partial, false);
		assert.strictEqual(targeted.partial, true);
		assert.strictEqual(summarizeReport({ schema_version: '0.3.0', status: 'x' }).schemaVerified, false);
	});
});
