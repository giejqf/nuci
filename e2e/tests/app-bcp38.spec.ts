// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-bcp38/src/api';
import type { AppManifest } from '../../packages/app-sdk/src';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('bcp38: app-declared apply checks and real IPv4 blocking, exceptions and upstream detection', async ({
	page,
}) => {
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('bcp38'),
		status = () => rpc.client.call<Status>('nuci.bcp38', 'status'),
		initial = await status();
	const dev = 'nucibc0',
		peer = 'nucibc1',
		ns = 'nucibcpeer',
		comment = 'nuci-e2e-bcp38';
	let namespace = false,
		link = false,
		ownedRule = false;
	const exec = async (command: string, params: string[]) => {
		const r = await rpc.file.exec(command, params);
		expect(r.code, `${command} ${params.join(' ')}: ${r.stderr}`).toBe(0);
		return r.stdout ?? '';
	};
	const ip = (...a: string[]) => exec('/sbin/ip', a);
	async function run(action: string) {
		await rpc.client.call('nuci.bcp38', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
	}
	async function apply(measure = false) {
		const began = Date.now();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		if (measure) expect(Date.now() - began).toBeGreaterThanOrEqual(10000);
	}
	async function inputRule() {
		const rules = await exec('/usr/sbin/nft', ['-a', 'list', 'chain', 'inet', 'fw4', 'input']);
		if (!rules.includes(comment)) {
			await exec('/usr/sbin/nft', [
				'insert',
				'rule',
				'inet',
				'fw4',
				'input',
				'iifname',
				dev,
				'accept',
				'comment',
				comment,
			]);
			ownedRule = true;
		}
	}
	const rootPing = (target: string, source = '198.18.120.1') =>
		rpc.file.exec('/bin/ping', ['-c', '1', '-W', '1', '-I', source, target]);
	const peerPing = (source = '198.51.100.2') =>
		rpc.file.exec('/sbin/ip', [
			'netns',
			'exec',
			ns,
			'ping',
			'-c',
			'1',
			'-W',
			'1',
			'-I',
			source,
			'198.18.120.1',
		]);
	try {
		expect(initial.active).toBe(false);
		expect((await rpc.file.exec('/sbin/ip', ['link', 'show', dev])).code).not.toBe(0);
		expect(await ip('netns', 'list')).not.toMatch(new RegExp(`^${ns}\\b`, 'm'));
		expect(
			await exec('/usr/sbin/nft', ['-a', 'list', 'chain', 'inet', 'fw4', 'input']),
		).not.toContain(comment);
		await ip('netns', 'add', ns);
		namespace = true;
		await ip('link', 'add', dev, 'type', 'veth', 'peer', 'name', peer);
		link = true;
		await ip('link', 'set', peer, 'netns', ns);
		await ip('link', 'set', dev, 'up');
		for (const address of ['198.18.120.1/30', '198.51.100.1/24'])
			await ip('addr', 'add', address, 'dev', dev);
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', 'lo', 'up');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', peer, 'up');
		for (const address of ['198.18.120.2/30', '198.51.100.2/24', '198.51.100.3/24'])
			await ip('netns', 'exec', ns, 'ip', 'addr', 'add', address, 'dev', peer);
		await inputRule();
		// Use different source addresses for baseline and filtered probes so they
		// cannot share an established conntrack tuple (the backend filters NEW).
		expect((await rootPing('198.51.100.2', '198.51.100.1')).code).toBe(0);
		expect((await peerPing('198.18.120.2')).code).toBe(0);
		const manifests = await rpc.nuci.apps.list();
		expect(
			(manifests as AppManifest[]).find((m) => m.id === 'bcp38')?.connectivityConfigs,
		).toEqual(['bcp38']);
		await login(page, 'network/bcp38');
		await expect(page.getByTestId('bc-config')).toBeVisible();
		await page.getByTestId('bc-edit').click();
		await page.getByTestId('bc-enabled').check();
		await page.getByTestId('bc-cancel').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('bc-edit').click();
		await page.getByTestId('bc-enabled').check();
		await page.getByTestId('bc-device').fill('bad device');
		await page.getByTestId('bc-done').click();
		await expect(page.getByTestId('bc-editor')).toBeVisible();
		await page.getByTestId('bc-device').fill(dev);
		await page.getByTestId('bc-detect').uncheck();
		await page.getByTestId('bc-priority').fill('2147483648');
		await page.getByTestId('bc-done').click();
		await expect(page.getByTestId('bc-editor')).toBeVisible();
		await page.getByTestId('bc-priority').fill('2');
		const list = page.getByTestId('bc-match');
		await list.getByRole('textbox').last().fill('2001:db8::/64');
		await list.getByRole('button', { name: 'Add entry', exact: true }).click();
		await page.getByTestId('bc-done').click();
		await expect(page.getByTestId('bc-editor')).toBeVisible();
		await list.getByRole('button', { name: 'Remove 2001:db8::/64', exact: true }).click();
		await list.getByRole('textbox').last().fill('198.51.100.2/32');
		await list.getByRole('button', { name: 'Add entry', exact: true }).click();
		await page.getByTestId('bc-done').click();
		expect(await rpc.uci.getAll('bcp38')).toEqual(before);
		await apply(true);
		await expect.poll(async () => (await status()).active).toBe(true);
		expect((await status()).devices).toContain(dev);
		const config = Object.values(await rpc.uci.getAll('bcp38')).find(
			(s) => s['.type'] === 'bcp38',
		)!;
		expect(config.match).not.toContain('198.51.100.2/32');
		await inputRule();
		const packetBefore = await status();
		const packet = await rootPing('198.51.100.2');
		if (packet.code === 0)
			await test.info().attach('bcp38-packet-debug', {
				body: JSON.stringify({
					before: packetBefore,
					config,
					packet,
					after: await status(),
					rules: await exec('/usr/sbin/nft', ['-j', 'list', 'table', 'ip', 'bcp38']),
				}),
				contentType: 'application/json',
			});
		expect(packet.code).not.toBe(0);
		expect((await peerPing()).code).not.toBe(0);
		await expect
			.poll(async () => (await status()).counters.outgoing.packets)
			.toBeGreaterThan(0);
		await expect
			.poll(async () => (await status()).counters.incoming.packets)
			.toBeGreaterThan(0);
		writeFileSync(
			'/tmp/nuci-bcp38-browser-live.json',
			JSON.stringify(await status(), null, 2) + '\n',
		);
		await expect(page.getByTestId('bc-runtime-match')).toContainText('198.51.100.0/24');
		await page.getByTestId('bc-edit').click();
		const exceptions = page.getByTestId('bc-nomatch');
		await exceptions.getByRole('textbox').last().fill('198.51.100.2');
		await exceptions.getByRole('button', { name: 'Add entry', exact: true }).click();
		await page.getByTestId('bc-done').click();
		await apply();
		await expect.poll(async () => (await status()).nomatch).toContain('198.51.100.2/32');
		expect((await rootPing('198.51.100.2')).code).toBe(0);
		expect((await rootPing('198.51.100.3')).code).not.toBe(0);
		await inputRule();
		expect((await peerPing()).code).toBe(0);
		await page.getByTestId('bc-edit').click();
		await exceptions
			.getByRole('button', { name: 'Remove 198.51.100.2/32', exact: true })
			.click();
		await page.getByTestId('bc-detect').check();
		await page.getByTestId('bc-done').click();
		await apply();
		await expect.poll(async () => (await status()).nomatch).toContain('198.51.100.0/24');
		expect((await rootPing('198.51.100.3')).code).toBe(0);
		await expect(page.getByTestId('bc-runtime-nomatch')).toContainText('198.51.100.0/24');
		await run('stop');
		await expect.poll(async () => (await status()).active).toBe(false);
		await run('reload');
		await expect.poll(async () => (await status()).active).toBe(true);
		await run('disable');
		expect((await status()).boot).toBe(false);
		await run('enable');
		expect((await status()).boot).toBe(true);
		await page.getByTestId('bc-edit').click();
		await page.getByTestId('bc-enabled').uncheck();
		await page.getByTestId('bc-done').click();
		await apply();
		await expect.poll(async () => (await status()).active).toBe(false);
	} finally {
		await run('stop');
		if (ownedRule) {
			const chain = await exec('/usr/sbin/nft', [
				'-a',
				'list',
				'chain',
				'inet',
				'fw4',
				'input',
			]);
			for (const line of chain.split('\n').filter((l) => l.includes(comment))) {
				const handle = line.match(/# handle (\d+)/)?.[1];
				if (handle)
					await exec('/usr/sbin/nft', [
						'delete',
						'rule',
						'inet',
						'fw4',
						'input',
						'handle',
						handle,
					]);
			}
		}
		if (namespace) await ip('netns', 'del', ns);
		if (link) await rpc.file.exec('/sbin/ip', ['link', 'del', dev]);
		await restoreConfig(rpc, 'bcp38', before);
		await rpc.uci.apply(false).catch((e: unknown) => {
			if (!isRpcError(e) || e.code !== 5) throw e;
		});
		await run(initial.boot ? 'enable' : 'disable');
		if (initial.active) await run('reload');
		await rpc.session.logout();
	}
});
appChecks({
	id: 'bcp38',
	route: 'network/bcp38',
	username: 'e2ebcview',
	ready: 'bc-config',
	readonlyDialog: { open: 'bc-edit', field: 'bc-device' },
	control: { object: 'nuci.bcp38', method: 'service', args: { action: 'stop' } },
	config: { name: 'bcp38', section: '@bcp38[0]', option: 'enabled', value: '1' },
});
