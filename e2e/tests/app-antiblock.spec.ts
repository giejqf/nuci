// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import type { Status, Domains } from '../../apps/nuci-app-antiblock/src/api';
import { appChecks } from '../lib/app-coverage';
import { lookup } from '../lib/dns';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('antiblock: staged rule and managed list turn DNS replies into an isolated host route', async ({
	page,
}) => {
	test.setTimeout(slow(300_000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('antiblock'),
		dhcpBefore = await rpc.uci.getAll('dhcp');
	const initial = await rpc.client.call<Status>('nuci.antiblock', 'status');
	const lanBefore = await rpc.uci.get('network', 'lan', 'ipaddr');
	const name = `nuci-e2e-${Date.now()}.txt`,
		path = `/etc/antiblock/${name}`;
	const domain = 'flow.antiblock.nuci.example',
		excluded = 'excluded.antiblock.nuci.example';
	let created = false;
	const getStatus = () => rpc.client.call<Status>('nuci.antiblock', 'status');
	async function ip(args: string[]) {
		const r = await rpc.file.exec('/sbin/ip', args);
		expect(r.code, r.stderr).toBe(0);
		return r;
	}
	async function run(action: string) {
		await rpc.client.call('nuci.antiblock', 'service', { action });
		await expect
			.poll(async () => (await getStatus()).job.running, { timeout: slow(60_000) })
			.toBe(false);
	}
	try {
		expect(
			(await rpc.file.exec('/sbin/ip', ['link', 'show', 'dev', 'nabtest0'])).code,
		).not.toBe(0);
		await ip(['link', 'add', 'nabtest0', 'type', 'veth', 'peer', 'name', 'nabtest1']);
		created = true;
		await ip(['addr', 'add', '198.18.1.1/30', 'dev', 'nabtest0']);
		await ip(['link', 'set', 'nabtest0', 'up']);
		await ip(['link', 'set', 'nabtest1', 'up']);
		const dns = Object.entries(dhcpBefore).find(([, s]) => s['.type'] === 'dnsmasq')!;
		const toList = (v: unknown): string[] =>
			Array.isArray(v) ? v.map(String) : v ? [String(v)] : [];
		await rpc.uci.set('dhcp', dns[0], {
			address: [
				...toList(dns[1].address),
				`/${domain}/198.18.0.33`,
				`/${excluded}/198.19.0.33`,
			],
			local: '/antiblock.nuci.example/',
		});
		await rpc.uci.apply(false);
		await login(page, 'network/antiblock');
		await page.getByTestId('ab-edit').click();
		await page.getByTestId('ab-log').check();
		await page.getByTestId('ab-main-cancel').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('ab-add').click();
		await page.getByTestId('ab-gateway').fill('nabtest0');
		await page.getByTestId('ab-source').fill(path);
		await page.getByTestId('ab-rule-cancel').click();
		await expect(page.getByTestId('ab-rule')).toHaveCount(0);
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('ab-add').click();
		await page.getByTestId('ab-gateway').fill('bad device');
		await page.getByTestId('ab-source').fill(path);
		await page.getByTestId('ab-rule-done').click();
		await expect(page.getByTestId('ab-rule-modal')).toBeVisible();
		await page.getByTestId('ab-gateway').fill('nabtest0');
		await page.getByTestId('ab-rule-done').click();
		expect(await rpc.uci.getAll('antiblock')).toEqual(before);
		await page.getByTestId('ab-file').filter({ hasText: name }).click();
		await page.getByTestId('ab-file-text').fill(domain);
		await page.getByTestId('ab-file-cancel').click();
		expect((await rpc.client.call<Domains>('nuci.antiblock', 'domains', { name })).exists).toBe(
			false,
		);
		await page.getByTestId('ab-file').filter({ hasText: name }).click();
		await page.getByTestId('ab-file-text').fill(`${domain}\n${excluded}\n`);
		await page.getByTestId('ab-file-save').click();
		await expect(page.getByTestId('ab-file-modal')).not.toBeVisible();
		expect((await rpc.client.call<Domains>('nuci.antiblock', 'domains', { name })).count).toBe(
			2,
		);
		await page.getByTestId('ab-edit').click();
		await page.getByTestId('ab-enabled').check();
		await page.getByTestId('ab-log').check();
		await page.getByTestId('ab-stat').check();
		const list = page.getByTestId('ab-blacklist');
		await list.getByRole('textbox').last().fill('198.19.0.0/16');
		await list.getByRole('button', { name: 'Add entry', exact: true }).click();
		await page.getByTestId('ab-main-done').click();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120_000) });
		await page.getByTestId('ab-restart').click();
		await expect(page.getByTestId('ab-state')).toHaveText('Running', { timeout: slow(60_000) });
		await expect(page.getByTestId('ab-listen')).toContainText('192.168.1.1');
		expect(await rpc.uci.get('network', 'lan', 'ipaddr')).toEqual(lanBefore);
		expect(await lookup(rpc, domain, '192.168.1.1')).toContain('198.18.0.33');
		await expect
			.poll(
				async () =>
					(await getStatus()).host_routes.rows.some(
						(r) => r.device === 'nabtest0' && r.address === '198.18.0.33',
					),
				{ timeout: slow(45_000) },
			)
			.toBe(true);
		await expect(
			page.getByTestId('ab-host-route').filter({ hasText: '198.18.0.33/32' }),
		).toBeVisible();
		expect(await lookup(rpc, excluded, '192.168.1.1')).toContain('198.19.0.33');
		expect((await getStatus()).host_routes.rows.some((r) => r.address === '198.19.0.33')).toBe(
			false,
		);
		await expect
			.poll(async () => (await getStatus()).statistics.processed ?? 0, {
				timeout: slow(45_000),
			})
			.toBeGreaterThan(0);
		await page.getByTestId('ab-report-log').click();
		await expect(page.getByTestId('ab-report')).toBeVisible();
		await page.getByTestId('ab-stop').click();
		await expect(page.getByTestId('ab-state')).toHaveText('Stopped', { timeout: slow(60_000) });
		expect((await getStatus()).host_routes.rows.some((r) => r.address === '198.18.0.33')).toBe(
			false,
		);
		await expect(
			rpc.client.call('nuci.antiblock', 'write_domains', {
				name: '../passwd',
				text: 'example.net',
			}),
		).rejects.toThrow();
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'antiblock', before);
		await restoreConfig(rpc, 'dhcp', dhcpBefore);
		await rpc.uci.apply(false);
		await run(initial.enabled ? 'enable' : 'disable');
		if (initial.running) await run('start');
		if (created) await ip(['link', 'del', 'nabtest0']);
		await rpc.file.exec('/bin/rm', ['-f', path]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'antiblock',
	route: 'network/antiblock',
	username: 'e2eabview',
	ready: 'ab-config',
	readonlyDialog: { open: 'ab-edit', field: 'ab-enabled' },
	control: { object: 'nuci.antiblock', method: 'service', args: { action: 'stop' } },
	extraDenied: [
		{
			object: 'nuci.antiblock',
			method: 'write_domains',
			args: { name: 'nuci-view-test.txt', text: 'example.net' },
		},
	],
	config: { name: 'antiblock', section: 'config', option: 'enabled', value: '1' },
});
