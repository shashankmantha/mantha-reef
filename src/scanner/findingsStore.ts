import * as vscode from 'vscode';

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

export function rangeOf(finding: Finding): vscode.Range {
	return new vscode.Range(finding.line, finding.startColumn, finding.line, finding.endColumn);
}

function toDiagnostic(finding: Finding): vscode.Diagnostic {
	const diagnostic = new vscode.Diagnostic(
		rangeOf(finding),
		`${finding.title}. ${finding.explanation}${finding.fix ? ` Fix: ${finding.fix}` : ''}`,
		toDiagnosticSeverity(finding.severity)
	);
	diagnostic.source = SOURCE;
	diagnostic.code = finding.cwe ? `${finding.ruleId} (${finding.cwe})` : finding.ruleId;
	return diagnostic;
}

export interface FileFindings {
	uri: vscode.Uri;
	findings: Finding[];
}

/**
 * The one place findings live. It keeps the Problems panel and the Findings
 * view in step, and is what the agent will read from (M3/M4).
 */
export class FindingsStore implements vscode.Disposable {
	private readonly byUri = new Map<string, FileFindings>();
	private readonly collection = vscode.languages.createDiagnosticCollection('mantha-reef');
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChange = this.changed.event;

	set(uri: vscode.Uri, findings: Finding[], fireChange = true): void {
		if (findings.length === 0) {
			this.byUri.delete(uri.toString());
		} else {
			this.byUri.set(uri.toString(), { uri, findings });
		}
		this.collection.set(uri, findings.map(toDiagnostic));
		if (fireChange) {
			this.changed.fire();
		}
	}

	delete(uri: vscode.Uri): void {
		this.byUri.delete(uri.toString());
		this.collection.delete(uri);
		this.changed.fire();
	}

	clear(): void {
		this.byUri.clear();
		this.collection.clear();
		this.changed.fire();
	}

	/** Fire one change after a batch of set(..., false) calls. */
	notify(): void {
		this.changed.fire();
	}

	findingsFor(uri: vscode.Uri): Finding[] {
		return this.byUri.get(uri.toString())?.findings ?? [];
	}

	all(): FileFindings[] {
		return [...this.byUri.values()];
	}

	dispose(): void {
		this.collection.dispose();
		this.changed.dispose();
	}
}
