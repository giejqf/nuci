// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-babeld/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('babeld: staged routing, real neighbor and kernel route, ordered filter withdrawal', async ({
	page,
}) => {
	test.setTimeout(slow(300_000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('babeld'),
		status = () => rpc.client.call<Status>('nuci.babeld', 'status'),
		initial = await status();
	const base = `/tmp/nuci-e2e-babeld-${Date.now()}`,
		ns = 'nucibbpeer',
		dev = 'nucibb0';
	let link = false,
		namespace = false,
		handle = '';
	const exec = async (command: string, params: string[]) => {
		const r = await rpc.file.exec(command, params);
		expect(r.code, `${command} ${params.join(' ')}: ${r.stderr}`).toBe(0);
		return r.stdout ?? '';
	};
	const ip = (...args: string[]) => exec('/sbin/ip', args);
	// ip-full reports a table without routes as an error, BusyBox prints nothing.
	const routes = async () =>
		(await rpc.file.exec('/sbin/ip', ['route', 'show', 'table', '241'])).stdout ?? '';
	async function run(action: string) {
		await rpc.client.call('nuci.babeld', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}
	try {
		expect((await rpc.file.exec('/sbin/ip', ['link', 'show', dev])).code).not.toBe(0);
		expect(await ip('netns', 'list')).not.toMatch(new RegExp(`^${ns}\\b`, 'm'));
		expect((await routes()).trim()).toBe('');
		const chain = await exec('/usr/sbin/nft', ['-a', 'list', 'chain', 'inet', 'fw4', 'input']);
		expect(chain).not.toContain('nuci-e2e-babeld');
		await ip('netns', 'add', ns);
		namespace = true;
		await ip('link', 'add', dev, 'type', 'veth', 'peer', 'name', 'nucibb1');
		link = true;
		await ip('link', 'set', 'nucibb1', 'netns', ns);
		await ip('link', 'set', dev, 'up');
		await ip('addr', 'add', '198.18.112.1/30', 'dev', dev);
		await ip('-6', 'addr', 'add', 'fe80::11/64', 'dev', dev, 'nodad');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', 'lo', 'up');
		await ip('netns', 'exec', ns, 'ip', 'link', 'set', 'nucibb1', 'up');
		await ip('netns', 'exec', ns, 'ip', 'addr', 'add', '198.18.112.2/30', 'dev', 'nucibb1');
		await ip(
			'netns',
			'exec',
			ns,
			'ip',
			'-6',
			'addr',
			'add',
			'fe80::22/64',
			'dev',
			'nucibb1',
			'nodad',
		);
		await ip('netns', 'exec', ns, 'ip', 'addr', 'add', '198.18.113.1/32', 'dev', 'lo');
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
			'nuci-e2e-babeld',
		]);
		const rule = (await exec('/usr/sbin/nft', ['-a', 'list', 'chain', 'inet', 'fw4', 'input']))
			.split('\n')
			.find((s) => s.includes('nuci-e2e-babeld'));
		handle = rule?.match(/# handle (\d+)/)?.[1] ?? '';
		expect(handle).not.toBe('');
		await rpc.file.write(
			`${base}.conf`,
			'ubus-bindings false\nrouter-id 02:00:00:00:00:00:00:22\ninterface nucibb1 type wired hello-interval 0.5 update-interval 1\nredistribute ip 198.18.113.1/32 local allow\nredistribute deny\n',
		);
		await ip(
			'netns',
			'exec',
			ns,
			'/usr/sbin/babeld',
			'-D',
			'-I',
			`${base}.pid`,
			'-S',
			`${base}.state`,
			'-L',
			`${base}.log`,
			'-c',
			`${base}.conf`,
		);
		await login(page, 'network/babeld');
		await expect(page.getByTestId('babeld-running')).toBeVisible();
		const tab = (name: string) => page.getByRole('tab', { name, exact: true }).click();
		const field = (option: string) => page.getByTestId(`babeld-field-${option}`);
		await tab('General settings');
		const table = await field('export_table').inputValue();
		await field('export_table').fill('16113');
		await expect(page.getByText('The value is out of range.')).toBeVisible();
		await field('export_table').fill('241');
		await field('ubus_bindings').selectOption('true');
		await expect(page.getByTestId('apply-apply')).toBeEnabled();
		// An interface that is cancelled leaves nothing behind.
		await tab('Interfaces');
		const links = page.getByTestId('babeld-interfaces');
		const rows = await links.locator('tr[data-section]').count();
		await page.getByTestId('babeld-interfaces-add').click();
		await field('ifname').selectOption(dev);
		await page
			.getByTestId('babeld-interfaces-editor')
			.getByRole('button', { name: 'Cancel', exact: true })
			.click();
		await expect(links.locator('tr[data-section]')).toHaveCount(rows);
		await page.getByTestId('babeld-interfaces-add').click();
		await field('ifname').selectOption(dev);
		await field('type').selectOption('wired');
		await field('hello_interval').fill('0.5');
		await field('update_interval').fill('1');
		// The lower limit alone is fine, an upper one below it is refused.
		await field('rtt_min').fill('20');
		await field('rtt_max').fill('10');
		await page.getByTestId('babeld-interfaces-done').click();
		await expect(
			page.getByText('This must be more than the lower round trip limit.'),
		).toBeVisible();
		await field('rtt_min').fill('');
		await field('rtt_max').fill('');
		await page.getByTestId('babeld-interfaces-done').click();
		await expect(links.locator('tr[data-section]')).toHaveCount(rows + 1);
		expect(await rpc.uci.getAll('babeld')).toEqual(before);
		await apply();
		const config = Object.values(await rpc.uci.getAll('babeld'));
		const link0 = config.find((c) => c.ifname === dev);
		expect(link0).toMatchObject({ '.type': 'interface', type: 'wired' });
		// The init script passes "ignore false" on, which babeld does not know.
		expect(link0?.ignore).toBeUndefined();
		expect(config.find((c) => c['.type'] === 'general')?.export_table).toBe('241');
		expect(table).not.toBe('241');
		await tab('Status');
		await run('restart');
		await expect
			.poll(
				async () =>
					(await status()).neighbours.some((n) => n.device === dev && n.txcost === 96),
				{ timeout: slow(60000) },
			)
			.toBe(true);
		await expect
			.poll(async () => (await routes()).includes('198.18.113.1'), { timeout: slow(45000) })
			.toBe(true);
		await expect(page.getByTestId('babeld-neighbour').filter({ hasText: dev })).toContainText(
			'fe80::22',
		);
		await expect(
			page.getByTestId('babeld-route').filter({ hasText: '198.18.113.1/32' }),
		).toContainText('198.18.112.2');
		await tab('Log');
		await expect(page.getByTestId('babeld-log')).toContainText('babeld');
		// The first matching input rule wins. Move the deny rule above allow.
		await tab('Route filters');
		const filters = page.getByTestId('babeld-filters');
		const rule0 = (action: string) =>
			filters.locator('tr', { hasText: '198.18.113.1/32' }).filter({ hasText: action });
		for (const action of ['metric 64', 'deny']) {
			await page.getByTestId('babeld-filters-add').click();
			await field('type').selectOption('in');
			await field('ip').fill('198.18.113.1/32');
			await field('action').fill(action);
			await page.getByTestId('babeld-filters-done').click();
			await expect(rule0(action)).toBeVisible();
		}
		await rule0('deny')
			.getByRole('button', { name: /^Move .* up$/ })
			.click();
		await apply();
		await run('restart');
		await expect
			.poll(async () => (await status()).neighbours.some((n) => n.device === dev), {
				timeout: slow(30000),
			})
			.toBe(true);
		await expect
			.poll(async () => (await routes()).includes('198.18.113.1'), { timeout: slow(30000) })
			.toBe(false);
		await rule0('metric 64')
			.getByRole('button', { name: /^Move .* up$/ })
			.click();
		await apply();
		await run('restart');
		await expect
			.poll(async () => (await routes()).includes('198.18.113.1'), { timeout: slow(60000) })
			.toBe(true);
		await run('enable');
		expect((await status()).enabled).toBe(true);
		await run('disable');
		expect((await status()).enabled).toBe(false);
		await run('stop');
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await run('stop');
		if (namespace) {
			const pids = (await ip('netns', 'pids', ns)).trim().split(/\s+/).filter(Boolean);
			for (const pid of pids) await ip('netns', 'exec', ns, '/bin/kill', pid);
			await ip('netns', 'del', ns);
		}
		if (link) await rpc.file.exec('/sbin/ip', ['link', 'del', dev]);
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
		await restoreConfig(rpc, 'babeld', before);
		await rpc.uci.apply(false).catch((e: unknown) => {
			if (!isRpcError(e) || e.code !== 5) throw e;
		});
		await run(initial.enabled ? 'enable' : 'disable');
		if (initial.running) await run('start');
		await rpc.file.exec('/bin/rm', [
			'-f',
			...['conf', 'pid', 'state', 'log'].map((s) => `${base}.${s}`),
		]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'babeld',
	route: 'network/babeld',
	username: 'e2ebbview',
	ready: 'babeld-running',
	readonlyControls: ['babeld-start', 'babeld-stop', 'babeld-restart', 'babeld-disable'],
	control: { object: 'nuci.babeld', method: 'service', args: { action: 'stop' } },
	config: { name: 'babeld', section: '@general[0]', option: 'debug', value: '1' },
});
