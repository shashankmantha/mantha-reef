import * as vscode from 'vscode';

import { ScannerApi } from '../scanner/diagnostics';
import { Finding } from '../scanner/types';
import { headline } from '../scanner/workspaceScan';
import { ToolHost } from './agentLoop';
import { formatFindingsForPrompt, snippetAround } from './findingsContext';
import { resolveInsideWorkspace } from './pathGuard';

const MAX_READ_LINES = 200;
const MAX_READ_BYTES = 1024 * 1024;

function relative(uri: vscode.Uri): string {
	return vscode.workspace.asRelativePath(uri, false);
}

function folders(): string[] {
	return (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath);
}

function resolve(requested: string): vscode.Uri | undefined {
	const real = resolveInsideWorkspace(requested, folders());
	return real ? vscode.Uri.file(real) : undefined;
}

const OUTSIDE = 'Error: that path is not a file inside the open workspace folders.';

/** Tool implementations for the agent. All read-only. */
export class WorkspaceToolHost implements ToolHost {
	constructor(
		private readonly scanner: ScannerApi,
		private readonly activeDocument: () => vscode.TextDocument | undefined
	) {}

	async scanFile(path?: string): Promise<string> {
		let document: vscode.TextDocument | undefined;
		if (path) {
			const uri = resolve(path);
			if (!uri) {
				return OUTSIDE;
			}
			const stat = await vscode.workspace.fs.stat(uri);
			if (stat.size > MAX_READ_BYTES) {
				return `Not scanned: ${relative(uri)} is larger than ${MAX_READ_BYTES} bytes.`;
			}
			document = await vscode.workspace.openTextDocument(uri);
		} else {
			document = this.activeDocument();
			if (!document) {
				return 'Error: no file is open in the editor. Pass a path.';
			}
		}
		const result = this.scanner.scanDocument(document);
		if (!result) {
			return 'Error: this file could not be scanned (no rules loaded, or not a file on disk).';
		}
		const path_ = relative(document.uri);
		const coverage = result.truncatedReason ? `Partly scanned: ${result.truncatedReason}.\n` : '';
		return `Scanned ${path_} (${document.languageId}).\n${coverage}${formatFindingsForPrompt([{ path: path_, findings: result.findings }])}`;
	}

	async scanWorkspace(): Promise<string> {
		const summary = await this.scanner.scanWorkspace();
		if (!summary) {
			return 'Error: no folder is open, or a workspace scan is already running. Use list_findings for results so far.';
		}
		const skipped = summary.skipped.slice(0, 20).map(s => `- ${s.path} (${s.reason})`);
		if (summary.skipped.length > 20) {
			skipped.push(`- ... and ${summary.skipped.length - 20} more`);
		}
		return [
			headline(summary),
			skipped.length ? `Not fully checked:\n${skipped.join('\n')}` : '',
			'Findings:',
			formatFindingsForPrompt(this.scanner.store.all().map(e => ({ path: relative(e.uri), findings: e.findings })), 30),
		].filter(Boolean).join('\n');
	}

	async listFindings(args: { severity?: string; path?: string }): Promise<string> {
		let entries = this.scanner.store.all().map(e => ({ path: relative(e.uri), findings: e.findings }));
		if (args.path) {
			entries = entries.filter(e => e.path === args.path);
		}
		if (args.severity) {
			entries = entries.map(e => ({ ...e, findings: e.findings.filter(f => f.severity === args.severity) }));
		}
		if (this.scanner.store.all().length === 0) {
			return 'No findings recorded yet. Nothing may have been scanned; call scan_file or scan_workspace.';
		}
		return formatFindingsForPrompt(entries, 50);
	}

	async findingDetails(args: { path: string; line: number }): Promise<string> {
		const uri = resolve(args.path);
		if (!uri) {
			return OUTSIDE;
		}
		const findings = this.scanner.store.findingsFor(uri).filter(f => f.line === args.line - 1);
		if (findings.length === 0) {
			return `No recorded finding at ${args.path}:${args.line}. Use list_findings to see where findings are.`;
		}
		const document = await vscode.workspace.openTextDocument(uri);
		const lines = document.getText().split(/\r?\n/);
		return findings.map((f: Finding) => [
			`${f.ruleId} [${f.severity}]${f.cwe ? ` ${f.cwe}` : ''}: ${f.title}`,
			`Matched: ${JSON.stringify(f.match)}`,
			`Rule explanation: ${f.explanation}`,
			f.fix ? `Rule fix hint: ${f.fix}` : '',
			'Code:',
			snippetAround(lines, f.line, 12),
		].filter(Boolean).join('\n')).join('\n\n');
	}

	async readFile(args: { path: string; startLine?: number; endLine?: number }): Promise<string> {
		const uri = resolve(args.path);
		if (!uri) {
			return OUTSIDE;
		}
		const stat = await vscode.workspace.fs.stat(uri);
		if (stat.type & vscode.FileType.Directory) {
			return 'Error: that path is a folder.';
		}
		if (stat.size > MAX_READ_BYTES) {
			return `Error: the file is larger than ${MAX_READ_BYTES} bytes.`;
		}
		const lines = (await vscode.workspace.openTextDocument(uri)).getText().split(/\r?\n/);
		const start = Math.max(1, args.startLine ?? 1);
		const end = Math.min(lines.length, args.endLine ?? start + MAX_READ_LINES - 1, start + MAX_READ_LINES - 1);
		if (start > lines.length) {
			return `The file has only ${lines.length} lines.`;
		}
		const width = String(end).length;
		const body = lines.slice(start - 1, end).map((text, i) => `${String(start + i).padStart(width)} | ${text}`).join('\n');
		const more = end < lines.length ? `\n[lines ${end + 1}-${lines.length} not shown]` : '';
		return `${relative(uri)} lines ${start}-${end} of ${lines.length}:\n${body}${more}`;
	}
}
