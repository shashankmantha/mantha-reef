import * as vscode from 'vscode';

import { containerChatEndpoint, DEFAULT_DOCKER_PORT } from '../docker/ollamaContainer';

export type OllamaMode = 'local' | 'docker';

export function getOllamaMode(): OllamaMode {
	return vscode.workspace.getConfiguration('manthaReef').get<string>('ollama.mode', 'local') === 'docker'
		? 'docker'
		: 'local';
}

/** The chat endpoint in use: the managed container in Docker mode, otherwise manthaReef.modelEndpoint. */
export function getChatEndpoint(): string {
	const config = vscode.workspace.getConfiguration('manthaReef');
	return getOllamaMode() === 'docker'
		? containerChatEndpoint(config.get<number>('docker.port', DEFAULT_DOCKER_PORT))
		: config.get<string>('modelEndpoint', 'http://localhost:11434/api/chat');
}
