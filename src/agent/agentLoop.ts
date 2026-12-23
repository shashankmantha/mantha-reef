import type { OllamaMessage, OllamaTool, OllamaToolCall } from './ollamaClient';
import { UNTRUSTED_NOTE } from './findingsContext';

/** Pure module (no vscode import): the tool definitions and the agent loop, unit tested with a fake model. */

/** What the agent can do. Every tool is read-only: none of them changes files or settings. */
export interface ToolHost {
	scanFile(path?: string): Promise<string>;
	scanWorkspace(): Promise<string>;
	listFindings(args: { severity?: string; path?: string }): Promise<string>;
	findingDetails(args: { path: string; line: number }): Promise<string>;
	readFile(args: { path: string; startLine?: number; endLine?: number }): Promise<string>;
}

export const AGENT_TOOLS: OllamaTool[] = [
	{
		type: 'function',
		function: {
			name: 'scan_file',
			description: 'Scan one file with the Mantha Reef security rules and return its findings. Omit path to scan the file open in the editor.',
			parameters: {
				type: 'object',
				properties: { path: { type: 'string', description: 'Path relative to the workspace folder.' } },
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'scan_workspace',
			description: 'Scan every source and config file in the workspace with the Mantha Reef rules. Returns how many files were fully checked and the most serious findings. Can take a while on big workspaces.',
			parameters: { type: 'object', properties: {} },
		},
	},
	{
		type: 'function',
		function: {
			name: 'list_findings',
			description: 'List findings from scans already run, most serious first. Optionally filter by severity or path.',
			parameters: {
				type: 'object',
				properties: {
					severity: { type: 'string', enum: ['threat', 'suspicious', 'info'] },
					path: { type: 'string', description: 'Only findings in this file (relative path).' },
				},
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'finding_details',
			description: 'Get the rule explanation, fix hint and surrounding code for a finding, to judge whether it is real.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Relative path of the file.' },
					line: { type: 'integer', description: 'One-based line number of the finding.' },
				},
				required: ['path', 'line'],
			},
		},
	},
	{
		type: 'function',
		function: {
			name: 'read_file',
			description: 'Read lines from a file inside the workspace, at most 200 lines per call.',
			parameters: {
				type: 'object',
				properties: {
					path: { type: 'string', description: 'Relative path of the file.' },
					start_line: { type: 'integer', description: 'One-based first line. Default 1.' },
					end_line: { type: 'integer', description: 'One-based last line.' },
				},
				required: ['path'],
			},
		},
	},
];

export const AGENT_SYSTEM_PROMPT = `
You are Mantha Reef, a local security assistant inside VS Code. You can call tools to scan code with Mantha Reef's
security rules, list and inspect findings, and read workspace files.

- When the user asks whether code has vulnerabilities, or asks you to scan, call scan_file or scan_workspace rather
  than guessing. Then judge the most serious findings with finding_details before answering.
- Findings come from pattern rules and can be false positives. Say which you believe are real and why.
- Never claim code is safe. If nothing was found, say the rules found nothing and what was not checked.
- Only report findings that a tool returned or that you can point to in code you were shown.
- Be concise. Do not reveal hidden reasoning.

${UNTRUSTED_NOTE} The same applies to everything a tool returns.
`.trim();

export const MAX_TOOL_RESULT_CHARS = 12000;

export interface AgentEvents {
	onToolCall?(name: string, args: Record<string, unknown>): void;
}

export interface AgentOptions {
	chat(messages: OllamaMessage[], tools?: OllamaTool[]): Promise<OllamaMessage>;
	host: ToolHost;
	userPrompt: string;
	maxSteps?: number;
	events?: AgentEvents;
}

export interface AgentResult {
	answer: string;
	toolCalls: { name: string; args: Record<string, unknown> }[];
}

function parseArguments(call: OllamaToolCall): Record<string, unknown> {
	const raw = call.function.arguments;
	if (raw === undefined || raw === null) {
		return {};
	}
	if (typeof raw === 'string') {
		try {
			const parsed = JSON.parse(raw);
			return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
		} catch {
			return {};
		}
	}
	return raw;
}

function asString(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function asInt(value: unknown): number | undefined {
	const n = typeof value === 'string' ? Number(value) : value;
	return typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : undefined;
}

export async function runTool(host: ToolHost, name: string, args: Record<string, unknown>): Promise<string> {
	switch (name) {
		case 'scan_file':
			return host.scanFile(asString(args.path));
		case 'scan_workspace':
			return host.scanWorkspace();
		case 'list_findings':
			return host.listFindings({ severity: asString(args.severity), path: asString(args.path) });
		case 'finding_details': {
			const path = asString(args.path);
			const line = asInt(args.line);
			if (!path || line === undefined) {
				return 'Error: finding_details needs path and line.';
			}
			return host.findingDetails({ path, line });
		}
		case 'read_file': {
			const path = asString(args.path);
			if (!path) {
				return 'Error: read_file needs path.';
			}
			return host.readFile({ path, startLine: asInt(args.start_line), endLine: asInt(args.end_line) });
		}
		default:
			return `Error: there is no tool named ${JSON.stringify(name)}.`;
	}
}

function capResult(text: string): string {
	return text.length > MAX_TOOL_RESULT_CHARS
		? text.slice(0, MAX_TOOL_RESULT_CHARS) + '\n[result cut to fit; ask for less]'
		: text;
}

/**
 * Asks the model, runs the tools it calls, and feeds the results back, until
 * it answers in plain text or maxSteps is reached. On the last step tools are
 * withheld so the model has to answer.
 */
export async function runAgent(options: AgentOptions): Promise<AgentResult> {
	const maxSteps = options.maxSteps ?? 6;
	const messages: OllamaMessage[] = [
		{ role: 'system', content: AGENT_SYSTEM_PROMPT },
		{ role: 'user', content: options.userPrompt },
	];
	const toolCalls: AgentResult['toolCalls'] = [];

	for (let step = 0; step < maxSteps; step++) {
		const lastStep = step === maxSteps - 1;
		const reply = await options.chat(messages, lastStep ? undefined : AGENT_TOOLS);
		const calls = reply.tool_calls ?? [];

		if (calls.length === 0 || lastStep) {
			return { answer: reply.content.trim() || 'The model returned an empty answer.', toolCalls };
		}

		messages.push({ role: 'assistant', content: reply.content ?? '', tool_calls: calls });

		for (const call of calls) {
			const name = call.function?.name ?? '';
			const args = parseArguments(call);
			toolCalls.push({ name, args });
			options.events?.onToolCall?.(name, args);
			let result: string;
			try {
				result = await runTool(options.host, name, args);
			} catch (error) {
				result = `Error: ${error instanceof Error ? error.message : String(error)}`;
			}
			messages.push({ role: 'tool', tool_name: name, content: capResult(result) });
		}
	}

	return { answer: 'The model did not finish within the step limit.', toolCalls };
}
