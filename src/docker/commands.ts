import * as vscode from 'vscode';

import { getChatEndpoint, getOllamaMode } from '../agent/endpoint';
import { listOllamaModels } from '../agent/ollamaModels';
import { pullOllamaModel } from '../agent/ollamaPull';
import { runDocker } from './dockerCli';
import {
	ContainerSettings,
	DEFAULT_CONTEXT_LENGTH,
	DEFAULT_DOCKER_PORT,
	DEFAULT_OLLAMA_IMAGE,
	GpuSetting,
	OllamaContainer,
} from './ollamaContainer';

const container = new OllamaContainer(runDocker);

const SUGGESTED_MODELS: vscode.QuickPickItem[] = [
	{ label: 'llama3.2:3b', description: '★ tool calling, best on a CPU, simpler answers' },
	{ label: 'qwen3:8b', description: '★ tool calling, reasons first, best with a GPU, needs about 8 GB of memory' },
	{ label: 'llama3.1:8b', description: '★ tool calling, needs about 8 GB of memory' },
];

function readSettings(): ContainerSettings {
	const config = vscode.workspace.getConfiguration('manthaReef');
	return {
		image: config.get<string>('docker.image', DEFAULT_OLLAMA_IMAGE),
		port: config.get<number>('docker.port', DEFAULT_DOCKER_PORT),
		gpu: config.get<GpuSetting>('docker.gpu', 'auto'),
		contextLength: config.get<number>('docker.contextLength', DEFAULT_CONTEXT_LENGTH),
	};
}

/** In Docker mode, makes sure the container is up before a question. Does nothing in local mode. */
export async function ensureOllamaReady(): Promise<void> {
	if (getOllamaMode() === 'docker') {
		await container.wake(readSettings().port);
	}
}

async function setMode(mode: 'local' | 'docker'): Promise<void> {
	await vscode.workspace
		.getConfiguration('manthaReef')
		.update('ollama.mode', mode, vscode.ConfigurationTarget.Global);
}

async function setModel(model: string): Promise<void> {
	const target = vscode.workspace.workspaceFolders?.length
		? vscode.ConfigurationTarget.Workspace
		: vscode.ConfigurationTarget.Global;
	await vscode.workspace.getConfiguration('manthaReef').update('modelName', model, target);
}

function withAbort<T>(
	title: string,
	task: (report: (message: string) => void, signal: AbortSignal) => Promise<T>
): Thenable<T> {
	return vscode.window.withProgress(
		{ location: vscode.ProgressLocation.Notification, title, cancellable: true },
		(progress, token) => {
			const controller = new AbortController();
			token.onCancellationRequested(() => controller.abort());
			return task(message => progress.report({ message }), controller.signal);
		}
	);
}

export function registerOllamaDocker(
	context: vscode.ExtensionContext,
	output: vscode.OutputChannel,
	onModelsChanged: () => void
): void {
	let busy = false;

	const command = (name: string, task: () => Promise<void>) =>
		vscode.commands.registerCommand(name, async () => {
			if (busy) {
				vscode.window.showInformationMessage('Mantha Reef: still working on the last Ollama command.');
				return;
			}
			busy = true;
			try {
				await task();
			} catch (error) {
				if (error instanceof Error && error.name === 'AbortError') {
					return;
				}
				const text = error instanceof Error ? error.message : String(error);
				output.appendLine(`Ollama: ${text}`);
				vscode.window.showErrorMessage(`Mantha Reef: ${text}`);
			} finally {
				busy = false;
				onModelsChanged();
			}
		});

	const pullModel = async () => {
		const other: vscode.QuickPickItem = { label: 'Other...', description: 'Type any model name from ollama.com/library' };
		const picked = await vscode.window.showQuickPick([...SUGGESTED_MODELS, other], {
			title: `Download a model into ${getOllamaMode() === 'docker' ? 'Ollama in Docker' : 'local Ollama'}`,
			placeHolder: '★ models can run scans themselves',
			ignoreFocusOut: true,
		});
		const model = picked === other
			? (await vscode.window.showInputBox({ title: 'Ollama model name', placeHolder: 'qwen3:8b', ignoreFocusOut: true }))?.trim()
			: picked?.label;
		if (!model) {
			return;
		}
		await ensureOllamaReady();
		await withAbort(`Downloading ${model}`, (report, signal) =>
			pullOllamaModel(
				getChatEndpoint(),
				model,
				({ status, percent }) => report(percent === undefined ? status : `${status} (${percent}%)`),
				signal
			)
		);
		await setModel(model);
		vscode.window.showInformationMessage(`Mantha Reef: ${model} is ready and selected.`);
	};

	const start = async () => {
		const result = await withAbort('Ollama in Docker', (report, signal) =>
			container.start(readSettings(), {
				signal,
				onProgress: report,
				confirmImagePull: async image => {
					const choice = await vscode.window.showInformationMessage(
						`Download the ${image} Docker image?`,
						{
							modal: true,
							detail: 'It is several GB, and models are downloaded separately.' +
								(process.platform === 'darwin'
									? ' On a Mac, Docker cannot use the GPU, so answers will be much slower than with the Ollama app.'
									: ''),
						},
						'Download'
					);
					return choice === 'Download';
				},
			})
		);
		if (!result.started) {
			return;
		}
		await setMode('docker');
		output.appendLine(`Ollama is running in Docker at ${result.endpoint} (${result.gpu === 'none' ? 'CPU' : `${result.gpu} GPU`}).`);

		// The container has its own model store, so the selected model may not be in it.
		const selected = vscode.workspace.getConfiguration('manthaReef').get<string>('modelName', 'deepseek-r1:7b');
		const installed = (await listOllamaModels(result.endpoint)).map(model => model.name);
		if (installed.includes(selected) || installed.includes(`${selected}:latest`)) {
			vscode.window.showInformationMessage(`Mantha Reef: Ollama is running in Docker with ${selected}.`);
		} else if (installed.length === 0) {
			await pullModel();
		} else {
			vscode.window.showInformationMessage(
				`Mantha Reef: Ollama is running in Docker, but ${selected} is not in it. Pick another model in the chat panel, or run "Mantha Reef: Download Ollama Model".`
			);
		}
	};

	const stop = async () => {
		const stopped = await container.stop();
		// Not awaited: the message can stay open, and must not block other commands.
		void vscode.window.showInformationMessage(
			stopped
				? 'Mantha Reef: the Ollama container is stopped. Its models are kept.'
				: 'Mantha Reef: the Ollama container was not running.',
			...(getOllamaMode() === 'docker' ? ['Use Local Ollama'] : [])
		).then(async choice => {
			if (choice) {
				await setMode('local');
			}
		});
	};

	context.subscriptions.push(
		command('manthaReef.startOllamaDocker', start),
		command('manthaReef.stopOllamaDocker', stop),
		command('manthaReef.pullModel', pullModel),
		vscode.workspace.onDidChangeConfiguration(event => {
			if (['ollama.mode', 'docker.port', 'modelEndpoint'].some(key => event.affectsConfiguration(`manthaReef.${key}`))) {
				onModelsChanged();
			}
		})
	);
}
