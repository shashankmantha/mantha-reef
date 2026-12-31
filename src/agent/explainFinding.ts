import * as vscode from 'vscode';

import { addChatTurn, formatChatHistoryForPrompt, getChatHistory } from '../memory/chatHistory';
import { FindingsStore } from '../scanner/findingsStore';
import { Finding } from '../scanner/types';
import { ensureOllamaReady } from '../docker/commands';
import { getChatEndpoint } from './endpoint';
import { buildExplainFindingPrompt } from './findingsContext';
import { askOllama } from './ollamaClient';

const SOURCE = 'Mantha Reef';

interface FindingRef {
	uri: vscode.Uri;
	finding: Finding;
}

/** Accepts (uri, finding) from the code action, or a Findings view node ({ uri, finding }). */
function toRef(first: unknown, second: unknown): FindingRef | undefined {
	if (first instanceof vscode.Uri && second && typeof second === 'object') {
		return { uri: first, finding: second as Finding };
	}
	if (first && typeof first === 'object') {
		const node = first as Partial<FindingRef>;
		if (node.uri instanceof vscode.Uri && node.finding) {
			return { uri: node.uri, finding: node.finding };
		}
	}
	return undefined;
}

/** Offers "Explain with Mantha Reef" on every Mantha Reef diagnostic. */
class ExplainCodeActionProvider implements vscode.CodeActionProvider {
	static readonly kinds = [vscode.CodeActionKind.QuickFix];

	constructor(private readonly store: FindingsStore) {}

	provideCodeActions(
		document: vscode.TextDocument,
		_range: vscode.Range,
		context: vscode.CodeActionContext
	): vscode.CodeAction[] {
		const findings = this.store.findingsFor(document.uri);
		const actions: vscode.CodeAction[] = [];
		for (const diagnostic of context.diagnostics) {
			if (diagnostic.source !== SOURCE) {
				continue;
			}
			const finding = findings.find(
				f =>
					f.line === diagnostic.range.start.line &&
					f.startColumn === diagnostic.range.start.character &&
					String(diagnostic.code ?? '').startsWith(f.ruleId)
			);
			if (!finding) {
				continue;
			}
			const action = new vscode.CodeAction(`Explain with Mantha Reef: ${finding.title}`, vscode.CodeActionKind.QuickFix);
			action.diagnostics = [diagnostic];
			action.command = {
				command: 'manthaReef.explainFinding',
				title: 'Explain with Mantha Reef',
				arguments: [document.uri, finding],
			};
			actions.push(action);
		}
		return actions;
	}
}

export function registerExplainFinding(
	context: vscode.ExtensionContext,
	store: FindingsStore,
	openPanel: () => Promise<vscode.WebviewPanel | undefined>
): void {
	let busy = false;

	const explain = async (first: unknown, second: unknown) => {
		const ref = toRef(first, second);
		if (!ref) {
			vscode.window.showInformationMessage('Mantha Reef: pick a finding to explain.');
			return;
		}
		if (busy) {
			vscode.window.showInformationMessage('Mantha Reef: already explaining a finding. Try again when it finishes.');
			return;
		}
		busy = true;
		try {
			const panel = await openPanel();
			const post = (message: Record<string, unknown>) => panel?.webview.postMessage(message);

			const document = await vscode.workspace.openTextDocument(ref.uri);
			const path = vscode.workspace.asRelativePath(ref.uri, false);
			const config = vscode.workspace.getConfiguration('manthaReef');
			const endpoint = getChatEndpoint();
			const model = config.get<string>('modelName', 'deepseek-r1:7b');
			const question = `Explain ${ref.finding.ruleId} at ${path}:${ref.finding.line + 1}`;
			const workspace = vscode.workspace.getWorkspaceFolder(ref.uri)?.name ?? 'No workspace folder';

			const prompt = buildExplainFindingPrompt({
				path,
				languageId: document.languageId,
				finding: ref.finding,
				lines: document.getText().split(/\r?\n/),
				chatHistoryText: formatChatHistoryForPrompt(getChatHistory(context)),
			});

			post({ command: 'thinking', text: `Explaining ${ref.finding.ruleId} locally with ${model}...`, file: path, workspace, model, question });

			try {
				await ensureOllamaReady();
				const answer = await askOllama(endpoint, model, prompt);
				await addChatTurn(context, { scope: 'file', question, answer, file: path });
				post({ command: 'history', history: getChatHistory(context) });
				post({ command: 'answer', text: answer, file: path, workspace, model, question });
				if (!panel) {
					vscode.window.showInformationMessage(answer.slice(0, 500));
				}
			} catch (error) {
				const text = error instanceof Error ? error.message : String(error);
				post({ command: 'error', text });
				if (!panel) {
					vscode.window.showErrorMessage(`Mantha Reef could not explain the finding: ${text}`);
				}
			}
		} finally {
			busy = false;
		}
	};

	context.subscriptions.push(
		vscode.commands.registerCommand('manthaReef.explainFinding', explain),
		vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, new ExplainCodeActionProvider(store), {
			providedCodeActionKinds: ExplainCodeActionProvider.kinds,
		})
	);
}
