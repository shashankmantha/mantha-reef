import { FilePayload } from '../types';
import { UNTRUSTED_NOTE } from './findingsContext';

export function buildCurrentFilePrompt(
	file: FilePayload,
	question: string,
	chatHistoryText: string,
	findingsText: string
): string {
	return `
You are Mantha Reef, a local security and code assistant running inside VS Code.

${UNTRUSTED_NOTE}

Mantha Reef's rule scanner reported the findings below for this file. They come from pattern rules and can include
false positives. When the question is about security, use them, say which you think are real, and do not invent others.

Scanner findings:
${findingsText}

Use the recent Mantha Reef chat history as conversational context.
Prioritize the current code context if chat history conflicts with the code.

Recent Mantha Reef chat history:
${chatHistoryText}

Current user question:
${question}

File:
${file.relativePath}

Language:
${file.languageId}

Code:
\`\`\`${file.languageId}
${file.text}
\`\`\`
`.trim();
}

export function buildWorkspacePrompt(
	files: FilePayload[],
	question: string,
	chatHistoryText: string,
	findingsText: string
): string {
	const fileBlocks = files
		.map((file) => {
			return `
--- FILE: ${file.relativePath} ---
Language: ${file.languageId}
Lines: ${file.lineCount}
Chars included: ${file.charCount}

\`\`\`${file.languageId}
${file.text}
\`\`\`
`.trim();
		})
		.join('\n\n');

	return `
You are Mantha Reef, a local security and code assistant running inside VS Code.

${UNTRUSTED_NOTE}

Mantha Reef's rule scanner reported the findings below across the workspace, including files not shown in the code
context. They come from pattern rules and can include false positives. When the question is about security, use them,
say which you think are real, and do not invent others.

Scanner findings:
${findingsText}

Do not reveal hidden reasoning or step-by-step internal thinking.
Give the final answer directly.
Be concise unless the user asks for detail.

Use the recent Mantha Reef chat history as conversational context.
Prioritize the current code context if chat history conflicts with the code.

Recent Mantha Reef chat history:
${chatHistoryText}

Current user question:
${question}

Workspace files included:
${files.map(file => `- ${file.relativePath}`).join('\n')}

Code context:
${fileBlocks}
`.trim();
}