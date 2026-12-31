import * as vscode from 'vscode';

import { answerQuestion } from './agent/answer';
import { WorkspaceToolHost } from './agent/workspaceToolHost';
import { buildCurrentFilePrompt, buildWorkspacePrompt } from './agent/prompts';
import { getActiveDocument, getWorkspaceName } from './documents/activeDocument';
import { createFilePayload } from './documents/filePayload';
import { createWorkspacePayloads, getWorkspaceRootName } from './documents/workspacePayload';
import { getChatWebviewHtml } from './ui/chatWebview';
import { listOllamaModelsWithCapabilities } from './agent/ollamaModels';
import { createNonce } from './ui/nonce';
import { registerScanner } from './scanner/diagnostics';
import { formatFindingsForPrompt } from './agent/findingsContext';
import { registerExplainFinding } from './agent/explainFinding';
import { getChatEndpoint } from './agent/endpoint';
import { registerOllamaDocker } from './docker/commands';

import {
	addChatTurn,
	createNewChatSession,
	formatChatHistoryForPrompt,
	getActiveChatSession,
	getChatHistory,
	getChatSessions,
	switchChatSession,
} from './memory/chatHistory';

export function activate(context: vscode.ExtensionContext) {
	console.log('Mantha Reef extension is now active');

	const output = vscode.window.createOutputChannel('Mantha Reef');
	const scanner = registerScanner(context, output);
	const store = scanner.store;

	const fileFindingsText = (uri: vscode.Uri) =>
		formatFindingsForPrompt([{ path: vscode.workspace.asRelativePath(uri, false), findings: store.findingsFor(uri) }]);

	const workspaceFindingsText = () =>
		formatFindingsForPrompt(
			store.all().map(entry => ({ path: vscode.workspace.asRelativePath(entry.uri, false), findings: entry.findings }))
		) + '\n(Only files scanned so far are included. Run Mantha Reef: Scan Workspace for full coverage.)';

	let chatPanel: vscode.WebviewPanel | undefined;
	let refreshPanelModels: (() => void) | undefined;

	// Reads lastActiveTextEditor (declared below) only when a tool runs, after activation.
	const toolHost = new WorkspaceToolHost(scanner, () => getActiveDocument(lastActiveTextEditor));

	let lastActiveTextEditor: vscode.TextEditor | undefined = vscode.window.activeTextEditor;

	const activeEditorListener = vscode.window.onDidChangeActiveTextEditor((editor) => {
		if (editor && editor.document.uri.scheme === 'file') {
			lastActiveTextEditor = editor;
		}
	}); 

	const documentChangeListener = vscode.workspace.onDidChangeTextDocument((event) => {
		const activeEditor = vscode.window.activeTextEditor;

		if (
			activeEditor &&
			activeEditor.document.uri.toString() === event.document.uri.toString() &&
			event.document.uri.scheme === 'file'
		) {
			lastActiveTextEditor = activeEditor;
		}
	});

	const openChatCommand = vscode.commands.registerCommand(
		'manthaReef.openChat',
		async () => {
			if (chatPanel) {
				chatPanel.reveal(vscode.ViewColumn.Beside, true);
				return;
			}

			const panel = vscode.window.createWebviewPanel(
				'manthaReefChat',
				'Mantha Reef',
				vscode.ViewColumn.Beside,
				{
					enableScripts: true,
					retainContextWhenHidden: true,
				}
			);
			chatPanel = panel;
			panel.onDidDispose(() => {
				chatPanel = undefined;
				refreshPanelModels = undefined;
			}, undefined, context.subscriptions);

			const postCurrentContext = () => {
				const document = getActiveDocument(lastActiveTextEditor);
				const config = vscode.workspace.getConfiguration('manthaReef');
				const model = config.get<string>('modelName', 'deepseek-r1:7b');

				if (!document) {
					panel.webview.postMessage({
						command: 'context',
						workspace: 'No workspace detected',
						file: 'No file detected',
						model,
					});
					return;
				}

				panel.webview.postMessage({
					command: 'context',
					workspace: getWorkspaceName(document),
					file: vscode.workspace.asRelativePath(document.uri, false),
					model,
				});
			};

			const postChatHistory = () => {
				const history = getChatHistory(context);

				panel.webview.postMessage({
					command: 'history',
					history,
				});
			};

			const postChatSessions = () => {
				const sessions = getChatSessions(context);
				const activeSession = getActiveChatSession(context);

				panel.webview.postMessage({
					command: 'chatSessions',
					sessions,
					activeSessionId: activeSession?.id,
				});
			};

			const postInstalledModels = async () => {
				const config = vscode.workspace.getConfiguration('manthaReef');
				const endpoint = getChatEndpoint();
				const currentModel = config.get<string>('modelName', 'deepseek-r1:7b');

				try {
					const models = await listOllamaModelsWithCapabilities(endpoint);

					panel.webview.postMessage({
						command: 'models',
						models,
						currentModel,
					});
				} catch (error) {
					panel.webview.postMessage({
						command: 'modelsError',
						text: error instanceof Error ? error.message : String(error),
						currentModel,
					});
				}
			};

			refreshPanelModels = () => {
				postCurrentContext();
				void postInstalledModels();
			};

			panel.webview.html = getChatWebviewHtml(panel.webview.cspSource, createNonce());

			setTimeout(postCurrentContext, 100);

			setTimeout(postChatHistory, 150);

			setTimeout(postChatSessions, 200);

			setTimeout(() => {
				void postInstalledModels();
			}, 250);

			panel.webview.onDidReceiveMessage(
				async (message) => {
					if (message.command === 'refreshContext') {
						postCurrentContext();
						return;
					}

					if (message.command === 'refreshHistory') {
						postChatHistory();
						postChatSessions();
						return;
					}

					if (message.command === 'refreshModels') {
						await postInstalledModels();
						return;
					}

					if (message.command === 'switchModel') {
						const modelName = String(message.modelName ?? '').trim();

						if (!modelName) {
							panel.webview.postMessage({
								command: 'error',
								text: 'No model selected.',
							});
							return;
						}

						const config = vscode.workspace.getConfiguration('manthaReef');

						await config.update(
							'modelName',
							modelName,
							vscode.ConfigurationTarget.Workspace
						);

						postCurrentContext();
						await postInstalledModels();

						panel.webview.postMessage({
							command: 'modelChanged',
							model: modelName,
						});

						return;
					}

					if (message.command === 'newChatSession') {
						await createNewChatSession(context);
						postChatSessions();
						postChatHistory();

						panel.webview.postMessage({
							command: 'clear',
						});

						return;
					}

					if (message.command === 'switchChatSession') {
						const sessionId = String(message.sessionId ?? '');

						if (!sessionId) {
							return;
						}

						await switchChatSession(context, sessionId);
						postChatSessions();
						postChatHistory();

						panel.webview.postMessage({
							command: 'clearAnswerOnly',
						});

						return;
					}

					if (message.command === 'askCurrentFile') {
						const document = getActiveDocument(lastActiveTextEditor);

						if (!document) {
							panel.webview.postMessage({
								command: 'error',
								text: 'No active file open.',
							});
							return;
						}

						const question = String(message.question ?? '').trim();

						if (!question) {
							panel.webview.postMessage({
								command: 'error',
								text: 'Please enter a question.',
							});
							return;
						}

						const config = vscode.workspace.getConfiguration('manthaReef');
						const endpoint = getChatEndpoint();
						const model = config.get<string>('modelName', 'deepseek-r1:7b');
						const maxCharsPerFile = config.get<number>('maxCharsPerFile', 12000);

						const chatHistory = getChatHistory(context);
						const chatHistoryText = formatChatHistoryForPrompt(chatHistory);

						const payload = createFilePayload(document, maxCharsPerFile);
						const prompt = buildCurrentFilePrompt(payload, question, chatHistoryText, fileFindingsText(document.uri));
						
						
						panel.webview.postMessage({
							command: 'thinking',
							text: `Thinking locally with ${model}...`,
							file: payload.relativePath,
							workspace: getWorkspaceName(document),
							model,
							question,
						});

						try {
							const answer = await answerQuestion({
								endpoint,
								model,
								prompt,
								host: toolHost,
								onToolCall: name => panel.webview.postMessage({
									command: 'thinking',
									text: `Mantha Reef agent: running ${name}...`,
									file: payload.relativePath,
									workspace: getWorkspaceName(document),
									model,
									question,
								}),
							});

							await addChatTurn(context, {
								scope: 'file',
								question,
								answer,
								file: payload.relativePath,
							});

							postChatHistory();
							postChatSessions();

							panel.webview.postMessage({
								command: 'answer',
								text: answer,
								file: payload.relativePath,
								workspace: getWorkspaceName(document),
								model,
								question,
							});
						} catch (error) {
							panel.webview.postMessage({
								command: 'error',
								text: error instanceof Error ? error.message : String(error),
							});
						}

						return;
					}

					if (message.command === 'askWorkspace') {
						const question = String(message.question ?? '').trim();

						if (!question) {
							panel.webview.postMessage({
								command: 'error',
								text: 'Please enter a question.',
							});
							return;
						}

						const config = vscode.workspace.getConfiguration('manthaReef');
						const endpoint = getChatEndpoint();
						const model = config.get<string>('modelName', 'deepseek-r1:7b');
						const maxCharsPerFile = config.get<number>('maxCharsPerFile', 12000);
						const maxWorkspaceFiles = config.get<number>('maxWorkspaceFiles', 20);
						const maxTotalWorkspaceChars = config.get<number>('maxTotalWorkspaceChars', 80000);

						panel.webview.postMessage({
							command: 'thinking',
							text: `Collecting workspace context and thinking locally with ${model}...`,
							file: `${maxWorkspaceFiles} file limit`,
							workspace: getWorkspaceRootName(),
							model,
							question,
						});

						try {
							const payloads = await createWorkspacePayloads(
								maxWorkspaceFiles,
								maxCharsPerFile,
								maxTotalWorkspaceChars
							);

							if (payloads.length === 0) {
								panel.webview.postMessage({
									command: 'error',
									text: 'No workspace files were found for Mantha Reef to analyze.',
								});
								return;
							}


							const chatHistory = getChatHistory(context);
							const chatHistoryText = formatChatHistoryForPrompt(chatHistory);

							const prompt = buildWorkspacePrompt(payloads, question, chatHistoryText, workspaceFindingsText());
							const answer = await answerQuestion({
								endpoint,
								model,
								prompt,
								host: toolHost,
								onToolCall: name => panel.webview.postMessage({
									command: 'thinking',
									text: `Mantha Reef agent: running ${name}...`,
									file: `${payloads.length} files included`,
									workspace: getWorkspaceRootName(),
									model,
									question,
								}),
							});

							await addChatTurn(context, {
								scope: 'workspace',
								question,
								answer,
								file: `${payloads.length} files included`,
							});

							postChatHistory();
							postChatSessions();

							panel.webview.postMessage({
								command: 'answer',
								text: answer,
								file: `${payloads.length} files included`,
								workspace: getWorkspaceRootName(),
								model,
								question,
							});
						} catch (error) {
							panel.webview.postMessage({
								command: 'error',
								text: error instanceof Error ? error.message : String(error),
							});
						}

						return;
					}

					if (message.command === 'clear') {
						panel.webview.postMessage({
							command: 'clear',
						});
					}
				},
				undefined,
				context.subscriptions
			);
		}
	);

	const askCurrentFileCommand = vscode.commands.registerCommand(
		'manthaReef.askCurrentFile',
		async () => {
			const document = getActiveDocument(lastActiveTextEditor);

			if (!document) {
				output.show(true);
				output.appendLine('No active file open.');
				return;
			}

			const question = await vscode.window.showInputBox({
				title: 'Ask Mantha Reef about the current file',
				placeHolder: 'Example: What does this file do?',
				prompt: 'Ask a question about the current file.',
				ignoreFocusOut: true,
			});

			if (!question || question.trim().length === 0) {
				return;
			}

			const config = vscode.workspace.getConfiguration('manthaReef');
			const endpoint = getChatEndpoint();
			const model = config.get<string>('modelName', 'deepseek-r1:7b');
			const maxCharsPerFile = config.get<number>('maxCharsPerFile', 12000);


			const chatHistory = getChatHistory(context);
			const chatHistoryText = formatChatHistoryForPrompt(chatHistory);		

			const payload = createFilePayload(document, maxCharsPerFile);
			const prompt = buildCurrentFilePrompt(payload, question, chatHistoryText, fileFindingsText(document.uri));

			output.clear();
			output.show(true);
			output.appendLine('--- Mantha Reef ---');
			output.appendLine(`Model: ${model}`);
			output.appendLine(`File: ${payload.relativePath}`);
			output.appendLine(`Question: ${question}`);
			output.appendLine('--------------------------------');
			output.appendLine('Thinking locally...');
			output.appendLine('');

			try {
				const answer = await answerQuestion({
					endpoint,
					model,
					prompt,
					host: toolHost,
					onToolCall: name => output.appendLine(`Mantha Reef agent: running ${name}...`),
				});

				await addChatTurn(context, {
					scope: 'file',
					question,
					answer,
					file: payload.relativePath,
				});

			

				output.clear();
				output.show(true);
				output.appendLine('--- Mantha Reef ---');
				output.appendLine(`Model: ${model}`);
				output.appendLine(`File: ${payload.relativePath}`);
				output.appendLine(`Question: ${question}`);
				output.appendLine('--------------------------------');
				output.appendLine(answer);
			} catch (error) {
				output.appendLine('');
				output.appendLine('Mantha Reef failed to get a response from the local model.');
				output.appendLine('');
				output.appendLine(error instanceof Error ? error.message : String(error));

				vscode.window.showErrorMessage(
					'Mantha Reef could not reach the local model. Is Ollama running?'
				);
			}
		}
	);

	const clearOutputCommand = vscode.commands.registerCommand(
		'manthaReef.clearOutput',
		async () => {
			output.clear();
			output.show(true);
			output.appendLine('Mantha Reef output cleared.');
		}
	);

	registerOllamaDocker(context, output, () => refreshPanelModels?.());

	registerExplainFinding(context, store, async () => {
		const wasOpen = chatPanel !== undefined;
		await vscode.commands.executeCommand('manthaReef.openChat');
		if (!wasOpen) {
			// The webview has no ready handshake yet; give its script time to load,
			// as the other startup messages above do.
			await new Promise(resolve => setTimeout(resolve, 500));
		}
		return chatPanel;
	});

	context.subscriptions.push(
		openChatCommand,
		askCurrentFileCommand,
		clearOutputCommand,
		activeEditorListener,
		documentChangeListener,
		output
	);
}

export function deactivate() {}