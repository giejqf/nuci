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
	const idle = () =>
		expect.poll(async () => (await status()).job.running, { timeout: slow(60000) }).toBe(false);
	async function run(action: string) {
		// The page shows the new state while the job is still finishing.
		await idle();
		await rpc.client.call('nuci.bcp38', 'service', { action });
		await idle();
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
		await expect(page.getByTestId('bc-running')).toContainText('Stopped');
		await expect(page.getByTestId('bc-start')).toBeDisabled();
		// Values that nftables or the backend would refuse are never staged.
		await page.getByTestId('bc-priority').fill('2147483648');
		await page.getByTestId('bc-priority').blur();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('bc-priority').fill('3');
		await page.getByTestId('bc-priority').blur();
		const list = page.getByTestId('bc-match');
		for (const [bad, reason] of [
			['2001:db8::/64', 'Enter an IPv4 address or network'],
			['198.51.100.2/24', 'This is an address inside the network'],
		] as const) {
			await list.getByRole('textbox').last().fill(bad);
			await expect(page.getByTestId('bc-config')).toContainText(reason);
			await expect(
				list.getByRole('button', { name: 'Add entry', exact: true }),
			).toBeDisabled();
		}
		await page.getByTestId('bc-enabled').check();
		await page.getByTestId('bc-device').selectOption(dev);
		await page.getByTestId('bc-detect').uncheck();
		// nftables keeps the first of two overlapping entries: the page removes the other.
		await expect(page.getByTestId('bc-overlap')).toHaveCount(0);
		await list.getByRole('textbox').last().fill('198.51.100.2');
		await list.getByRole('button', { name: 'Add entry', exact: true }).click();
		await expect(page.getByTestId('bc-overlap')).toBeVisible();
		await page.getByTestId('bc-merge').click();
		await expect(page.getByTestId('bc-overlap')).toHaveCount(0);
		expect(await rpc.uci.getAll('bcp38')).toEqual(before);
		await apply(true);
		await expect.poll(async () => (await status()).active).toBe(true);
		expect((await status()).devices).toContain(dev);
		const config = Object.values(await rpc.uci.getAll('bcp38')).find(
			(s) => s['.type'] === 'bcp38',
		)!;
		expect(config.match).not.toContain('198.51.100.2');
		expect(config.priority).toBe('3');
		expect((await status()).priority).toBe(3);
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
			test.info().outputPath('bcp38-live.json'),
			JSON.stringify(await status(), null, 2) + '\n',
		);
		await expect(
			page.getByTestId('bc-runtime-match').filter({ hasText: '198.51.100.0/24' }),
		).toContainText('Blocked');
		const exceptions = page.getByTestId('bc-nomatch');
		await exceptions.getByRole('textbox').last().fill('198.51.100.2');
		await exceptions.getByRole('button', { name: 'Add entry', exact: true }).click();
		await apply();
		await expect.poll(async () => (await status()).nomatch).toContain('198.51.100.2/32');
		expect((await rootPing('198.51.100.2')).code).toBe(0);
		expect((await rootPing('198.51.100.3')).code).not.toBe(0);
		await inputRule();
		expect((await peerPing()).code).toBe(0);
		await exceptions.getByRole('button', { name: 'Remove 198.51.100.2', exact: true }).click();
		await page.getByTestId('bc-detect').check();
		await apply();
		await expect.poll(async () => (await status()).nomatch).toContain('198.51.100.0/24');
		expect((await rootPing('198.51.100.3')).code).toBe(0);
		await expect(
			page.getByTestId('bc-runtime-nomatch').filter({ hasText: '198.51.100.0/24' }),
		).toContainText('Allowed');
		await page.getByTestId('bc-stop').click();
		await expect(page.getByTestId('bc-running')).toContainText('Stopped', {
			timeout: slow(15000),
		});
		expect((await status()).active).toBe(false);
		await page.getByTestId('bc-start').click();
		await expect(page.getByTestId('bc-running')).toContainText('Running', {
			timeout: slow(15000),
		});
		expect((await status()).active).toBe(true);
		await run('disable');
		expect((await status()).boot).toBe(false);
		// Without its init script, bcp38 does not notice applied changes.
		await page.getByTestId('bc-enable').click({ timeout: slow(15000) });
		await expect(page.getByTestId('bc-no-trigger')).toHaveCount(0, { timeout: slow(15000) });
		expect((await status()).boot).toBe(true);
		await page.getByTestId('bc-enabled').uncheck();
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
	readonlyControls: ['bc-enabled', 'bc-device', 'bc-start', 'bc-stop'],
	control: { object: 'nuci.bcp38', method: 'service', args: { action: 'stop' } },
	config: { name: 'bcp38', section: '@bcp38[0]', option: 'enabled', value: '1' },
});
