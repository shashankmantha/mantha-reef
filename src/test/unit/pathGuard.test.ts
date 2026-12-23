import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { resolveInsideWorkspace } from '../../agent/pathGuard';

suite('agent path guard', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reef-guard-'));
	const workspace = path.join(root, 'ws');
	const outside = path.join(root, 'secret.txt');
	fs.mkdirSync(path.join(workspace, 'src'), { recursive: true });
	fs.writeFileSync(path.join(workspace, 'src', 'a.py'), 'x');
	fs.writeFileSync(outside, 'secret');
	fs.symlinkSync(outside, path.join(workspace, 'link.txt'));

	suiteTeardown(() => fs.rmSync(root, { recursive: true, force: true }));

	test('resolves files inside the workspace', () => {
		assert.strictEqual(resolveInsideWorkspace('src/a.py', [workspace]), fs.realpathSync(path.join(workspace, 'src', 'a.py')));
	});

	test('refuses .., absolute paths and symlinks that leave the workspace', () => {
		assert.strictEqual(resolveInsideWorkspace('../secret.txt', [workspace]), undefined);
		assert.strictEqual(resolveInsideWorkspace(outside, [workspace]), undefined);
		assert.strictEqual(resolveInsideWorkspace('link.txt', [workspace]), undefined);
		assert.strictEqual(resolveInsideWorkspace('missing.py', [workspace]), undefined);
		assert.strictEqual(resolveInsideWorkspace('', [workspace]), undefined);
	});
});
