import { OllamaChatResponse } from '../types';

export async function askOllama(
	endpoint: string,
	model: string,
	prompt: string
): Promise<string> {
	let response: Response;

	try {
		response = await fetch(endpoint, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({
				model,
				stream: false,
				messages: [
					{
						role: 'user',
						content: prompt,
					},
				],
			}),
		});
	} catch (error) {
		throw new Error(
			`Failed to reach Ollama at ${endpoint} using model "${model}". ` +
			`Ollama may be stopped, the model may have failed to load, or the request may have been closed. ` +
			`${error instanceof Error ? error.message : String(error)}`
		);
	}

	if (!response.ok) {
		const errorBody = await response.text().catch(() => '');

		throw new Error(
			`Ollama request failed for model "${model}": ${response.status} ${response.statusText}` +
			(errorBody ? `\n\n${errorBody}` : '')
		);
	}

	const data = await response.json() as OllamaChatResponse;

	if (!data.message?.content) {
		throw new Error(`Ollama response from model "${model}" did not include message.content.`);
	}

	return data.message.content;
}

export interface OllamaToolCall {
	function: {
		name: string;
		arguments?: Record<string, unknown> | string;
	};
}

export interface OllamaMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string;
	tool_calls?: OllamaToolCall[];
	tool_name?: string;
}

export interface OllamaTool {
	type: 'function';
	function: {
		name: string;
		description: string;
		parameters: Record<string, unknown>;
	};
}

export class ToolsNotSupportedError extends Error {}

/** One /api/chat round trip with a message list and, optionally, tools. */
export async function chatOllama(
	endpoint: string,
	model: string,
	messages: OllamaMessage[],
	tools?: OllamaTool[]
): Promise<OllamaMessage> {
	let response: Response;

	try {
		response = await fetch(endpoint, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ model, stream: false, messages, ...(tools && tools.length > 0 ? { tools } : {}) }),
		});
	} catch (error) {
		throw new Error(
			`Failed to reach Ollama at ${endpoint} using model "${model}". ` +
			`${error instanceof Error ? error.message : String(error)}`
		);
	}

	if (!response.ok) {
		const errorBody = await response.text().catch(() => '');
		if (tools && /does not support tools/i.test(errorBody)) {
			throw new ToolsNotSupportedError(`Model "${model}" does not support tools.`);
		}
		throw new Error(
			`Ollama request failed for model "${model}": ${response.status} ${response.statusText}` +
			(errorBody ? `\n\n${errorBody}` : '')
		);
	}

	const data = await response.json() as { message?: OllamaMessage };
	if (!data.message) {
		throw new Error(`Ollama response from model "${model}" did not include a message.`);
	}
	return {
		role: 'assistant',
		content: data.message.content ?? '',
		tool_calls: data.message.tool_calls,
	};
}
