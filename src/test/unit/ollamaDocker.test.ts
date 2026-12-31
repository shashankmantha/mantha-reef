import * as assert from 'assert';
import * as http from 'http';
import { AddressInfo } from 'net';

import { pullOllamaModel } from '../../agent/ollamaPull';
import { DockerResult } from '../../docker/dockerCli';
import { buildRunArgs, ContainerSettings, detectGpu, OllamaContainer, resolveImage } from '../../docker/ollamaContainer';

const SETTINGS: ContainerSettings = { image: 'ollama/ollama:latest', port: 11435, gpu: 'none', contextLength: 8192 };

/** Just enough of the docker CLI to follow one container through its life. */
class FakeDocker {
	log: string[] = [];
	image: string | undefined = 'sha256:one';
	container: { running: boolean; labels: Record<string, string>; image: string } | undefined;
	runError = '';
	daemonError = '';

	readonly run = async (args: string[]): Promise<DockerResult> => {
		const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
		const fail = (stderr: string) => ({ code: 1, stdout: '', stderr });
		const verb = args[0] === 'container' || args[0] === 'image' ? `${args[0]} ${args[1]}` : args[0];
		switch (verb) {
			case 'version': return this.daemonError ? fail(this.daemonError) : ok('29.0');
			case 'info': return ok('{"Runtimes":{"runc":{}}}');
			case 'logs': return ok('last log line');
			case 'image inspect': return this.image ? ok(`${this.image}\n`) : fail('No such image');
			case 'container inspect':
				return this.container
					? ok(JSON.stringify([{
						Image: this.container.image,
						State: { Running: this.container.running },
						Config: { Labels: this.container.labels },
					}]))
					: fail('Error response from daemon: No such container: mantha-reef-ollama');
		}
		this.log.push(verb);
		switch (verb) {
			case 'pull': this.image = 'sha256:one'; break;
			case 'rm': this.container = undefined; break;
			case 'start': this.container!.running = true; break;
			case 'stop': this.container!.running = false; break;
			case 'run': {
				const labels = Object.fromEntries(
					args.flatMap((arg, i) => (args[i - 1] === '--label' ? [[arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]] : []))
				);
				this.container = { running: !this.runError, labels, image: this.image! };
				if (this.runError) {
					return fail(this.runError);
				}
			}
		}
		return ok();
	};
}

function setup() {
	const docker = new FakeDocker();
	const container = new OllamaContainer(docker.run, async () => docker.container?.running === true);
	const start = (settings: Partial<ContainerSettings> = {}, confirm = true) =>
		container.start({ ...SETTINGS, ...settings }, { confirmImagePull: async () => confirm });
	return { docker, container, start };
}

suite('Ollama container', () => {
	test('publishes on loopback only and is locked down', () => {
		const args = buildRunArgs(SETTINGS, 'none');
		const after = (flag: string) => args.filter((_, i) => args[i - 1] === flag);
		assert.deepStrictEqual(after('--publish'), ['127.0.0.1:11435:11434']);
		assert.deepStrictEqual(after('--cap-drop'), ['ALL']);
		assert.deepStrictEqual(after('--volume'), ['mantha-reef-ollama:/root/.ollama']);
		assert.ok(args.includes('--read-only'));
		assert.ok(after('--env').includes('OLLAMA_NO_CLOUD=1'));
		assert.strictEqual(args[args.length - 1], 'ollama/ollama:latest');
	});

	test('picks GPU flags and image', () => {
		assert.ok(buildRunArgs(SETTINGS, 'nvidia').join(' ').includes('--gpus all'));
		assert.ok(buildRunArgs(SETTINGS, 'amd').join(' ').includes('--device /dev/kfd'));
		assert.strictEqual(resolveImage('ollama/ollama:latest', 'amd'), 'ollama/ollama:rocm');
		assert.strictEqual(resolveImage('my/ollama:1', 'amd'), 'my/ollama:1');
		assert.throws(() => resolveImage('--privileged', 'none'), /not a valid Docker image/);
	});

	test('detects NVIDIA from docker info', () => {
		assert.strictEqual(detectGpu('{"Runtimes":{"runc":{},"nvidia":{}}}'), 'nvidia');
		assert.strictEqual(detectGpu('{"DiscoveredDevices":[{"Source":"cdi","ID":"nvidia.com/gpu=0"}]}'), 'nvidia');
		assert.strictEqual(detectGpu('{"Runtimes":{"runc":{}},"DiscoveredDevices":null}'), 'none');
		assert.strictEqual(detectGpu('oops'), 'none');
	});

	test('creates once, then reuses, and restarts after a stop', async () => {
		const { docker, container, start } = setup();
		await start();
		await start();
		assert.deepStrictEqual(docker.log, ['run']);
		assert.strictEqual(await container.stop(), true);
		assert.strictEqual(await container.stop(), false);
		await start();
		assert.deepStrictEqual(docker.log, ['run', 'stop', 'start']);
	});

	test('recreates when a setting or the image changes', async () => {
		const { docker, start } = setup();
		await start();
		await start({ port: 12000 });
		docker.image = 'sha256:two';
		await start({ port: 12000 });
		assert.deepStrictEqual(docker.log, ['run', 'rm', 'run', 'rm', 'run']);
	});

	test('asks before downloading the image', async () => {
		const { docker, start } = setup();
		docker.image = undefined;
		assert.deepStrictEqual(await start({}, false), { started: false });
		assert.deepStrictEqual(docker.log, []);
		assert.strictEqual((await start()).started, true);
		assert.deepStrictEqual(docker.log, ['pull', 'run']);
	});

	test('never touches a container it did not create', async () => {
		const { docker, container, start } = setup();
		docker.container = { running: false, labels: {}, image: 'x' };
		await assert.rejects(start(), /did not create it/);
		await assert.rejects(container.stop(), /did not create it/);
		await assert.rejects(container.wake(11435), /did not create it/);
		assert.deepStrictEqual(docker.log, []);
	});

	test('explains a busy port and cleans up', async () => {
		const { docker, start } = setup();
		docker.runError = 'Bind for 127.0.0.1:11435 failed: port is already allocated';
		await assert.rejects(start(), /Port 11435 is already in use/);
		assert.strictEqual(docker.container, undefined);
	});

	test('reports a daemon that is not running', async () => {
		const { docker, start } = setup();
		docker.daemonError = 'failed to connect to the docker API';
		await assert.rejects(start(), /not answering/);
	});

	test('wake restarts a stopped container but never creates one', async () => {
		const { docker, container, start } = setup();
		await assert.rejects(container.wake(11435), /no Ollama container yet/);
		assert.deepStrictEqual(docker.log, []);
		await start();
		await container.stop();
		await container.wake(11435);
		assert.deepStrictEqual(docker.log, ['run', 'stop', 'start']);
	});
});

suite('model download', () => {
	async function pullFrom(chunks: string[], status = 200) {
		const server = http.createServer((_request, response) => {
			response.writeHead(status);
			chunks.forEach(chunk => response.write(chunk));
			response.end();
		});
		await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
		const seen: (number | undefined)[] = [];
		try {
			const { port } = server.address() as AddressInfo;
			await pullOllamaModel(`http://127.0.0.1:${port}/api/chat`, 'm', progress => seen.push(progress.percent));
		} finally {
			server.close();
		}
		return seen;
	}

	test('reports progress across split chunks', async () => {
		assert.deepStrictEqual(
			await pullFrom(['{"status":"pulling","total":200,"comp', 'leted":50}\n{"status":"success"}']),
			[25, undefined]
		);
	});

	test('fails on an error in the stream or an early end', async () => {
		await assert.rejects(pullFrom(['{"status":"pulling manifest"}\n{"error":"file does not exist"}\n']), /file does not exist/);
		await assert.rejects(pullFrom(['{"status":"pulling"}\n']), /ended early/);
		await assert.rejects(pullFrom(['nope'], 500), /500 nope/);
	});
});
