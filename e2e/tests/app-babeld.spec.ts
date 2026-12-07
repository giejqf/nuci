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
		expect(before.nuci_link).toBeUndefined();
		expect(before.nuci_allow).toBeUndefined();
		expect(before.nuci_deny).toBeUndefined();
		expect((await rpc.file.exec('/sbin/ip', ['link', 'show', dev])).code).not.toBe(0);
		expect(await ip('netns', 'list')).not.toMatch(new RegExp(`^${ns}\\b`, 'm'));
		const oldTable = await rpc.file.exec('/sbin/ip', ['route', 'show', 'table', '241']);
		expect((oldTable.stdout ?? '').trim()).toBe('');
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
		await expect(page.getByTestId('bb-config')).toBeVisible();
		await page.getByTestId('bb-edit-general').click();
		await page.getByTestId('bb-field-export_table').fill('241');
		await page.getByTestId('bb-cancel').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('bb-edit-general').click();
		await page.getByTestId('bb-field-export_table').fill('16113');
		await page.getByTestId('bb-done').click();
		await expect(page.getByTestId('bb-editor')).toBeVisible();
		await page.getByTestId('bb-field-export_table').fill('241');
		await page.getByTestId('bb-field-ubus_bindings').selectOption('true');
		await page.getByTestId('bb-done').click();
		await page.getByTestId('bb-add-interface').click();
		await page.getByTestId('bb-name').fill('nuci_cancel');
		await page.getByTestId('bb-cancel').click();
		await page.getByTestId('bb-add-interface').click();
		await page.getByTestId('bb-name').fill('nuci_link');
		await page.getByTestId('bb-field-ifname').fill(dev);
		await page.getByTestId('bb-field-type').selectOption('wired');
		await page.getByTestId('bb-field-hello_interval').fill('0.5');
		await page.getByTestId('bb-field-update_interval').fill('1');
		await page.getByTestId('bb-done').click();
		expect(await rpc.uci.getAll('babeld')).toEqual(before);
		await apply();
		const config = await rpc.uci.getAll('babeld');
		expect(config.nuci_link?.ignore).toBeUndefined();
		await run('restart');
		await expect
			.poll(
				async () =>
					(await status()).neighbours.some((n) => n.device === dev && n.txcost === 96),
				{ timeout: slow(60000) },
			)
			.toBe(true);
		await expect
			.poll(
				async () => (await ip('route', 'show', 'table', '241')).includes('198.18.113.1'),
				{ timeout: slow(45000) },
			)
			.toBe(true);
		await expect(page.getByTestId('bb-neighbour').filter({ hasText: dev })).toContainText(
			'fe80::22',
		);
		await expect(
			page.getByTestId('bb-route').filter({ hasText: '198.18.113.1/32' }),
		).toContainText('198.18.112.2');
		await page.getByTestId('bb-log').click();
		await expect(page.getByTestId('bb-log-text')).toBeVisible();
		// The first matching input rule wins. Move the deny rule above allow.
		for (const [name, action] of [
			['nuci_allow', 'allow'],
			['nuci_deny', 'deny'],
		] as const) {
			await page.getByTestId('bb-add-filter').click();
			await page.getByTestId('bb-name').fill(name);
			await page.getByTestId('bb-field-type').selectOption('in');
			await page.getByTestId('bb-field-ip').fill('198.18.113.1/32');
			await page.getByTestId('bb-field-action').fill(action);
			await page.getByTestId('bb-done').click();
		}
		await page.getByTestId('bb-move-nuci_deny--1').click();
		await apply();
		await run('restart');
		await expect
			.poll(async () => (await status()).neighbours.some((n) => n.device === dev), {
				timeout: slow(30000),
			})
			.toBe(true);
		await expect
			.poll(
				async () => (await ip('route', 'show', 'table', '241')).includes('198.18.113.1'),
				{ timeout: slow(30000) },
			)
			.toBe(false);
		await page.getByTestId('bb-move-nuci_allow--1').click();
		await apply();
		await run('restart');
		await expect
			.poll(
				async () => (await ip('route', 'show', 'table', '241')).includes('198.18.113.1'),
				{ timeout: slow(60000) },
			)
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
	ready: 'bb-config',
	readonlyDialog: { open: 'bb-edit-general', field: 'bb-field-debug' },
	control: { object: 'nuci.babeld', method: 'service', args: { action: 'stop' } },
	config: { name: 'babeld', section: '@general[0]', option: 'debug', value: '1' },
});
