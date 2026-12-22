/**
 * Severities match Mantha Ray's rule pack contract (packs/contract.py), so a
 * finding means the same thing in both tools.
 */
export type Severity = 'threat' | 'suspicious' | 'info';

export interface Rule {
	/** Stable id, used in ignore comments: `mantha-reef-ignore <id>`. */
	id: string;
	title: string;
	severity: Severity;
	/** CWE id such as "CWE-798", when one fits. */
	cwe?: string;
	/** VS Code language ids, or ['*'] for every language. */
	languages: string[];
	/** Matched line by line. Must not use the g or y flags; the engine adds g. */
	pattern: RegExp;
	/** If this also matches the same line, the finding is dropped. */
	unless?: RegExp;
	explanation: string;
	fix?: string;
}

export interface Finding {
	ruleId: string;
	title: string;
	severity: Severity;
	cwe?: string;
	/** Zero-based line and columns. */
	line: number;
	startColumn: number;
	endColumn: number;
	/** The matched text, cut to a short length. */
	match: string;
	explanation: string;
	fix?: string;
}

export interface ScanResult {
	findings: Finding[];
	/** Lines actually checked, so a report can say what it covered. */
	linesScanned: number;
	totalLines: number;
	/** Why the scan stopped early, if it did. Never report a truncated scan as clean. */
	truncatedReason?: string;
}
