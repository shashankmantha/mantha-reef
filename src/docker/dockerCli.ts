import { spawn } from 'child_process';

export interface DockerResult {
	code: number;
	stdout: string;
	stderr: string;
}

export interface DockerRunOptions {
	signal?: AbortSignal;
	onLine?(line: string): void;
}

/** Runs `docker <args>`. Injected into OllamaContainer so tests need no Docker. */
export type DockerRunner = (args: string[], options?: DockerRunOptions) => Promise<DockerResult>;

export class DockerNotFoundError extends Error {
	constructor() {
		super('The docker command was not found. Install Docker Desktop or Docker Engine, then try again.');
	}
}

/** Arguments go straight to the docker binary; no shell is involved. */
export const runDocker: DockerRunner = (args, options = {}) =>
	new Promise((resolve, reject) => {
		const child = spawn('docker', args, {
			stdio: ['ignore', 'pipe', 'pipe'],
			signal: options.signal,
			windowsHide: true,
		});
		let stdout = '';
		let stderr = '';
		let partial = '';
		child.stdout.setEncoding('utf8').on('data', (text: string) => {
			stdout += text;
			if (options.onLine) {
				const lines = (partial + text).split(/\r?\n/);
				partial = lines.pop() ?? '';
				lines.filter(Boolean).forEach(options.onLine);
			}
		});
		child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr += text; });
		child.on('error', error =>
			reject((error as NodeJS.ErrnoException).code === 'ENOENT' ? new DockerNotFoundError() : error)
		);
		child.on('close', code => resolve({ code: code ?? 1, stdout, stderr }));
	});
