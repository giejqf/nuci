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
					return !result.running && result.ok !== undefined;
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
	const view = (tab: string) =>
		page
			.getByRole('navigation', { name: 'Docker views' })
			.getByRole('button', { name: tab, exact: true })
			.click();
	async function choose(op: string) {
		await view('Actions');
		await page.getByLabel('Operation', { exact: true }).selectOption(op);
	}
	async function execute() {
		await page.getByTestId('docker-execute').click();
		await expect(page.getByTestId('docker-execute')).toBeEnabled({ timeout: slow(120000) });
		await expect(page.locator('main [role="alert"]')).toHaveCount(0);
	}
	let transferred = '';
	try {
		await renew();
		expect((await status()).connected).toBe(true);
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
		await expect(page.getByTestId('docker-connection')).toContainText('Connected');
		await choose('image.import');
		await page.getByLabel('Repository', { exact: true }).fill(image.split(':')[0]!);
		await page.getByLabel('Tag', { exact: true }).fill('local');
		await page
			.getByLabel('Tar archive', { exact: true })
			.setInputFiles({ name: 'rootfs.tar', mimeType: 'application/x-tar', buffer: tar });
		await execute();
		expect(await action('image.inspect', { id: image })).toHaveProperty('Id');
		await action('network.create', {
			spec: { Name: network + '-base', Driver: 'bridge', Internal: true },
		});
		await choose('volume.create');
		await page
			.getByLabel('Engine API JSON configuration')
			.fill(JSON.stringify({ Name: volume }));
		await execute();
		await choose('container.create');
		await page.getByLabel('Name', { exact: true }).fill(name);
		await page.getByLabel('Engine API JSON configuration').fill(
			JSON.stringify({
				Image: image,
				Cmd: ['/bin/busybox', 'sleep', '3600'],
				Env: ['NUCI_PRIVATE=secret-value'],
				HostConfig: {
					NetworkMode: network + '-base',
					Memory: 16777216,
					PidsLimit: 32,
					Mounts: [{ Type: 'volume', Source: volume, Target: '/data' }],
				},
			}),
		);
		await execute();
		await action('container.start', { id: name });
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
		await choose('container.console');
		await page.getByLabel('Resource ID or name').fill(name);
		await execute();
		const terminal = page.getByRole('textbox', { name: 'Container terminal', exact: true });
		await terminal.focus();
		await terminal.pressSequentially('echo nuci-terminal-roundtrip');
		await terminal.press('Enter');
		await expect.poll(() => terminal.inputValue()).toContain('nuci-terminal-roundtrip\n');
		await page.getByRole('button', { name: 'Close console', exact: true }).click();
		await expect(page.getByText('Console closed', { exact: true })).toBeVisible();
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
		await choose('image.save');
		await page.getByLabel('Resource ID or name').fill(image);
		const dl = page.waitForEvent('download');
		await execute();
		const download = await dl;
		const downloaded = await download.path();
		expect(downloaded).toBeTruthy();
		await choose('image.load');
		await page.getByLabel('Tar archive', { exact: true }).setInputFiles(downloaded!);
		await execute();
		const buildTar = ssh(
			`set -e\nprintf 'FROM scratch\\nCOPY data/proof /proof\\n' >'/tmp/${name}/Dockerfile'\nprintf 'build-roundtrip\\n' >'/tmp/${name}/data/proof'\ntar -C '/tmp/${name}' -cf - Dockerfile data/proof\n`,
			true,
		) as Buffer;
		await choose('image.build');
		await page.getByLabel('Tag', { exact: true }).fill(image.split(':')[0] + ':built');
		await page
			.getByLabel('Tar archive', { exact: true })
			.setInputFiles({ name: 'build.tar', mimeType: 'application/x-tar', buffer: buildTar });
		await execute();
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
		const logLevel = page.getByLabel('Log level', { exact: true }),
			prior = await logLevel.inputValue();
		await logLevel.fill(prior === 'error' ? 'warn' : 'error');
		expect(await rpc.uci.get('dockerd', 'globals', 'log_level')).toBe(prior || undefined);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await view('Settings');
		await logLevel.fill(prior);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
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
		ssh(`rm -rf '/tmp/${name}'\n`);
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
