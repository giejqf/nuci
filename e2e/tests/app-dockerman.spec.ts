// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import { type Status, type Job } from '../../apps/nuci-app-dockerman/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
function ssh(script: string, binary = false) {
	return execFileSync('bash', ['-c', ". tools/qemu/common.sh\nlab_ssh 'sh -s'"], {
		cwd: fileURLToPath(new URL('../..', import.meta.url)),
		input: script,
		encoding: binary ? undefined : 'utf8',
		timeout: 30000,
		maxBuffer: 8 * 1024 * 1024,
	});
}
test('dockerman: installed app manages real containers, terminal, archives, images, networks and volumes', async ({
	page,
}) => {
	test.setTimeout(slow(360000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const call = <T>(method: string, args: Record<string, unknown> = {}) =>
		rpc.client.call<T>('nuci.docker', method, args);
	const suffix = Date.now().toString(36),
		name = `nuci-e2e-${suffix}`,
		image = `nuci-e2e-${suffix}:local`,
		volume = `nuci-e2e-vol-${suffix}`,
		network = `nuci-e2e-net-${suffix}`;
	const before = String(
		ssh('sha256sum /etc/config/network /etc/config/firewall /etc/init.d/dockerd\n'),
	);
	const status = () => call<Status>('status');
	async function action(operation: string, params: Record<string, unknown> = {}) {
		const j = await call<{ id: string }>('request', {
			operation,
			payload: JSON.stringify(params),
		});
		let result: Job | undefined;
		await expect
			.poll(
				async () => {
					result = await call<Job>('job', { id: j.id });
					if (result.running || result.ok === undefined) return false;
					// The next request is refused until the job's wrapper has ended too.
					return !(await status()).action.running;
				},
				{ timeout: slow(120000) },
			)
			.toBe(true);
		await call('job_remove', { id: j.id });
		expect(result!.ok, JSON.stringify(result)).toBe(true);
		return result!.data;
	}
	async function renew() {
		await call('refresh');
		await expect
			.poll(async () => (await status()).refresh.running, { timeout: slow(30000) })
			.toBe(false);
	}
	const view = (tab: string) => page.getByRole('tab', { name: tab, exact: true }).click();
	const dialog = page.getByTestId('docker-dialog');
	const field = (key: string) => dialog.getByTestId(`docker-field-${key}`);
	const row = (text: string) => page.locator('main').getByRole('row').filter({ hasText: text });
	/** Opens an operation of a resource from its "More actions" dialog. */
	async function choose(tab: string, resource: string, op: string) {
		await view(tab);
		await row(resource).first().getByTestId('docker-row-more').click();
		await page.getByTestId('docker-more').getByTestId(`docker-more-${op}`).click();
	}
	const execute = () => dialog.getByTestId('docker-execute').click();
	/** Runs a dialog that closes when the Engine has done it. */
	async function complete() {
		await execute();
		await expect(dialog).toBeHidden({ timeout: slow(120000) });
	}
	/** Starts, stops or restarts the daemon and waits for the end of the job. */
	async function daemon(name: string) {
		await call('service', { action: name });
		await expect
			.poll(async () => (await status()).service.running, { timeout: slow(120000) })
			.toBe(false);
	}
	/** The daemon opens its socket a while after its start. */
	const connect = () =>
		expect
			.poll(
				async () => {
					await renew();
					return (await status()).connected;
				},
				{ timeout: slow(120000), intervals: [2000] },
			)
			.toBe(true);
	/** The router's own overlay cannot carry Docker's: move its data for this test. */
	const daemonSettings = async (values: Record<string, string | null>) => {
		for (const [option, value] of Object.entries(values))
			if (value === null) await rpc.uci.delete('dockerd', 'globals', [option]);
			else await rpc.uci.set('dockerd', 'globals', { [option]: value });
		await rpc.uci.apply(false);
		await daemon('restart');
		await connect();
	};
	const moved = '/overlay/nuci-e2e-docker';
	let dataRoot: string | null | undefined;
	let transferred = '';
	let started = false;
	try {
		await renew();
		started = !(await status()).connected;
		if (started) {
			await daemon('start');
			await connect();
		}
		if ((await status()).info.RootFilesystem === 'overlay') {
			dataRoot = ((await rpc.uci.get('dockerd', 'globals', 'data_root')) as string) ?? null;
			await daemonSettings({ data_root: moved });
			expect((await status()).info.DockerRootDir).toBe(moved);
		}
		const tar = ssh(
			`set -e
umask 077
mkdir -p '/tmp/${name}/bin' '/tmp/${name}/lib' '/tmp/${name}/data' '/tmp/${name}/tmp'
cp /bin/busybox '/tmp/${name}/bin/busybox'
ln -s busybox '/tmp/${name}/bin/sh'
cp -L /lib/ld-musl-aarch64.so.1 /lib/libc.so /lib/libgcc_s.so.1 '/tmp/${name}/lib/'
tar -C '/tmp/${name}' -cf - .
`,
			true,
		) as Buffer;
		await login(page, 'services/dockerman');
		await expect(page.getByTestId('docker-connection')).toContainText('Engine');
		await expect(page.getByTestId('docker-stacked')).toHaveCount(0);
		await view('Images');
		await page.getByTestId('docker-image-import').click();
		await field('repo').fill(image.split(':')[0]!);
		await field('tag').fill('local');
		await execute();
		await expect(dialog.getByText('Choose a file.')).toBeVisible();
		await dialog
			.getByLabel('Root file system', { exact: true })
			.setInputFiles({ name: 'rootfs.tar', mimeType: 'application/x-tar', buffer: tar });
		await complete();
		expect(await action('image.inspect', { id: image })).toHaveProperty('Id');
		await action('network.create', {
			spec: { Name: network + '-base', Driver: 'bridge', Internal: true },
		});
		await renew();
		await view('Volumes');
		await page.getByTestId('docker-volume-create').click();
		await field('name').fill('not a name');
		await execute();
		await expect(field('name')).toHaveAttribute('aria-invalid', 'true');
		await field('name').fill(volume);
		await complete();
		await view('Containers');
		await page.getByTestId('docker-container-create').click();
		await field('image').selectOption(image);
		await field('name').fill(name);
		await field('command').fill('/bin/busybox sleep 3600');
		await field('network').selectOption(network + '-base');
		await field('memory').fill('16');
		await field('pids').fill('32');
		for (const [key, value] of [
			['binds', `${volume}:/data`],
			['env', 'NUCI_PRIVATE=secret-value'],
		])
			await field(key!).getByRole('textbox').last().fill(value!);
		await field('extra').fill('{"Labels":{"nuci":"e2e"}}');
		await field('start').uncheck();
		await complete();
		const created = (await action('container.inspect', { id: name })) as {
			Config: { Labels: Record<string, string>; Env: string[]; Cmd: string[] };
			HostConfig: { Memory: number; PidsLimit: number; Binds: string[]; NetworkMode: string };
			State: { Status: string };
		};
		expect(created.State.Status).toBe('created');
		expect(created.Config.Labels.nuci).toBe('e2e');
		expect(created.Config.Cmd).toEqual(['/bin/busybox', 'sleep', '3600']);
		expect(created.HostConfig).toMatchObject({
			Memory: 16777216,
			PidsLimit: 32,
			Binds: [`${volume}:/data`],
			NetworkMode: network + '-base',
		});
		await row(name).getByTestId('docker-row-start').click();
		await expect(row(name).getByTestId('docker-state')).toHaveText('Running', {
			timeout: slow(60000),
		});
		await renew();
		expect(JSON.stringify(await status())).not.toContain('secret-value');
		const exec = (await action('container.exec', {
			id: name,
			command: [
				'/bin/sh',
				'-c',
				'echo archive-roundtrip >/data/proof; echo nuci-native-exec',
			],
		})) as { output_b64: string; exit_code: number };
		expect(Buffer.from(exec.output_b64, 'base64').toString()).toContain('nuci-native-exec');
		expect(exec.exit_code).toBe(0);
		// Everyone who may look at the page sees the events, but not the commands.
		// A refresh in the same second as the command does not list it yet.
		await expect
			.poll(
				async () => {
					await renew();
					return (await status()).events.map((e) => e.action);
				},
				{ timeout: slow(20000) },
			)
			.toContain('exec_start');
		expect(JSON.stringify((await status()).events)).not.toContain('nuci-native-exec');
		await choose('Containers', name, 'exec');
		await field('command').fill('/bin/sh -c "echo \'two  words\'; exit 3"');
		await execute();
		await expect(dialog.getByTestId('docker-result')).toHaveText('two  words\n');
		await expect(dialog.getByTestId('docker-exit')).toContainText('3');
		await dialog.getByTestId('docker-close').click();
		await row(name).getByTestId('docker-row-console').click();
		const terminal = page.getByRole('textbox', { name: 'Container terminal', exact: true });
		await expect(terminal).toBeFocused();
		await terminal.pressSequentially('echo nuci-terminal-roundtrip');
		await terminal.press('Enter');
		await expect.poll(() => terminal.inputValue()).toContain('nuci-terminal-roundtrip\n');
		await page.getByTestId('docker-console-close').click();
		await expect(page.getByTestId('docker-console')).toBeHidden();
		await expect
			.poll(async () => {
				const top = (await action('container.top', { id: name })) as {
					Processes: string[][];
				};
				return top.Processes.some((row) => row.join(' ').includes('/bin/sh'));
			})
			.toBe(false);
		const stats = await action('container.stats', { id: name });
		expect(stats).toHaveProperty('memory_stats');
		await choose('Containers', name, 'stats');
		await expect(dialog.getByTestId('docker-result')).toContainText('of 16 MiB');
		await dialog.getByTestId('docker-close').click();
		await choose('Containers', name, 'top');
		await expect(dialog.getByTestId('docker-result')).toContainText('sleep 3600');
		await dialog.getByTestId('docker-close').click();
		await action('container.pause', { id: name });
		const inspected = (await action('container.inspect', { id: name })) as {
			State: { Paused: boolean };
		};
		expect(inspected.State.Paused).toBe(true);
		await action('container.unpause', { id: name });
		await action('container.update', {
			id: name,
			spec: { Memory: 25165824, MemorySwap: 50331648, PidsLimit: 40 },
		});
		await action('container.rename', { id: name, name: name + '-renamed' });
		await action('container.rename', { id: name + '-renamed', name });
		await action('network.create', {
			spec: {
				Name: network,
				Driver: 'bridge',
				Internal: true,
				IPAM: { Config: [{ Subnet: '198.18.226.0/24' }] },
			},
		});
		await action('network.connect', { id: network, container: name });
		const net = (await action('network.inspect', { id: network })) as {
			Containers: Record<string, unknown>;
		};
		expect(Object.keys(net.Containers)).toHaveLength(1);
		await action('network.disconnect', { id: network, container: name });
		const archive = (await action('container.archive_get', {
			id: name,
			path: '/data/proof',
		})) as { download: string; size: number };
		transferred = archive.download;
		expect(archive.size).toBeGreaterThan(0);
		const chunks: Buffer[] = [];
		let offset = 0;
		for (;;) {
			const c = await call<{ data: string; offset: number; done: boolean }>('transfer_read', {
				id: transferred,
				offset,
				length: 32768,
			});
			chunks.push(Buffer.from(c.data, 'base64'));
			offset = c.offset;
			if (c.done) break;
		}
		const bytes = Buffer.concat(chunks);
		expect(bytes.includes(Buffer.from('archive-roundtrip'))).toBe(true);
		await call('transfer_remove', { id: transferred });
		transferred = '';
		const upload = await call<{ id: string }>('upload_begin', { size: bytes.length });
		transferred = upload.id;
		for (let offset = 0; offset < bytes.length; offset += 32768)
			await call('upload_chunk', {
				id: transferred,
				offset,
				data: bytes.subarray(offset, offset + 32768).toString('base64'),
			});
		await action('container.archive_put', { id: name, path: '/tmp', upload: transferred });
		transferred = '';
		const read = (await action('container.exec', {
			id: name,
			command: ['/bin/busybox', 'cat', '/tmp/proof'],
		})) as { output_b64: string };
		expect(Buffer.from(read.output_b64, 'base64').toString()).toBe('archive-roundtrip\n');
		await action('image.commit', {
			container: name,
			repo: image.split(':')[0],
			tag: 'committed',
		});
		await action('image.tag', { id: image, repo: image.split(':')[0], tag: 'tagged' });
		expect(await action('image.history', { id: image })).toBeInstanceOf(Array);
		await renew();
		await view('Images');
		const dl = page.waitForEvent('download');
		await choose('Images', image, 'save');
		const download = await dl;
		await expect(dialog).toBeHidden();
		const downloaded = await download.path();
		expect(downloaded).toBeTruthy();
		await page.getByTestId('docker-image-load').click();
		await dialog.getByLabel('Saved images', { exact: true }).setInputFiles(downloaded!);
		await complete();
		// What the Engine refuses is said in the dialog, which stays open.
		await page.getByTestId('docker-image-pull').click();
		await field('image').fill('127.0.0.1:1/nuci/none');
		await execute();
		await expect(dialog.getByTestId('docker-error')).toContainText('127.0.0.1:1', {
			timeout: slow(60000),
		});
		await dialog.getByTestId('docker-close').click();
		const buildTar = ssh(
			`set -e\nprintf 'FROM scratch\\nCOPY data/proof /proof\\n' >'/tmp/${name}/Dockerfile'\nprintf 'build-roundtrip\\n' >'/tmp/${name}/data/proof'\ntar -C '/tmp/${name}' -cf - Dockerfile data/proof\n`,
			true,
		) as Buffer;
		await page.getByTestId('docker-image-build').click();
		await field('tag').fill(image.split(':')[0] + ':built');
		await dialog
			.getByLabel('Build context', { exact: true })
			.setInputFiles({ name: 'build.tar', mimeType: 'application/x-tar', buffer: buildTar });
		await execute();
		await expect(dialog.getByTestId('docker-result')).toContainText('COPY data/proof', {
			timeout: slow(120000),
		});
		await dialog.getByTestId('docker-close').click();
		expect(
			await action('image.inspect', { id: image.split(':')[0] + ':built' }),
		).toHaveProperty('Id');
		await action('container.stop', { id: name });
		await action('container.start', { id: name });
		const persisted = (await action('container.exec', {
			id: name,
			command: ['/bin/busybox', 'cat', '/data/proof'],
		})) as { output_b64: string };
		expect(Buffer.from(persisted.output_b64, 'base64').toString()).toBe('archive-roundtrip\n');
		await action('container.restart', { id: name });
		await action('container.logs', { id: name });
		expect(await action('system.df')).toHaveProperty('Images');
		await view('Settings');
		const logLevel = page.getByTestId('docker-log-level'),
			prior = await logLevel.inputValue();
		for (const level of [prior === 'error' ? 'warn' : 'error', prior]) {
			const committed = await rpc.uci.get('dockerd', 'globals', 'log_level');
			await logLevel.selectOption(level);
			expect(await rpc.uci.get('dockerd', 'globals', 'log_level')).toBe(committed);
			await page.getByTestId('apply-apply').click();
			await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
			expect(await rpc.uci.get('dockerd', 'globals', 'log_level')).toBe(level || undefined);
		}
		// The daemon has restarted with the applied setting; deleting asks first.
		await expect(page.getByTestId('docker-connection')).toContainText('Engine', {
			timeout: slow(120000),
		});
		await renew();
		await choose('Containers', name, 'remove');
		await expect(dialog.getByTestId('docker-warning')).toBeVisible();
		await dialog.getByTestId('docker-close').click();
		await action('container.inspect', { id: name });
		await choose('Containers', name, 'remove');
		await field('force').check();
		await complete();
		await expect(row(name)).toHaveCount(0, { timeout: slow(60000) });
		expect(
			String(ssh('sha256sum /etc/config/network /etc/config/firewall /etc/init.d/dockerd\n')),
		).toBe(before);
	} finally {
		if (transferred) await call('transfer_remove', { id: transferred }).catch(() => {});
		await action('container.remove', { id: name, force: true }).catch(() => {});
		await action('container.remove', { id: name + '-renamed', force: true }).catch(() => {});
		await action('network.remove', { id: network }).catch(() => {});
		await action('network.remove', { id: network + '-base' }).catch(() => {});
		await action('volume.remove', { id: volume }).catch(() => {});
		for (const tag of ['local', 'tagged', 'committed', 'built'])
			await action('image.remove', {
				id: image.split(':')[0] + ':' + tag,
				force: true,
			}).catch(() => {});
		if (dataRoot !== undefined) {
			await daemonSettings({ data_root: dataRoot });
			// The daemon leaves its data directory mounted on itself.
			ssh(`umount '${moved}' 2>/dev/null\nrm -rf '${moved}'\n`);
		}
		ssh(`rm -rf '/tmp/${name}'\n`);
		if (started) await daemon('stop');
		await renew();
		await rpc.session.logout();
	}
});
appChecks({
	id: 'dockerman',
	route: 'services/dockerman',
	username: 'nucivdocker',
	ready: 'docker-connection',
	control: { object: 'nuci.docker', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{
			object: 'nuci.docker',
			method: 'request',
			args: { operation: 'container.start', payload: '{"id":"private"}' },
		},
		{ object: 'nuci.docker', method: 'console_begin', args: { payload: '{"id":"private"}' } },
		{ object: 'uci', method: 'get', args: { config: 'dockerd' } },
		{ object: 'uci', method: 'get', args: { config: 'nuci_docker' } },
	],
});
