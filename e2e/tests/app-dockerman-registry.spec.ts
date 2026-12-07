// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Job, Status } from '../../apps/nuci-app-dockerman/src/api';
import { dockerRegistry } from '../lib/docker-registry';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
function configFile(contents?: string): string {
	return execFileSync(
		'bash',
		[
			'-c',
			contents === undefined
				? ". tools/qemu/common.sh\nlab_ssh 'cat /tmp/nuci-docker-probe.json'"
				: ". tools/qemu/common.sh\nlab_ssh 'umask 077; cat >/tmp/nuci-docker-probe.json'",
		],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			input: contents,
			encoding: 'utf8',
			timeout: 30000,
		},
	);
}
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('dockerman: authenticated private registry push and pull through Engine jobs', async () => {
	test.setTimeout(slow(180000));
	const registry = await dockerRegistry(),
		rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const call = <T>(method: string, args: Record<string, unknown> = {}) =>
		rpc.client.call<T>('nuci.docker', method, args);
	const name = 'nuci_registry_' + Date.now().toString(36),
		host = `192.168.1.2:${registry.port}`,
		ref = host + '/' + name + ':verified';
	const original = configFile(),
		dir = mkdtempSync(join(tmpdir(), 'nuci-registry-'));
	let upload = '';
	async function service() {
		await call('service', { action: 'restart' });
		await expect
			.poll(
				async () => {
					await call('refresh');
					await expect
						.poll(async () => (await call<Status>('status')).refresh.running, {
							timeout: slow(15000),
						})
						.toBe(false);
					const s = await call<Status>('status');
					return s.connected && s.daemon_running && !s.service.running;
				},
				{ timeout: slow(45000) },
			)
			.toBe(true);
	}
	async function action(operation: string, params: Record<string, unknown>) {
		const j = await call<{ id: string }>('request', {
			operation,
			payload: JSON.stringify(params),
		});
		let out: Job | undefined;
		await expect
			.poll(
				async () => {
					out = await call<Job>('job', { id: j.id });
					return !out.running && out.ok !== undefined;
				},
				{ timeout: slow(60000) },
			)
			.toBe(true);
		await call('job_remove', { id: j.id });
		expect(out!.ok, JSON.stringify(out)).toBe(true);
		return out!.data;
	}
	try {
		const conf = JSON.parse(original) as Record<string, unknown>;
		conf['insecure-registries'] = [host];
		configFile(JSON.stringify(conf));
		await service();
		await rpc.uci.add(
			'dockerd',
			'auth',
			{
				username: 'nuci',
				password: 'nuci-registry-fixture',
				serveraddress: host,
			},
			name,
		);
		await rpc.uci.apply(false);
		await new Promise((r) => setTimeout(r, 1500));
		await service();
		const auth = await action('system.auth', { auth: name });
		expect(auth).toHaveProperty('status');
		expect(JSON.stringify(auth)).not.toContain('nuci-registry-fixture');
		writeFileSync(join(dir, 'proof'), 'nuci-registry-roundtrip\n');
		const archive = execFileSync('tar', ['-C', dir, '-cf', '-', 'proof']);
		const begun = await call<{ id: string }>('upload_begin', { size: archive.length });
		upload = begun.id;
		for (let offset = 0; offset < archive.length; offset += 32768)
			await call('upload_chunk', {
				id: upload,
				offset,
				data: archive.subarray(offset, offset + 32768).toString('base64'),
			});
		await action('image.import', { repo: host + '/' + name, tag: 'verified', upload });
		upload = '';
		const before = (await action('image.inspect', { id: ref })) as { Id: string };
		await action('image.push', { id: ref, auth: name });
		expect(registry.counts().blobs).toBeGreaterThan(0);
		expect(registry.counts().manifests).toBeGreaterThan(0);
		await action('image.remove', { id: ref, force: true });
		await action('image.pull', { image: ref, auth: name });
		const pulled = (await action('image.inspect', { id: ref })) as { Id: string };
		expect(pulled.Id).toBe(before.Id);
		expect(registry.counts().authenticated).toBeGreaterThan(3);
		expect(registry.counts().denied).toBeGreaterThan(0);
		await call('refresh');
		await new Promise((r) => setTimeout(r, 500));
		expect(JSON.stringify(await call('status'))).not.toContain('nuci-registry-fixture');
	} finally {
		if (upload) await call('transfer_remove', { id: upload }).catch(() => {});
		await action('image.remove', { id: ref, force: true }).catch(() => {});
		await rpc.uci.delete('dockerd', name).catch(() => {});
		await rpc.uci.apply(false).catch(() => {});
		await new Promise((r) => setTimeout(r, 1500));
		configFile(original);
		await service();
		await registry.close();
		rmSync(dir, { recursive: true, force: true });
		await rpc.session.logout();
	}
});
