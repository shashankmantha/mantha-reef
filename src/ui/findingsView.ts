import * as path from 'path';
import * as vscode from 'vscode';

import { FileFindings, FindingsStore, rangeOf } from '../scanner/findingsStore';
import { Finding, Severity } from '../scanner/types';

const ORDER: Severity[] = ['threat', 'suspicious', 'info'];
const LABEL: Record<Severity, string> = { threat: 'Threat', suspicious: 'Suspicious', info: 'Info' };
const ICON: Record<Severity, string> = { threat: 'error', suspicious: 'warning', info: 'info' };

type Node =
	| { kind: 'severity'; severity: Severity; count: number }
	| { kind: 'file'; severity: Severity; file: FileFindings; findings: Finding[] }
	| { kind: 'finding'; uri: vscode.Uri; finding: Finding };

/** Findings grouped by severity, then file. Clicking a finding opens it at the matched text. */
export class FindingsTreeProvider implements vscode.TreeDataProvider<Node> {
	private readonly changed = new vscode.EventEmitter<void>();
	readonly onDidChangeTreeData = this.changed.event;

	constructor(private readonly store: FindingsStore) {
		store.onDidChange(() => this.changed.fire());
	}

	getChildren(node?: Node): Node[] {
		const files = this.store.all();
		if (!node) {
			return ORDER.map(severity => ({
				kind: 'severity' as const,
				severity,
				count: files.reduce((n, f) => n + f.findings.filter(x => x.severity === severity).length, 0),
			})).filter(n => n.count > 0);
		}
		if (node.kind === 'severity') {
			return files
				.map(file => ({ kind: 'file' as const, severity: node.severity, file, findings: file.findings.filter(f => f.severity === node.severity) }))
				.filter(n => n.findings.length > 0)
				.sort((a, b) => vscode.workspace.asRelativePath(a.file.uri).localeCompare(vscode.workspace.asRelativePath(b.file.uri)));
		}
		if (node.kind === 'file') {
			return node.findings.map(finding => ({ kind: 'finding' as const, uri: node.file.uri, finding }));
		}
		return [];
	}

	getTreeItem(node: Node): vscode.TreeItem {
		if (node.kind === 'severity') {
			const item = new vscode.TreeItem(`${LABEL[node.severity]} (${node.count})`, vscode.TreeItemCollapsibleState.Expanded);
			item.iconPath = new vscode.ThemeIcon(ICON[node.severity]);
			return item;
		}
		if (node.kind === 'file') {
			const item = new vscode.TreeItem(path.basename(node.file.uri.fsPath), vscode.TreeItemCollapsibleState.Collapsed);
			item.description = `${vscode.workspace.asRelativePath(node.file.uri, false)} · ${node.findings.length}`;
			item.resourceUri = node.file.uri;
			return item;
		}
		const f = node.finding;
		const item = new vscode.TreeItem(f.title, vscode.TreeItemCollapsibleState.None);
		item.description = `line ${f.line + 1} · ${f.ruleId}`;
		item.tooltip = new vscode.MarkdownString().appendText(
			`${f.title}${f.cwe ? ` (${f.cwe})` : ''}\n\n${f.explanation}${f.fix ? `\n\nFix: ${f.fix}` : ''}\n\nMatched: ${f.match}`
		);
		item.contextValue = 'manthaReefFinding';
		item.command = {
			command: 'vscode.open',
			title: 'Open finding',
			arguments: [node.uri, { selection: rangeOf(f) } satisfies vscode.TextDocumentShowOptions],
		};
		return item;
	}
}
