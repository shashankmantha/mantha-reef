/**
 * Runs Ollama in one Docker container that Mantha Reef owns.
 * No vscode import, so it can be unit tested with plain mocha.
 */
import { DockerRunner } from './dockerCli';

export const CONTAINER_NAME = 'mantha-reef-ollama';
export const VOLUME_NAME = 'mantha-reef-ollama';
export const DEFAULT_OLLAMA_IMAGE = 'ollama/ollama:latest';
export const ROCM_OLLAMA_IMAGE = 'ollama/ollama:rocm';
/** Not Ollama's own 11434, so a local Ollama can keep running next to the container. */
export const DEFAULT_DOCKER_PORT = 11435;
export const DEFAULT_CONTEXT_LENGTH = 8192;

const MANAGED_LABEL = 'mantha-reef.managed';
const CONFIG_LABEL = 'mantha-reef.config';

export type GpuSetting = 'auto' | 'none' | 'nvidia' | 'amd';
export type Gpu = Exclude<GpuSetting, 'auto'>;

export interface ContainerSettings {
	image: string;
	port: number;
	gpu: GpuSetting;
	contextLength: number;
}

export type ContainerState = 'missing' | 'foreign' | 'running' | 'stopped';

interface ContainerInfo {
	state: ContainerState;
	config?: string;
	imageId?: string;
}

export interface StartOptions {
	/** Asked before the image is downloaded. Returning false cancels the start. */
	confirmImagePull(image: string): Promise<boolean>;
	onProgress?(message: string): void;
	signal?: AbortSignal;
	healthTimeoutMs?: number;
}

export type StartResult = { started: false } | { started: true; gpu: Gpu; endpoint: string };

export function containerChatEndpoint(port: number): string {
	return `http://127.0.0.1:${port}/api/chat`;
}

export function resolveImage(image: string, gpu: Gpu): string {
	const chosen = image.trim() || DEFAULT_OLLAMA_IMAGE;
	if (/^-|\s/.test(chosen)) {
		throw new Error(`"${chosen}" is not a valid Docker image name. Check manthaReef.docker.image.`);
	}
	// AMD cards need Ollama's ROCm build. Leave an image the user picked alone.
	return gpu === 'amd' && chosen === DEFAULT_OLLAMA_IMAGE ? ROCM_OLLAMA_IMAGE : chosen;
}

/** NVIDIA is the only GPU Docker reports. Expects the JSON of `docker info`. */
export function detectGpu(dockerInfoJson: string): Gpu {
	try {
		const info = JSON.parse(dockerInfoJson) as {
			Runtimes?: Record<string, unknown>;
			DiscoveredDevices?: { ID?: string }[] | null;
		};
		const hasRuntime = Object.keys(info.Runtimes ?? {}).includes('nvidia');
		const hasDevice = (info.DiscoveredDevices ?? []).some(device => device.ID?.startsWith('nvidia.com/gpu'));
		return hasRuntime || hasDevice ? 'nvidia' : 'none';
	} catch {
		return 'none';
	}
}

/** `docker run` arguments, without the config label that start() adds. */
export function buildRunArgs(settings: ContainerSettings, gpu: Gpu): string[] {
	const gpuArgs: Record<Gpu, string[]> = {
		none: [],
		nvidia: ['--gpus', 'all'],
		amd: ['--device', '/dev/kfd', '--device', '/dev/dri'],
	};
	return [
		'run', '--detach',
		'--name', CONTAINER_NAME,
		'--label', `${MANAGED_LABEL}=true`,
		// Loopback only: Ollama has no authentication, and a bare -p would open it to the network.
		'--publish', `127.0.0.1:${settings.port}:11434`,
		'--volume', `${VOLUME_NAME}:/root/.ollama`,
		'--read-only', '--tmpfs', '/tmp',
		'--cap-drop', 'ALL',
		'--security-opt', 'no-new-privileges',
		// Keep Ollama's cloud models off, so code can't leave the machine through them.
		'--env', 'OLLAMA_NO_CLOUD=1',
		'--env', `OLLAMA_CONTEXT_LENGTH=${settings.contextLength}`,
		...gpuArgs[gpu],
		resolveImage(settings.image, gpu),
	];
}

export async function isOllamaUp(port: number): Promise<boolean> {
	try {
		const response = await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(2000) });
		return response.ok;
	} catch {
		return false;
	}
}

export class OllamaContainer {
	constructor(
		private readonly docker: DockerRunner,
		private readonly isUp: (port: number) => Promise<boolean> = isOllamaUp
	) {}

	/** Creates or reuses the container and waits until Ollama answers. */
	async start(settings: ContainerSettings, options: StartOptions): Promise<StartResult> {
		const { signal, onProgress } = options;
		await this.checkDaemon();
		const container = await this.inspect();
		this.refuseForeign(container.state);

		const gpu = settings.gpu === 'auto'
			? detectGpu((await this.docker(['info', '--format', '{{json .}}'])).stdout)
			: settings.gpu;
		const runArgs = buildRunArgs(settings, gpu);
		const image = resolveImage(settings.image, gpu);

		let imageId = await this.imageId(image);
		if (!imageId) {
			if (!(await options.confirmImagePull(image))) {
				return { started: false };
			}
			onProgress?.(`Downloading ${image}...`);
			this.check(await this.docker(['pull', image], { signal, onLine: onProgress }), `Could not download ${image}`);
			imageId = await this.imageId(image);
		}
		signal?.throwIfAborted();

		const config = JSON.stringify(runArgs);
		const upToDate = container.config === config && container.imageId === imageId;
		if (container.state !== 'missing' && !upToDate) {
			// Settings or image changed. Models live in the volume, so nothing is lost.
			onProgress?.('Recreating the container with the current settings...');
			this.check(await this.docker(['rm', '--force', CONTAINER_NAME]), 'Could not replace the old container');
			container.state = 'missing';
		}

		if (container.state === 'missing') {
			onProgress?.('Creating the Ollama container...');
			const result = await this.docker(['run', '--label', `${CONFIG_LABEL}=${config}`, ...runArgs.slice(1)]);
			if (result.code !== 0) {
				// A failed run, for example on a busy port, can leave a dead container behind.
				if ((await this.inspect()).state === 'stopped') {
					await this.docker(['rm', '--force', CONTAINER_NAME]);
				}
				throw new Error(describeRunFailure(result.stderr, settings.port, gpu));
			}
		} else if (container.state === 'stopped') {
			await this.startExisting(settings.port, gpu);
		}

		onProgress?.('Waiting for Ollama to answer...');
		await this.waitUntilUp(settings.port, options.healthTimeoutMs ?? 60_000, signal);
		return { started: true, gpu, endpoint: containerChatEndpoint(settings.port) };
	}

	/**
	 * Before a question: starts a stopped container again. It never creates one or
	 * downloads anything; that needs the user's explicit Start command.
	 */
	async wake(port: number): Promise<void> {
		if (await this.isUp(port)) {
			return;
		}
		await this.checkDaemon();
		const { state } = await this.inspect();
		this.refuseForeign(state);
		if (state === 'missing') {
			throw new Error('There is no Ollama container yet. Run "Mantha Reef: Start Ollama in Docker" first.');
		}
		if (state === 'stopped') {
			await this.startExisting(port, 'none');
		}
		await this.waitUntilUp(port, 60_000);
	}

	/** Stops the container and keeps it, with its models. Returns false if it wasn't running. */
	async stop(): Promise<boolean> {
		await this.checkDaemon();
		const { state } = await this.inspect();
		this.refuseForeign(state);
		if (state !== 'running') {
			return false;
		}
		this.check(await this.docker(['stop', CONTAINER_NAME]), 'Could not stop the Ollama container');
		return true;
	}

	private async startExisting(port: number, gpu: Gpu): Promise<void> {
		const result = await this.docker(['start', CONTAINER_NAME]);
		if (result.code !== 0) {
			throw new Error(describeRunFailure(result.stderr, port, gpu));
		}
	}

	private async checkDaemon(): Promise<void> {
		const result = await this.docker(['version', '--format', '{{.Server.Version}}']);
		if (result.code !== 0) {
			throw new Error(`Docker is installed but not answering. Is it running? ${result.stderr.trim()}`);
		}
	}

	private async inspect(): Promise<ContainerInfo> {
		const result = await this.docker(['container', 'inspect', CONTAINER_NAME]);
		if (result.code !== 0) {
			if (/no such container/i.test(result.stderr)) {
				return { state: 'missing' };
			}
			throw new Error(`Could not inspect the Ollama container: ${result.stderr.trim()}`);
		}
		const [info] = JSON.parse(result.stdout) as {
			Image: string;
			State: { Running: boolean };
			Config: { Labels?: Record<string, string> | null };
		}[];
		const labels = info.Config.Labels ?? {};
		if (labels[MANAGED_LABEL] !== 'true') {
			return { state: 'foreign' };
		}
		return {
			state: info.State.Running ? 'running' : 'stopped',
			config: labels[CONFIG_LABEL],
			imageId: info.Image,
		};
	}

	private async imageId(image: string): Promise<string | undefined> {
		const result = await this.docker(['image', 'inspect', '--format', '{{.Id}}', image]);
		return result.code === 0 ? result.stdout.trim() : undefined;
	}

	private refuseForeign(state: ContainerState): void {
		if (state === 'foreign') {
			throw new Error(
				`A container named ${CONTAINER_NAME} exists, but Mantha Reef did not create it. Rename or remove it, then try again.`
			);
		}
	}

	private async waitUntilUp(port: number, timeoutMs: number, signal?: AbortSignal): Promise<void> {
		const deadline = Date.now() + timeoutMs;
		for (;;) {
			signal?.throwIfAborted();
			if (await this.isUp(port)) {
				return;
			}
			const exited = (await this.inspect()).state !== 'running';
			if (exited || Date.now() >= deadline) {
				const logs = await this.docker(['logs', '--tail', '10', CONTAINER_NAME]);
				throw new Error(
					(exited ? 'The Ollama container stopped right after starting.' : `Ollama did not answer on port ${port} in time.`) +
					`\n${(logs.stderr + logs.stdout).trim()}`
				);
			}
			await new Promise(resolve => setTimeout(resolve, 500));
		}
	}

	private check(result: { code: number; stderr: string }, what: string): void {
		if (result.code !== 0) {
			throw new Error(`${what}: ${result.stderr.trim()}`);
		}
	}
}

function describeRunFailure(stderr: string, port: number, gpu: Gpu): string {
	const detail = stderr.trim();
	if (/port is already allocated|address already in use|ports are not available/i.test(detail)) {
		return `Port ${port} is already in use. Pick another one in manthaReef.docker.port. ${detail}`;
	}
	if (gpu !== 'none') {
		return `Docker could not start Ollama with the ${gpu} GPU. To run on the CPU, set manthaReef.docker.gpu to "none". ${detail}`;
	}
	return `Docker could not start Ollama: ${detail}`;
}
