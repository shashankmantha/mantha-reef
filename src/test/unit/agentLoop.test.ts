import * as assert from 'assert';

import { AGENT_TOOLS, runAgent, ToolHost } from '../../agent/agentLoop';
import type { OllamaMessage, OllamaTool } from '../../agent/ollamaClient';

function fakeHost(log: string[]): ToolHost {
	return {
		scanFile: async path => { log.push(`scan_file:${path ?? ''}`); return 'Scanned a.py. - [threat] MR-X at a.py:3'; },
		scanWorkspace: async () => { log.push('scan_workspace'); return 'Fully checked 2 of 2 files.'; },
		listFindings: async () => { log.push('list_findings'); return 'none'; },
		findingDetails: async ({ path, line }) => { log.push(`finding_details:${path}:${line}`); return 'details'; },
		readFile: async ({ path }) => { log.push(`read_file:${path}`); return 'x'.repeat(50000); },
	};
}

function scripted(replies: OllamaMessage[]) {
	const seen: { messages: OllamaMessage[]; tools?: OllamaTool[] }[] = [];
	return {
		seen,
		chat: async (messages: OllamaMessage[], tools?: OllamaTool[]) => {
			seen.push({ messages: [...messages], tools });
			const reply = replies.shift();
			assert.ok(reply, 'model asked more times than scripted');
			return reply;
		},
	};
}

suite('agent loop', () => {
	test('offers the five read-only tools', () => {
		assert.deepStrictEqual(
			AGENT_TOOLS.map(t => t.function.name),
			['scan_file', 'scan_workspace', 'list_findings', 'finding_details', 'read_file']
		);
	});

	test('runs the tools the model calls and returns its final answer', async () => {
		const log: string[] = [];
		const model = scripted([
			{ role: 'assistant', content: '', tool_calls: [{ function: { name: 'scan_workspace', arguments: {} } }] },
			{ role: 'assistant', content: '', tool_calls: [{ function: { name: 'finding_details', arguments: '{"path":"a.py","line":"3"}' } }] },
			{ role: 'assistant', content: 'One real issue in a.py line 3.' },
		]);
		const result = await runAgent({ chat: model.chat, host: fakeHost(log), userPrompt: 'any vulns?' });
		assert.strictEqual(result.answer, 'One real issue in a.py line 3.');
		assert.deepStrictEqual(log, ['scan_workspace', 'finding_details:a.py:3']);
		const toolMessage = model.seen[1].messages.at(-1);
		assert.strictEqual(toolMessage?.role, 'tool');
		assert.strictEqual(toolMessage?.tool_name, 'scan_workspace');
	});

	test('reports unknown tools and bad arguments to the model instead of throwing', async () => {
		const model = scripted([
			{ role: 'assistant', content: '', tool_calls: [
				{ function: { name: 'delete_everything', arguments: {} } },
				{ function: { name: 'read_file', arguments: {} } },
			] },
			{ role: 'assistant', content: 'done' },
		]);
		await runAgent({ chat: model.chat, host: fakeHost([]), userPrompt: 'q' });
		const results = model.seen[1].messages.filter(m => m.role === 'tool').map(m => m.content);
		assert.match(results[0], /no tool named/);
		assert.match(results[1], /needs path/);
	});

	test('caps large tool results', async () => {
		const model = scripted([
			{ role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'big' } } }] },
			{ role: 'assistant', content: 'ok' },
		]);
		await runAgent({ chat: model.chat, host: fakeHost([]), userPrompt: 'q' });
		const content = model.seen[1].messages.at(-1)?.content ?? '';
		assert.ok(content.length < 13000);
		assert.match(content, /result cut/);
	});

	test('withholds tools on the last step so the model must answer', async () => {
		const loop = { role: 'assistant' as const, content: '', tool_calls: [{ function: { name: 'list_findings', arguments: {} } }] };
		const model = scripted([loop, loop, { role: 'assistant', content: 'final' }]);
		const result = await runAgent({ chat: model.chat, host: fakeHost([]), userPrompt: 'q', maxSteps: 3 });
		assert.strictEqual(result.answer, 'final');
		assert.ok(model.seen[0].tools && model.seen[1].tools);
		assert.strictEqual(model.seen[2].tools, undefined);
	});
});
