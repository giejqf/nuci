// SPDX-License-Identifier: Apache-2.0
// nuci-app-pbr on the lab router: a policy sends one source address through
// a second (veth) gateway, observed in the nft chains, ip rules and routes;
// policies change places, and the service starts and stops from the page.
// LAN and WAN stay untouched.
// None of the tests needs the internet.

import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import { applyChanges as applyModel } from '../../packages/uci/src/apply.ts';
import { UciModel } from '../../packages/uci/src/model.ts';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { restoreConfig } from '../lib/uci';
import { saveAndApply, login } from '../lib/ui';

const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

async function api() {
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	return rpc;
}
type Rpc = Awaited<ReturnType<typeof api>>;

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
	const initial = await rpc.client.call<{ boot: boolean }>('nuci.pbr', 'status');
	// A second gateway that cannot disturb LAN or WAN: a veth pair whose default route
	// loses to the WAN by its metric. pbr 1.2.4 reads the gateway from netifd's active
	// routes, so an interface with `defaultroute 0` has none.
	await rpc.uci.add('network', 'device', { type: 'veth', name: 'pbrv0', peer_name: 'pbrv1' });
	await rpc.uci.add(
		'network',
		'interface',
		{
			device: 'pbrv0',
			proto: 'static',
			ipaddr: '10.99.0.2/24',
			gateway: '10.99.0.1',
			metric: '100',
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

		// Off to begin with, as the package ships it: nothing is routed by pbr.
		await expect(page.getByTestId('pbr-running')).toHaveText('Stopped');
		await expect(page.getByTestId('pbr-boot')).toHaveText('Does not start at boot');
		expect(await ip(rpc, '-4', 'rule')).not.toContain('pbr_');

		// Starting by hand turns pbr's own switch on, but adds no start at boot.
		await page.getByTestId('pbr-start').click();
		await expect(page.getByTestId('pbr-running')).toHaveText('Running', {
			timeout: slow(90_000),
		});
		await expect(page.getByTestId('pbr-boot')).toHaveText('Does not start at boot');
		await expect(page.getByTestId('pbr-gateways')).toContainText('wan', {
			timeout: slow(30_000),
		});
		await jobDone(rpc);
		expect(await rpc.uci.get('pbr', 'config', 'enabled')).toBe('1');
		expect(await ip(rpc, '-4', 'rule')).toContain('lookup pbr_wan');
		await page.getByTestId('pbr-enable').click();
		await expect(page.getByTestId('pbr-boot')).toHaveText('Starts at boot');
		await jobDone(rpc);

		// Settings: offer the veth interface as a target and quieten the output.
		await page.getByRole('tab', { name: 'Settings' }).click();
		// pbr puts the mark into the nft rules as it is: eight digits, no 0x.
		await page.getByTestId('pbr-mask').fill('0x00ff0000');
		await expect(page.getByText('Enter eight hexadecimal digits')).toBeVisible();
		// The rest cannot be applied while a field on the page shows an error.
		await page.getByTestId('pbr-verbosity').selectOption('1');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByText('Correct the marked field first.')).toBeVisible();
		expect(await rpc.uci.get('pbr', 'config', 'verbosity')).toBe(
			String(pbrBefore.config?.verbosity),
		);
		await page.getByTestId('pbr-mask').fill(String(pbrBefore.config?.fw_mask));
		const supported = page.getByTestId('pbr-supported');
		await supported.getByLabel('New entry for Supported interfaces').fill('bad name');
		await expect(
			page.getByText('Enter an interface name (letters, digits, _ . -).'),
		).toBeVisible();
		await supported.getByLabel('New entry for Supported interfaces').fill('pbrtest');
		await page.keyboard.press('Enter');
		await saveAndApply(page);
		expect(await rpc.uci.get('pbr', 'config', 'verbosity')).toBe('1');
		expect(await rpc.uci.get('pbr', 'config', 'supported_interface')).toEqual(['pbrtest']);
		// The reload creates a routing table for the new gateway.
		await expect(page.getByTestId('pbr-gateways')).toContainText('pbrtest', {
			timeout: slow(60_000),
		});
		expect(await ip(rpc, '-4', 'rule')).toContain('lookup pbr_pbrtest');

		// A policy: one LAN address through pbrtest. Bad input is refused first.
		await page.getByRole('tab', { name: 'Policies' }).click();
		const policies = page.getByTestId('pbr-policies');
		await page.getByTestId('pbr-policies-add').click();
		await page.getByTestId('pbr-policy-name').fill('e2e-policy');
		await page.getByTestId('pbr-policy-src-addr').fill('192.168.1.77 not valid!');
		await page.getByTestId('pbr-policy-src-port').fill('70000');
		await page.getByTestId('pbr-policies-done').click();
		await expect(
			page.getByText(
				'Enter addresses, networks, MAC addresses, host names or @devices separated by spaces.',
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
		await saveAndApply(page);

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
		await expect(page.getByText('Enter IP addresses or an interface name.')).toBeVisible();
		await page.getByTestId('pbr-dns-dest').fill('1.1.1.1');
		await page.getByTestId('pbr-dns-policies-done').click();
		await expect(dns.locator('tr', { hasText: 'e2e-dns' })).toContainText('1.1.1.1');
		await saveAndApply(page);
		await expect
			.poll(async () => nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_dstnat'), {
				timeout: slow(60_000),
			})
			.toContain(
				'ip saddr 192.168.1.78 meta nfproto ipv4 udp dport 53 dnat ip to 1.1.1.1 comment "e2e-dns"',
			);

		// The first match wins, so a policy moved up comes first in the chain, too.
		const names = () => policies.locator('tbody tr td:first-child').allTextContents();
		const last = (await names()).indexOf('e2e-policy');
		expect(last).toBeGreaterThan(0);
		for (let i = last; i > 0; i--)
			await policies.getByRole('button', { name: 'Move e2e-policy up' }).click();
		expect((await names())[0]).toBe('e2e-policy');
		await saveAndApply(page);
		const order = Object.values(await rpc.uci.getAll('pbr'))
			.filter((x) => x['.type'] === 'policy')
			.sort((x, y) => Number(x['.index']) - Number(y['.index']))
			.map((x) => x.name);
		expect(order[0]).toBe('e2e-policy');

		// The status report is written by a job and shows the router's view.
		await page.getByRole('tab', { name: 'Status report' }).click();
		await expect(page.getByTestId('pbr-report')).toContainText('pbr_mark_0x020000', {
			timeout: slow(60_000),
		});
		await page.getByRole('tab', { name: 'Policies' }).click();

		// Turning the policy off removes its rule; the service keeps running.
		await policies.getByRole('button', { name: 'Edit e2e-policy' }).click();
		await page.getByTestId('pbr-policy-enabled').uncheck();
		await page.getByTestId('pbr-policies-done').click();
		await expect(policies.locator('tr', { hasText: 'e2e-policy' })).toContainText('No');
		await saveAndApply(page);
		await expect
			.poll(async () => nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_prerouting'), {
				timeout: slow(60_000),
			})
			.not.toContain('192.168.1.77');
		await expect(page.getByTestId('pbr-running')).toHaveText('Running');

		// Stop and disable: every pbr rule, route and mark is gone, and so is the boot link.
		await page.getByTestId('pbr-disable').click();
		await expect(page.getByTestId('pbr-boot')).toHaveText('Does not start at boot');
		await jobDone(rpc);
		await expect(page.getByTestId('pbr-running')).toHaveText('Running');
		await page.getByTestId('pbr-stop').click();
		await expect(page.getByTestId('pbr-running')).toHaveText('Stopped', {
			timeout: slow(90_000),
		});
		await jobDone(rpc);
		expect(await ip(rpc, '-4', 'rule')).not.toContain('pbr_');
		expect(await ip(rpc, '-4', 'route', 'show', 'table', 'all')).not.toContain('pbr_');
		expect(await nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_prerouting')).not.toContain(
			'saddr',
		);
		expect(await nft(rpc, 'list', 'chain', 'inet', 'fw4', 'pbr_dstnat')).not.toContain('dnat');
		// LAN and WAN were never touched.
		expect(await ip(rpc, '-4', 'route', 'show', 'default')).toContain('dev eth1');
	} finally {
		for (const action of ['stop', initial.boot ? 'enable' : 'disable']) {
			await rpc.client.call('nuci.pbr', 'service', { action }).catch(() => {});
			await jobDone(rpc).catch(() => {});
		}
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
		const result = await applyModel(model, {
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

appChecks({
	id: 'pbr',
	route: 'network/pbr',
	username: 'nucivpbr',
	ready: 'pbr-running',
	readonlyControls: ['pbr-start', 'pbr-enable', 'pbr-policies-add', 'pbr-dns-policies-add'],
	control: { object: 'nuci.pbr', method: 'service', args: { action: 'restart' } },
	config: { name: 'pbr', section: 'config', option: 'enabled', value: '1' },
});
