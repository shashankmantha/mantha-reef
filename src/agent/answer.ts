import * as vscode from 'vscode';

import { ensureOllamaReady } from '../docker/commands';
import { runAgent, ToolHost } from './agentLoop';
import { askOllama, chatOllama, ToolsNotSupportedError } from './ollamaClient';
import { modelSupportsTools } from './ollamaModels';

/** Per endpoint and model: false once we know the model can't call tools. */
const toolSupport = new Map<string, boolean | undefined>();

async function supportsTools(endpoint: string, model: string): Promise<boolean | undefined> {
	const key = `${endpoint}\n${model}`;
	if (!toolSupport.has(key)) {
		toolSupport.set(key, await modelSupportsTools(endpoint, model));
	}
	return toolSupport.get(key);
}

export interface AnswerOptions {
	endpoint: string;
	model: string;
	prompt: string;
	host: ToolHost;
	onToolCall?(name: string): void;
}

/**
 * Answers with the agent (tool calling) when it's switched on and the model
 * can call tools, otherwise with a single plain chat request, as before.
 * Findings are already in the prompt, so plain chat still works.
 */
export async function answerQuestion(options: AnswerOptions): Promise<string> {
	const { endpoint, model, prompt } = options;
	await ensureOllamaReady();
	const enabled = vscode.workspace.getConfiguration('manthaReef').get<boolean>('agent.enabled', true);
	if (!enabled || (await supportsTools(endpoint, model)) === false) {
		return askOllama(endpoint, model, prompt);
	}

	const maxSteps = vscode.workspace.getConfiguration('manthaReef').get<number>('agent.maxSteps', 6);
	try {
		const result = await runAgent({
			chat: (messages, tools) => chatOllama(endpoint, model, messages, tools),
			host: options.host,
			userPrompt: prompt,
			maxSteps,
			events: { onToolCall: name => options.onToolCall?.(name) },
		});
		return result.answer;
	} catch (error) {
		if (error instanceof ToolsNotSupportedError) {
			toolSupport.set(`${endpoint}\n${model}`, false);
			return askOllama(endpoint, model, prompt);
		}
		throw error;
	}
}
