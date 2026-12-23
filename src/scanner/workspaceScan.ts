import * as vscode from 'vscode';

import { scanText } from './engine';
import { FindingsStore } from './findingsStore';
import { languageForPath, SCAN_EXCLUDE_GLOB, SCAN_INCLUDE_GLOB } from './languages';
import { Rule } from './types';

export interface SkippedFile {
	path: string;
	reason: 'too large' | 'binary' | 'unreadable' | 'partly scanned' | 'file limit' | 'cancelled';
}

export interface WorkspaceScanSummary {
	filesFound: number;
	fullyScanned: number;
	findings: number;
	filesWithFindings: number;
	skipped: SkippedFile[];
	cancelled: boolean;
}

const BINARY_SNIFF_BYTES = 8000;

function looksBinary(bytes: Uint8Array): boolean {
	const end = Math.min(bytes.length, BINARY_SNIFF_BYTES);
	for (let i = 0; i < end; i++) {
		if (bytes[i] === 0) {
			return true;
		}
	}
	return false;
}

export async function scanWorkspace(
	rules: Rule[],
	store: FindingsStore,
	progress: vscode.Progress<{ message?: string; increment?: number }>,
	token: vscode.CancellationToken
): Promise<WorkspaceScanSummary> {
	const config = vscode.workspace.getConfiguration('manthaReef');
	const maxFiles = config.get<number>('scanner.maxWorkspaceFiles', 2000);
	const maxFileBytes = config.get<number>('scanner.maxFileBytes', 1024 * 1024);
	const maxLines = config.get<number>('scanner.maxLines', 20000);

	// Ask for one more than the limit so we can tell the user the limit was hit.
	const uris = await vscode.workspace.findFiles(SCAN_INCLUDE_GLOB, SCAN_EXCLUDE_GLOB, maxFiles + 1, token);
	const hitLimit = uris.length > maxFiles;
	const toScan = uris.slice(0, maxFiles);

	const summary: WorkspaceScanSummary = {
		filesFound: toScan.length,
		fullyScanned: 0,
		findings: 0,
		filesWithFindings: 0,
		skipped: [],
		cancelled: false,
	};
	if (hitLimit) {
		summary.skipped.push({ path: `(more than ${maxFiles} files)`, reason: 'file limit' });
	}

	const step = toScan.length === 0 ? 0 : 100 / toScan.length;

	for (let index = 0; index < toScan.length; index++) {
		const uri = toScan[index];
		const relative = vscode.workspace.asRelativePath(uri, false);

		if (token.isCancellationRequested) {
			summary.cancelled = true;
			for (const rest of toScan.slice(index)) {
				summary.skipped.push({ path: vscode.workspace.asRelativePath(rest, false), reason: 'cancelled' });
			}
			break;
		}
		progress.report({ message: relative, increment: step });

		try {
			const stat = await vscode.workspace.fs.stat(uri);
			if (stat.size > maxFileBytes) {
				summary.skipped.push({ path: relative, reason: 'too large' });
				continue;
			}
			const bytes = await vscode.workspace.fs.readFile(uri);
			if (looksBinary(bytes)) {
				summary.skipped.push({ path: relative, reason: 'binary' });
				continue;
			}
			const result = scanText(Buffer.from(bytes).toString('utf8'), rules, {
				languageId: languageForPath(uri.fsPath),
				maxLines,
			});
			store.set(uri, result.findings, false);
			if (result.truncatedReason) {
				summary.skipped.push({ path: relative, reason: 'partly scanned' });
			} else {
				summary.fullyScanned++;
			}
			if (result.findings.length > 0) {
				summary.findings += result.findings.length;
				summary.filesWithFindings++;
			}
		} catch {
			summary.skipped.push({ path: relative, reason: 'unreadable' });
		}

		// Let the Findings view refresh now and then during long scans.
		if (index % 200 === 199) {
			store.notify();
		}
	}

	store.notify();
	return summary;
}

/** One-line headline in Mantha Ray's style: what was checked, and never "safe". */
export function headline(summary: WorkspaceScanSummary): string {
	const checked = `Fully checked ${summary.fullyScanned} of ${summary.filesFound} files`;
	const gaps = summary.skipped.length > 0 ? `, ${summary.skipped.length} not fully checked` : '';
	const stopped = summary.cancelled ? ' (scan cancelled)' : '';
	if (summary.findings === 0) {
		return `${checked}${gaps}${stopped}. No indicators found by the built-in rules; this does not prove the code is safe.`;
	}
	return `${checked}${gaps}${stopped}. ${summary.findings} finding${summary.findings === 1 ? '' : 's'} in ${summary.filesWithFindings} file${summary.filesWithFindings === 1 ? '' : 's'}.`;
}
