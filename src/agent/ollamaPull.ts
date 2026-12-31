import { getOllamaBaseUrl } from './ollamaModels';

export interface PullProgress {
	status: string;
	/** 0 to 100 for the layer being downloaded, when Ollama reports sizes. */
	percent?: number;
}

/** Downloads a model through Ollama's streaming /api/pull. Works for local and Docker Ollama. */
export async function pullOllamaModel(
	endpoint: string,
	model: string,
	onProgress: (progress: PullProgress) => void,
	signal?: AbortSignal
): Promise<void> {
	const response = await fetch(`${getOllamaBaseUrl(endpoint)}/api/pull`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ model, stream: true }),
		signal,
	});
	if (!response.ok || !response.body) {
		const body = await response.text().catch(() => '');
		throw new Error(`Ollama could not pull "${model}": ${response.status} ${body || response.statusText}`);
	}

	let succeeded = false;
	const handleLine = (line: string) => {
		if (!line.trim()) {
			return;
		}
		const event = JSON.parse(line) as { status?: string; error?: string; total?: number; completed?: number };
		// Ollama has already sent 200 by the time most pulls fail, so errors arrive in the stream.
		if (event.error) {
			throw new Error(`Ollama could not pull "${model}": ${event.error}`);
		}
		succeeded = event.status === 'success';
		onProgress({
			status: event.status ?? '',
			percent: event.total ? Math.floor(((event.completed ?? 0) / event.total) * 100) : undefined,
		});
	};

	const decoder = new TextDecoder();
	let buffer = '';
	for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
		buffer += decoder.decode(chunk, { stream: true });
		const lines = buffer.split('\n');
		buffer = lines.pop() ?? '';
		lines.forEach(handleLine);
	}
	handleLine(buffer + decoder.decode());

	if (!succeeded) {
		throw new Error(`The download of "${model}" ended early. Pull it again to resume.`);
	}
}
