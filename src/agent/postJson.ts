import * as http from 'http';
import * as https from 'https';

export interface JsonReply {
	ok: boolean;
	status: number;
	statusText: string;
	body: string;
}

/**
 * POSTs JSON and waits for the reply as long as it takes. fetch() gives up when
 * no headers arrive for 5 minutes, and Ollama sends none until its answer is
 * complete, which can take longer than that on a CPU.
 */
export function postJson(url: string, payload: unknown): Promise<JsonReply> {
	return new Promise((resolve, reject) => {
		const target = new URL(url);
		const request = (target.protocol === 'https:' ? https : http).request(
			target,
			{ method: 'POST', headers: { 'Content-Type': 'application/json' } },
			response => {
				let body = '';
				response.setEncoding('utf8');
				response.on('data', (text: string) => { body += text; });
				response.on('error', reject);
				response.on('end', () => {
					const status = response.statusCode ?? 0;
					resolve({ ok: status >= 200 && status < 300, status, statusText: response.statusMessage ?? '', body });
				});
			}
		);
		request.on('error', reject);
		request.end(JSON.stringify(payload));
	});
}
