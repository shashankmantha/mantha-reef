import * as vscode from 'vscode';

import { FindingsTreeProvider } from '../ui/findingsView';
import { scanText } from './engine';
import { FindingsStore } from './findingsStore';
import { loadRuleDirectory } from './ruleLoader';
import { Rule } from './types';
import { headline, scanWorkspace } from './workspaceScan';

function shouldScan(document: vscode.TextDocument): boolean {
	return document.uri.scheme === 'file' || document.uri.scheme === 'untitled';
}

function loadRules(context: vscode.ExtensionContext, output: vscode.OutputChannel): Rule[] {
	try {
		const rules = loadRuleDirectory(context.asAbsolutePath('rules'));
		output.appendLine(`Mantha Reef loaded ${rules.length} rules.`);
		return rules;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		output.appendLine(`Mantha Reef could not load its rules: ${message}`);
		vscode.window.showErrorMessage(`Mantha Reef could not load its rules, so scanning is off. ${message}`);
		return [];
	}
}

/**
 * Registers the scanner: rules from the rules/ folder, Problems panel
 * diagnostics, scan on open and save, Scan Current File, Scan Workspace and
 * the Findings view.
 */
export function registerScanner(context: vscode.ExtensionContext, output: vscode.OutputChannel): FindingsStore {
	const rules = loadRules(context, output);
	const store = new FindingsStore();
	const tree = new FindingsTreeProvider(store);

	const scanDocument = (document: vscode.TextDocument) => {
		if (!shouldScan(document) || rules.length === 0) {
			return undefined;
		}
		const config = vscode.workspace.getConfiguration('manthaReef');
		const result = scanText(document.getText(), rules, {
			languageId: document.languageId,
			maxLines: config.get<number>('scanner.maxLines', 20000),
		});
		store.set(document.uri, result.findings);
		return result;
	};

	const isAutoScanOn = () =>
		vscode.workspace.getConfiguration('manthaReef').get<boolean>('scanner.scanOnOpenAndSave', true);

	let workspaceScanRunning = false;

	context.subscriptions.push(
		store,
		vscode.window.registerTreeDataProvider('manthaReef.findings', tree),
		vscode.workspace.onDidOpenTextDocument(document => {
			if (isAutoScanOn()) {
				scanDocument(document);
			}
		}),
		vscode.workspace.onDidSaveTextDocument(document => {
			if (isAutoScanOn()) {
				scanDocument(document);
			}
		}),
		vscode.workspace.onDidDeleteFiles(event => event.files.forEach(uri => store.delete(uri))),
		vscode.commands.registerCommand('manthaReef.scanCurrentFile', () => {
			const editor = vscode.window.activeTextEditor;
			if (!editor) {
				vscode.window.showInformationMessage('Mantha Reef: open a file to scan.');
				return;
			}
			const result = scanDocument(editor.document);
			if (!result) {
				return;
			}
			const count = result.findings.length;
			const coverage = result.truncatedReason ? ` Note: ${result.truncatedReason}.` : '';
			vscode.window.showInformationMessage(
				count === 0
					? `Mantha Reef: no indicators found by the built-in rules. This does not prove the file is safe.${coverage}`
					: `Mantha Reef: ${count} finding${count === 1 ? '' : 's'}. See the Problems panel.${coverage}`
			);
		}),
		vscode.commands.registerCommand('manthaReef.scanWorkspace', async () => {
			if (!vscode.workspace.workspaceFolders?.length) {
				vscode.window.showInformationMessage('Mantha Reef: open a folder to scan the workspace.');
				return;
			}
			if (workspaceScanRunning) {
				vscode.window.showInformationMessage('Mantha Reef: a workspace scan is already running.');
				return;
			}
			workspaceScanRunning = true;
			try {
				const summary = await vscode.window.withProgress(
					{ location: vscode.ProgressLocation.Notification, title: 'Mantha Reef: scanning workspace', cancellable: true },
					(progress, token) => scanWorkspace(rules, store, progress, token)
				);
				const line = headline(summary);
				output.appendLine('');
				output.appendLine(line);
				for (const skipped of summary.skipped) {
					output.appendLine(`  not fully checked: ${skipped.path} (${skipped.reason})`);
				}
				const choice = await vscode.window.showInformationMessage(`Mantha Reef: ${line}`, 'Show details');
				if (choice === 'Show details') {
					output.show(true);
				}
			} finally {
				workspaceScanRunning = false;
			}
		}),
		vscode.commands.registerCommand('manthaReef.clearFindings', () => store.clear())
	);

	if (isAutoScanOn()) {
		vscode.workspace.textDocuments.forEach(scanDocument);
	}

	return store;
}
