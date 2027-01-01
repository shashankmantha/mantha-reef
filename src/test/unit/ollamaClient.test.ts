import * as assert from 'assert';
import * as http from 'http';
import { AddressInfo } from 'net';

import { askOllama, chatOllama, ToolsNotSupportedError } from '../../agent/ollamaClient';

const TOOL = { type: 'function' as const, function: { name: 't', description: 'd', parameters: {} } };

suite('Ollama client', () => {
	async function withServer<T>(status: number, reply: string, use: (endpoint: string, requests: string[]) => Promise<T>) {
		const requests: string[] = [];
		const server = http.createServer((request, response) => {
			let body = '';
			request.on('data', chunk => { body += chunk; });
			request.on('end', () => {
				requests.push(body);
				response.writeHead(status).end(reply);
			});
		});
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
		try {
			return await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat`, requests);
		} finally {
			server.close();
		}
	}

	test('sends the prompt and returns the answer, with non-ASCII text intact', async () => {
		await withServer(200, '{"message":{"role":"assistant","content":"héllo ★"}}', async (endpoint, requests) => {
			assert.strictEqual(await askOllama(endpoint, 'm', 'naïve?'), 'héllo ★');
			assert.deepStrictEqual(JSON.parse(requests[0]), {
				model: 'm', stream: false, messages: [{ role: 'user', content: 'naïve?' }],
			});
		});
	});

	test('returns tool calls, and tells missing tool support from other errors', async () => {
		await withServer(200, '{"message":{"content":"","tool_calls":[{"function":{"name":"t"}}]}}', async endpoint => {
			assert.strictEqual((await chatOllama(endpoint, 'm', [], [TOOL])).tool_calls?.[0].function.name, 't');
		});
		await withServer(400, '{"error":"m does not support tools"}', async endpoint => {
			await assert.rejects(chatOllama(endpoint, 'm', [], [TOOL]), ToolsNotSupportedError);
		});
		await withServer(404, '{"error":"model \\"m\\" not found"}', async endpoint => {
			await assert.rejects(chatOllama(endpoint, 'm', []), /404 Not Found[\s\S]*not found/);
		});
	});

	test('explains when Ollama is not reachable', async () => {
		await assert.rejects(chatOllama('http://127.0.0.1:1/api/chat', 'm', []), /Failed to reach Ollama/);
	});
});
