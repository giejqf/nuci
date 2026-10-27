// SPDX-License-Identifier: Apache-2.0
// nuci-app-pbr on the lab router: a policy sends one source address through
// a second (veth) gateway, observed in the nft chains, ip rules and routes;
// the service starts and stops from the page. LAN and WAN stay untouched.
// None of the tests needs the internet.

import { expect, test, type Page } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import { applyChanges } from '../../packages/uci/src/apply.ts';
import { UciModel } from '../../packages/uci/src/model.ts';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';

const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

async function api() {
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	return rpc;
}
type Rpc = Awaited<ReturnType<typeof api>>;

async function apply(page: Page) {
	await page.getByTestId('apply-apply').click();
	await expect(page.getByText('Configuration applied.')).toBeVisible({ timeout: slow(120_000) });
}

async function run(rpc: Rpc, bin: string, ...args: string[]) {
	const r = await rpc.file.exec(bin, args);
	if (r.code) throw new Error(`${bin} ${args.join(' ')}: ${r.stderr ?? r.code}`);
	return r.stdout ?? '';
}
const nft = (rpc: Rpc, ...args: string[]) => run(rpc, '/usr/sbin/nft', ...args);
const ip = (rpc: Rpc, ...args: string[]) => run(rpc, '/sbin/ip', ...args);

/** A service job (nuci.pbr service) has finished. */
async function jobDone(rpc: Rpc) {
	await expect
		.poll(
			async () =>
				(await rpc.client.call<{ job: { running: boolean } }>('nuci.pbr', 'status')).job
					.running,
			{ timeout: slow(90_000) },
		)
		.toBe(false);
}

test.describe.configure({ mode: 'serial' });

test('pbr: a policy routes one source through the second gateway; the service stops cleanly', async ({
	page,
}) => {
	test.setTimeout(slow(600_000));
	const rpc = await api();
	const netBefore = await rpc.uci.getAll('network');
	const pbrBefore = await rpc.uci.getAll('pbr');
	// A second gateway that cannot disturb LAN or WAN: a veth pair, no default route.
	await rpc.uci.add('network', 'device', { type: 'veth', name: 'pbrv0', peer_name: 'pbrv1' });
	await rpc.uci.add(
		'network',
		'interface',
		{
			device: 'pbrv0',
			proto: 'static',
			ipaddr: '10.99.0.2/24',
			gateway: '10.99.0.1',
			defaultroute: '0',
		},
		'pbrtest',
	);
	await rpc.uci.apply(false);

	try {
		await expect
			.poll(
				async () =>
					(
						await rpc.client
							.call<{ up: boolean }>('network.interface.pbrtest', 'status')
							.catch(() => ({ up: false }))
					).up,
				{ timeout: slow(60_000) },
			)
			.toBe(true);

		await login(page, 'network/pbr');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Policy routing');

		// Off to begin with: nothing is routed by pbr.
		await expect(page.getByTestId('pbr-running')).toHaveText('stopped');
		await expect(page.getByTestId('pbr-disabled-hint')).toBeVisible();
		expect(await ip(rpc, '-4', 'rule')).not.toContain('pbr_');

		// Enable and start: pbr's own switch, the boot link and the first gateway.
		await page.getByTestId('pbr-enable').click();
		await expect(page.getByText('Policy routing starts now and at every boot.')).toBeVisible();
		await expect(page.getByTestId('pbr-running')).toHaveText('running', {
			timeout: slow(90_000),
		});
		await expect(page.getByTestId('pbr-boot')).toHaveText('starts at boot');
		await expect(page.getByTestId('pbr-gateways')).toContainText('wan', {
			timeout: slow(30_000),
		});
		expect(await rpc.uci.get('pbr', 'config', 'enabled')).toBe('1');
		expect(await ip(rpc, '-4', 'rule')).toContain('lookup pbr_wan');

		// Settings: offer the veth interface as a target and quieten the output.
		const supported = page.getByTestId('pbr-supported');
		await supported.getByLabel('New entry for Supported interfaces').fill('bad name');
		await expect(
			page.getByText('Enter an interface name (letters, digits, _ . -).'),
		).toBeVisible();
		await supported.getByLabel('New entry for Supported interfaces').fill('pbrtest');
		await supported.getByRole('button', { name: 'Add entry' }).click();
		await page.getByTestId('pbr-verbosity').selectOption('1');
		await apply(page);
		expect(await rpc.uci.get('pbr', 'config', 'verbosity')).toBe('1');
		expect(await rpc.uci.get('pbr', 'config', 'supported_interface')).toEqual(['pbrtest']);
		// The reload creates a routing table for the new gateway.
		await expect(page.getByTestId('pbr-gateways')).toContainText('pbrtest', {
			timeout: slow(60_000),
		});
		expect(await ip(rpc, '-4', 'rule')).toContain('lookup pbr_pbrtest');

		// A policy: one LAN address through pbrtest. Bad input is refused first.
		const policies = page.getByTestId('pbr-policies');
		await page.getByTestId('pbr-policies-add').click();
		await page.getByTestId('pbr-policy-name').fill('e2e-policy');
		await page.getByTestId('pbr-policy-src-addr').fill('192.168.1.77 not valid!');
		await page.getByTestId('pbr-policy-src-port').fill('70000');
		await page.getByTestId('pbr-policies-done').click();
		await expect(
			page.getByText(
				'Enter addresses, networks, names or MAC addresses separated by spaces.',
			),
		).toBeVisible();
		await expect(
			page.getByText('Enter ports or ranges like 8000-8100 separated by spaces.'),
		).toBeVisible();
		await page.getByTestId('pbr-policy-src-addr').fill('192.168.1.77');
		await page.getByTestId('pbr-policy-src-port').fill('');
		await page.getByTestId('pbr-policy-interface').selectOption('pbrtest');
		await page.getByTestId('pbr-policies-done').click();
		await expect(policies.locator('tr', { hasText: 'e2e-policy' })).toContainText('pbrtest');
		await apply(page);

		// Observable on the router: nft marks the address, an ip rule sends the mark
		// to the second table, and a marked packet takes the veth, an unmarked one the WAN.
		await expect
			.poll(async () => nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_prerouting'), {
				timeout: slow(60_000),
			})
			.toContain('ip saddr 192.168.1.77 goto pbr_mark_0x020000 comment "e2e-policy"');
		const rules = await ip(rpc, '-4', 'rule');
		expect(rules).toMatch(/fwmark 0x20000\/0xff0000 lookup pbr_pbrtest/);
		expect(await ip(rpc, '-4', 'route', 'show', 'table', 'pbr_pbrtest')).toContain(
			'default via 10.99.0.1 dev pbrv0',
		);
		expect(await ip(rpc, '-4', 'route', 'get', '1.1.1.1', 'mark', '0x20000')).toContain(
			'dev pbrv0',
		);
		expect(await ip(rpc, '-4', 'route', 'get', '1.1.1.1')).toContain('dev eth1');

		// A DNS policy: the queries of one client go to the chosen server.
		const dns = page.getByTestId('pbr-dns-policies');
		await page.getByTestId('pbr-dns-policies-add').click();
		await page.getByTestId('pbr-dns-name').fill('e2e-dns');
		await page.getByTestId('pbr-dns-src-addr').fill('192.168.1.78');
		await page.getByTestId('pbr-dns-dest').fill('not a dns server!');
		await page.getByTestId('pbr-dns-policies-done').click();
		await expect(
			page.getByText('Enter IP addresses or host names separated by spaces.'),
		).toBeVisible();
		await page.getByTestId('pbr-dns-dest').fill('1.1.1.1');
		await page.getByTestId('pbr-dns-policies-done').click();
		await expect(dns.locator('tr', { hasText: 'e2e-dns' })).toContainText('1.1.1.1');
		await apply(page);
		await expect
			.poll(async () => nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_dstnat'), {
				timeout: slow(60_000),
			})
			.toContain(
				'ip saddr 192.168.1.78 meta nfproto ipv4 udp dport 53 dnat ip to 1.1.1.1:53',
			);

		// The status report shows the router's view.
		await page.getByText('Status report').click();
		await expect(page.getByTestId('pbr-report')).toContainText('pbr_mark_0x020000', {
			timeout: slow(30_000),
		});

		// Turning the policy off removes its rule; the service keeps running.
		await policies.getByRole('button', { name: 'Edit e2e-policy' }).click();
		await page.getByTestId('pbr-policy-enabled').uncheck();
		await page.getByTestId('pbr-policies-done').click();
		await expect(policies.locator('tr', { hasText: 'e2e-policy' })).toContainText('no');
		await apply(page);
		await expect
			.poll(async () => nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_prerouting'), {
				timeout: slow(60_000),
			})
			.not.toContain('192.168.1.77');
		await expect(page.getByTestId('pbr-running')).toHaveText('running');

		// Stop and disable: every pbr rule, route and mark is gone; boot link and switch off.
		await page.getByTestId('pbr-disable').click();
		await expect(
			page.getByText('Policy routing is stopped and no longer starts'),
		).toBeVisible();
		await expect(page.getByTestId('pbr-running')).toHaveText('stopped', {
			timeout: slow(90_000),
		});
		await expect(page.getByTestId('pbr-boot')).toHaveText('does not start at boot');
		await jobDone(rpc);
		expect(await ip(rpc, '-4', 'rule')).not.toContain('pbr_');
		expect(await ip(rpc, '-4', 'route', 'show', 'table', 'all')).not.toContain('pbr_');
		expect(await nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_prerouting')).not.toContain(
			'saddr',
		);
		expect(await nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_dstnat')).not.toContain('dnat');
		expect(await rpc.uci.get('pbr', 'config', 'enabled')).toBe('0');
		// LAN and WAN were never touched.
		expect(await ip(rpc, '-4', 'route', 'show', 'default')).toContain('dev eth1');
	} finally {
		await rpc.client.call('nuci.pbr', 'service', { action: 'disable' }).catch(() => {});
		await jobDone(rpc).catch(() => {});
		await restoreConfig(rpc, 'pbr', pbrBefore);
		await restoreConfig(rpc, 'network', netBefore);
		await rpc.uci.apply(false);
	}
});

test('pbr: an unconfirmed change rolls back; the router refuses unknown service actions', async () => {
	test.setTimeout(slow(300_000));
	const rpc = await api();
	const before = await rpc.uci.getAll('pbr');
	try {
		const model = new UciModel(rpc.uci);
		await model.load('pbr');
		model.set('pbr', 'config', 'verbosity', '0');
		const result = await applyChanges(model, {
			probe: async () => true,
			shouldConfirm: () => false,
			timeout: slow(30),
			holdoffMs: 2000,
			recoveryMs: 120_000,
		});
		expect(result.phase).toBe('rolled-back');
		const fresh = await api();
		expect(await fresh.uci.get('pbr', 'config', 'verbosity')).toBe(
			before.config?.verbosity as string,
		);

		for (const action of ['kill', 'start; reboot', '']) {
			await expect(rpc.client.call('nuci.pbr', 'service', { action })).rejects.toThrow();
		}
		await expect(rpc.client.call('nuci.pbr', 'service', {})).rejects.toThrow();
	} finally {
		await restoreConfig(rpc, 'pbr', before);
		await rpc.uci.apply(false);
	}
});
