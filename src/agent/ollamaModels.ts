export interface OllamaModelInfo {
	name: string;
	model?: string;
	modified_at?: string;
	size?: number;
	digest?: string;
	details?: {
		parent_model?: string;
		format?: string;
		family?: string;
		families?: string[];
		parameter_size?: string;
		quantization_level?: string;
	};
}

interface OllamaTagsResponse {
	models?: OllamaModelInfo[];
}

export function getOllamaBaseUrl(endpoint: string): string {
	if (endpoint.endsWith('/api/chat')) {
		return endpoint.slice(0, -'/api/chat'.length);
	}

	return endpoint.replace(/\/$/, '');
}

export async function listOllamaModels(endpoint: string): Promise<OllamaModelInfo[]> {
	const baseUrl = getOllamaBaseUrl(endpoint);
	const response = await fetch(`${baseUrl}/api/tags`);

	if (!response.ok) {
		throw new Error(`Failed to list Ollama models: ${response.status} ${response.statusText}`);
	}

	const data = await response.json() as OllamaTagsResponse;

	return data.models ?? [];
}
interface OllamaShowResponse {
	capabilities?: string[];
}

/**
 * Whether a model can call tools, from Ollama's /api/show capabilities.
 * Returns undefined when Ollama doesn't report capabilities (older servers),
 * so callers can still try tools and fall back on a "does not support tools" error.
 */
export async function modelSupportsTools(endpoint: string, model: string): Promise<boolean | undefined> {
	try {
		const response = await fetch(`${getOllamaBaseUrl(endpoint)}/api/show`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ model }),
		});
		if (!response.ok) {
			return undefined;
		}
		const data = await response.json() as OllamaShowResponse;
		return Array.isArray(data.capabilities) ? data.capabilities.includes('tools') : undefined;
	} catch {
		return undefined;
	}
}

export interface OllamaModelWithCapabilities extends OllamaModelInfo {
	supportsTools?: boolean;
}

export async function listOllamaModelsWithCapabilities(endpoint: string): Promise<OllamaModelWithCapabilities[]> {
	const models = await listOllamaModels(endpoint);
	return Promise.all(
		models.map(async model => ({
			...model,
			supportsTools: await modelSupportsTools(endpoint, model.name || model.model || ''),
		}))
	);
}
