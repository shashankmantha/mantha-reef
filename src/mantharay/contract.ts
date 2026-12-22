/**
 * The parts of Mantha Ray's container behaviour that Mantha Reef depends on.
 * Source of truth: the "Mantha Reef ↔ Mantha Ray integration contract" doc.
 * Reef never imports Mantha Ray code; if Mantha Ray changes any of this,
 * update this file and src/test/unit/manthaRay.test.ts together.
 *
 * Pure module (no vscode import) so it can be unit tested with plain mocha.
 */

export const DEFAULT_IMAGE = 'static-triage:core';
export const SUPPORTED_SCHEMA_PREFIX = '0.2.';
export const CASE_ID_RE = /^case-\d{8}T\d{6}Z-[0-9a-f]{8}$/;
export const CLAMAV_LIMIT_PREFIX = 'Heuristics.Limits.Exceeded.';
export const SIGNATURE_MISMATCH_PREFIX = 'signature does not match the file:';
export const MAX_PROGRESS_LINE = 8192;

export const STAGES = ['inventory', 'clamav', 'yara', 'capa', 'floss', 'report'] as const;
export type Stage = (typeof STAGES)[number];

/**
 * Ordered from least to most serious. The contract fixes suspicious_capabilities
 * between needs_review and high_concern (schema 0.2.12); where incomplete sits
 * is Reef's own choice, so the UI should show it as its own state too.
 */
export const STATUSES = [
	'no_indicators_detected',
	'incomplete',
	'needs_review',
	'suspicious_capabilities',
	'high_concern',
	'known_detection',
] as const;
export type CaseStatus = (typeof STATUSES)[number];

export function statusRank(status: string): number {
	return (STATUSES as readonly string[]).indexOf(status);
}

export function isKnownStatus(status: unknown): status is CaseStatus {
	return typeof status === 'string' && statusRank(status) >= 0;
}

export interface ProgressEvent {
	type: 'progress';
	stage: string;
	status: string;
	message: string;
}

export type FinalLine =
	| { ok: true; case_id: string; status: string }
	| { ok: false; error: string };

/**
 * Parses one stdout line. Returns undefined for anything that isn't a progress
 * event, including `queue` lines (2026-10-23) and unknown future types: these
 * must be skipped, never treated as errors.
 */
export function parseProgressLine(line: string): ProgressEvent | undefined {
	if (line.length > MAX_PROGRESS_LINE) {
		return undefined;
	}
	let value: unknown;
	try {
		value = JSON.parse(line);
	} catch {
		return undefined;
	}
	if (!value || typeof value !== 'object') {
		return undefined;
	}
	const event = value as Record<string, unknown>;
	if (event.type !== 'progress' || typeof event.stage !== 'string') {
		return undefined;
	}
	return {
		type: 'progress',
		stage: event.stage,
		status: String(event.status ?? ''),
		message: String(event.message ?? '').slice(0, 4096),
	};
}

export function parseFinalLine(line: string): FinalLine | undefined {
	let value: unknown;
	try {
		value = JSON.parse(line);
	} catch {
		return undefined;
	}
	if (!value || typeof value !== 'object') {
		return undefined;
	}
	const final = value as Record<string, unknown>;
	if (final.ok === true && typeof final.case_id === 'string' && CASE_ID_RE.test(final.case_id)) {
		return { ok: true, case_id: final.case_id, status: String(final.status ?? '') };
	}
	if (final.ok === false) {
		return { ok: false, error: String(final.error ?? 'unknown error') };
	}
	return undefined;
}

export interface ClamavFinding {
	relative_path: string;
	signature: string;
}

/** Drops ClamAV limit alerts, which are coverage gaps, never detections (schema 0.2.10). */
export function realClamavFindings(findings: ClamavFinding[]): ClamavFinding[] {
	return findings.filter(finding => !finding.signature.startsWith(CLAMAV_LIMIT_PREFIX));
}

export interface ReportSummary {
	schemaVerified: boolean;
	status: string;
	statusKnown: boolean;
	/** True when the report covers only files named with --only (schema 0.2.15). Never call it workspace-clean. */
	partial: boolean;
}

export function summarizeReport(report: Record<string, unknown>): ReportSummary {
	const schema = String(report.schema_version ?? '');
	const status = String(report.status ?? '');
	return {
		schemaVerified: schema.startsWith(SUPPORTED_SCHEMA_PREFIX),
		status,
		statusKnown: isKnownStatus(status),
		partial: report.selection !== null && report.selection !== undefined,
	};
}
