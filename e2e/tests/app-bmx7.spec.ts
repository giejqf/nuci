// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-bmx7/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('bmx7: staged mesh configuration, authenticated peer, IPv6 routing and live announcement withdrawal', async ({
	page,
}) => {
	test.setTimeout(slow(360000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('bmx7'),
		status = () => rpc.client.call<Status>('nuci.bmx7', 'status'),
		initial = await status();
	const base = `/tmp/nuci-e2e-bmx7-${Date.now()}`,
		peerJob = `e2e-bmx7-${Date.now()}`,
		ns = 'nucimxpeer',
		dev = 'nmxe2e0',
		peer = 'nmxe2e1',
		comment = 'nuci-e2e-bmx7';
	let namespace = false,
		link = false,
		rule = false,
		localAddress = false;
	const exec = async (command: string, params: string[]) => {
		const r = await rpc.file.exec(command, params);
		expect(r.code, `${command} ${params.join(' ')}: ${r.stderr}`).toBe(0);
		return r.stdout ?? '';
	};
	const ip = (...a: string[]) => exec('/sbin/ip', a);
	// ip-full reports a table without routes as an error, BusyBox prints nothing.
	const table = async () =>
		(await rpc.file.exec('/sbin/ip', ['-6', 'route', 'show', 'table', '171'])).stdout ?? '';
	async function run(action: string) {
		await rpc.client.call('nuci.bmx7', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
	}
	async function apply() {
		const began = Date.now();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect(Date.now() - began).toBeGreaterThanOrEqual(10000);
	}
	try {
		// The package starts the daemon when it is installed.
		if (initial.running) await run('stop');
		expect((await status()).running).toBe(false);
		expect(before.nuci_key).toBeUndefined();
		expect((await rpc.file.exec('/sbin/ip', ['link', 'show', dev])).code).not.toBe(0);
		expect(await ip('netns', 'list')).not.toMatch(new RegExp(`^${ns}\\b`, 'm'));
		expect(await table()).toBe('');
		expect(await ip('-6', 'rule', 'show')).not.toMatch(/^171:\s/m);
		expect(
			await exec('/usr/sbin/nft', ['-a', 'list', 'chain', 'inet', 'fw4', 'input']),
		).not.toContain(comment);
		await exec('/bin/mkdir', ['-m', '700', base]);
		await exec('/bin/mkdir', ['-m', '700', `${base}/main`, `${base}/peer`]);
		await exec('/bin/mkdir', [
			'-m',
			'700',
			`${base}/main/trusted`,
			`${base}/peer/run`,
			`${base}/peer/trusted`,
		]);
		for (const [id, s] of Object.entries(before))
			if (s['.type'] === 'nodeRsaKey') await rpc.uci.delete('bmx7', id);
		await rpc.uci.add(
			'bmx7',
			'nodeRsaKey',
			{ nodeRsaKey: '6', keyPath: `${base}/main/rsa.der` },
			'nuci_key',
		);
		await rpc.uci.set('bmx7', 'general', {
			descSqnPath: `${base}/main/descSqn`,
			trustedNodesDir: `${base}/main/trusted`,
		});
		await rpc.uci.apply(false);
		const fixtureBefore = await rpc.uci.getAll('bmx7');
		await ip('netns', 'add', ns);
		namespace = true;
		await ip('link', 'add', dev, 'type', 'veth', 'peer', 'name', peer);
		link = true;
		await ip('link', 'set', peer, 'netns', ns);
		await ip('link', 'set', dev, 'up');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', 'lo', 'up');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', peer, 'up');
		await ip('netns', 'exec', ns, 'ip', '-6', 'addr', 'add', 'fd42:7::1/128', 'dev', 'lo');
		await ip('-6', 'addr', 'add', 'fd42:8::1/128', 'dev', 'lo');
		localAddress = true;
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
		rule = true;
		await rpc.file.write(
			`${base}/peer/bmx7`,
			`config bmx7 general\n option runtimeDir '${base}/peer/run'\n option hostname 'NuCI-peer'\n option descSqnPath '${base}/peer/descSqn'\n option trustedNodesDir '${base}/peer/trusted'\n option jsonUpdateInterval '1000'\nconfig plugin json\n option plugin 'bmx7_json.so'\nconfig nodeRsaKey key\n option nodeRsaKey '6'\n option keyPath '${base}/peer/rsa.der'\nconfig dev link\n option dev '${peer}'\n option channel '0'\nconfig unicastHna advert\n option unicastHna 'fd42:7::/64'\n`,
		);
		await exec('/usr/libexec/nuci/run-job', [
			peerJob,
			'/sbin/ip',
			'netns',
			'exec',
			ns,
			'/usr/sbin/bmx7',
			'-f',
			`${base}/peer/bmx7`,
			'-d0',
		]);
		await login(page, 'network/bmx7');
		const settings = page.getByRole('tab', { name: 'Settings', exact: true });
		await settings.click();
		await expect(page.getByTestId('mx-config')).toBeVisible();
		const field = (key: string) => page.getByTestId(`mx-field-${key}`);
		await page.getByTestId('mx-dev-add').click();
		await page.getByTestId('mx-dev-name').fill('nuci_cancel');
		await field('dev').fill(dev);
		await page.getByTestId('mx-dev-editor').getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		for (const [id, s] of Object.entries(fixtureBefore))
			if (s['.type'] === 'dev')
				await page
					.getByTestId('mx-dev')
					.locator(`[data-section="${id}"]`)
					.getByRole('button', { name: /^Delete/ })
					.click();
		await field('hostname').fill('bad name');
		await field('hostname').blur();
		await expect(page.getByText('Up to 32 letters, digits')).toBeVisible();
		await field('hostname').fill('NuCI-main');
		await page.getByTestId('mx-monitoring').check();
		await field('jsonUpdateInterval').fill('1000');
		await page.getByTestId('mx-dev-add').click();
		await page.getByTestId('mx-dev-name').fill('nuci_mesh');
		await field('dev').fill('bad device');
		await page.getByTestId('mx-dev-done').click();
		await expect(page.getByTestId('mx-dev-editor')).toBeVisible();
		await field('dev').fill(dev);
		await field('channel').fill('0');
		await field('rateMax').fill('100M');
		await page.getByTestId('mx-dev-done').click();
		await expect(page.getByTestId('mx-dev-editor')).toBeVisible();
		await field('rateMax').fill('100000000');
		await page.getByTestId('mx-dev-done').click();
		await expect(page.getByTestId('mx-dev-editor')).toBeHidden();
		await page.getByTestId('mx-ipVersion-add').click();
		await field('tableHnas').fill('255');
		await field('tableHnas').blur();
		await expect(page.getByText('Enter a whole number in the allowed range')).toBeVisible();
		await field('tableHnas').fill('171');
		await field('tablePrefHnas').fill('171');
		expect(await rpc.uci.getAll('bmx7')).toEqual(fixtureBefore);
		await apply();
		await run('start');
		await expect
			.poll(async () => (await status()).links.some((l) => l.name === 'NuCI-peer'), {
				timeout: slow(90000),
			})
			.toBe(true);
		await expect
			.poll(async () => (await status()).originators.some((l) => l.name === 'NuCI-peer'), {
				timeout: slow(45000),
			})
			.toBe(true);
		await expect
			.poll(async () => (await table()).includes('fd42:7::/64'), { timeout: slow(45000) })
			.toBe(true);
		expect(
			(await rpc.file.exec('/bin/ping', ['-6', '-c', '1', '-W', '1', 'fd42:7::1'])).code,
		).toBe(0);
		await page.getByRole('tab', { name: 'This node' }).click();
		await expect(
			page.getByTestId('mx-runtime-links').filter({ hasText: 'NuCI-peer' }),
		).toContainText(dev);
		await page.getByRole('tab', { name: 'Mesh', exact: true }).click();
		await expect(
			page.getByTestId('mx-runtime-routes').filter({ hasText: 'NuCI-peer' }),
		).toContainText(dev);
		const id = (await status()).info.shortId;
		await settings.click();
		await field('hostname').fill('NuCI-updated');
		await apply();
		await expect
			.poll(async () => (await status()).info.name, { timeout: slow(45000) })
			.toBe('NuCI-updated');
		expect((await status()).info.shortId).toBe(id);
		await page.getByTestId('mx-unicastHna-add').click();
		await page.getByTestId('mx-unicastHna-name').fill('nuci_advert');
		await field('unicastHna').fill('fd42:8::/64');
		await page.getByTestId('mx-unicastHna-done').click();
		await apply();
		await expect
			.poll(
				async () =>
					(
						await ip('netns', 'exec', ns, 'ip', '-6', 'route', 'show', 'table', '70')
					).includes('fd42:8::/64'),
				{ timeout: slow(60000) },
			)
			.toBe(true);
		expect(
			(
				await rpc.file.exec('/sbin/ip', [
					'netns',
					'exec',
					ns,
					'ping',
					'-6',
					'-c',
					'1',
					'-W',
					'1',
					'fd42:8::1',
				])
			).code,
		).toBe(0);
		await page
			.getByTestId('mx-unicastHna')
			.locator('[data-section="nuci_advert"]')
			.getByRole('button', { name: /^Delete/ })
			.click();
		await apply();
		await expect
			.poll(
				async () =>
					(
						await ip('netns', 'exec', ns, 'ip', '-6', 'route', 'show', 'table', '70')
					).includes('fd42:8::/64'),
				{ timeout: slow(60000) },
			)
			.toBe(false);
		await page.getByTestId('mx-log').click();
		await expect(page.getByTestId('mx-log-text')).toBeVisible();
		await page.getByTestId('mx-log-modal').getByRole('button', { name: 'Close' }).click();
		await run('enable');
		expect((await status()).boot).toBe(true);
		await run('disable');
		expect((await status()).boot).toBe(false);
		await run('stop');
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await run('stop');
		if (namespace) {
			for (const pid of (await ip('netns', 'pids', ns)).trim().split(/\s+/).filter(Boolean))
				await ip('netns', 'exec', ns, 'kill', pid);
			await ip('netns', 'del', ns);
		}
		if (link) await rpc.file.exec('/sbin/ip', ['link', 'del', dev]);
		if (localAddress)
			await rpc.file.exec('/sbin/ip', ['-6', 'addr', 'del', 'fd42:8::1/128', 'dev', 'lo']);
		if (rule) {
			const rules = await exec('/usr/sbin/nft', [
				'-a',
				'list',
				'chain',
				'inet',
				'fw4',
				'input',
			]);
			for (const line of rules.split('\n').filter((l) => l.includes(comment))) {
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
		await restoreConfig(rpc, 'bmx7', before);
		await rpc.uci.apply(false).catch((e: unknown) => {
			if (!isRpcError(e) || e.code !== 5) throw e;
		});
		await run(initial.boot ? 'enable' : 'disable');
		if (initial.running) await run('start');
		await rpc.file.exec('/bin/rm', ['-rf', base, `/tmp/nuci-jobs/${peerJob}`]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'bmx7',
	route: 'network/bmx7',
	username: 'e2emxview',
	ready: 'mx-running',
	readonlyControls: ['mx-start', 'mx-stop', 'mx-restart', 'mx-reload'],
	control: { object: 'nuci.bmx7', method: 'service', args: { action: 'stop' } },
	config: { name: 'bmx7', section: 'general', option: 'hostname', value: 'changed' },
});
