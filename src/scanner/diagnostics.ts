import * as vscode from 'vscode';

import { scanText } from './engine';
import { BUILTIN_RULES } from './rules/builtin';
import { Finding, Severity } from './types';

const SOURCE = 'Mantha Reef';

function toDiagnosticSeverity(severity: Severity): vscode.DiagnosticSeverity {
	switch (severity) {
		case 'threat':
			return vscode.DiagnosticSeverity.Error;
		case 'suspicious':
			return vscode.DiagnosticSeverity.Warning;
		default:
			return vscode.DiagnosticSeverity.Information;
	}
}

function toDiagnostic(finding: Finding): vscode.Diagnostic {
	const range = new vscode.Range(finding.line, finding.startColumn, finding.line, finding.endColumn);
	const diagnostic = new vscode.Diagnostic(
		range,
		`${finding.title}. ${finding.explanation}${finding.fix ? ` Fix: ${finding.fix}` : ''}`,
		toDiagnosticSeverity(finding.severity)
	);
	diagnostic.source = SOURCE;
	diagnostic.code = finding.cwe ? `${finding.ruleId} (${finding.cwe})` : finding.ruleId;
	return diagnostic;
}

function shouldScan(document: vscode.TextDocument): boolean {
	return document.uri.scheme === 'file' || document.uri.scheme === 'untitled';
}

/** Registers the scanner: Problems panel diagnostics, scan on open and save, and the scan command. */
export function registerScanner(context: vscode.ExtensionContext): vscode.DiagnosticCollection {
	const collection = vscode.languages.createDiagnosticCollection('mantha-reef');

	const scanDocument = (document: vscode.TextDocument) => {
		if (!shouldScan(document)) {
			return;
		}
		const config = vscode.workspace.getConfiguration('manthaReef');
		const result = scanText(document.getText(), BUILTIN_RULES, {
			languageId: document.languageId,
			maxLines: config.get<number>('scanner.maxLines', 20000),
		});
		collection.set(document.uri, result.findings.map(toDiagnostic));
		return result;
	};

	const isAutoScanOn = () =>
		vscode.workspace.getConfiguration('manthaReef').get<boolean>('scanner.scanOnOpenAndSave', true);

	context.subscriptions.push(
		collection,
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
		vscode.workspace.onDidCloseTextDocument(document => collection.delete(document.uri)),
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
		})
	);

	if (isAutoScanOn()) {
		vscode.workspace.textDocuments.forEach(scanDocument);
	}

	return collection;
}
