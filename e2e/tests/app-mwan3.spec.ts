// SPDX-License-Identifier: Apache-2.0
// nuci-app-mwan3 (Network → Multi-WAN) on the lab router: two members on the
// lab's wan and a second, veth-backed uplink, a rule, applied with the
// rollback protocol; mwan3's own state shows the configuration at work.
// Needs no internet: the tracking targets are the QEMU gateway and the
// second uplink's own address.

import { expect, test, type Page } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { saveAndApply, login } from '../lib/ui';
import { restoreConfig } from '../lib/uci';

const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

async function api() {
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	return rpc;
}
type Rpc = Awaited<ReturnType<typeof api>>;

async function exec(rpc: Rpc, cmd: string, args: string[]) {
	const r = await rpc.file.exec(cmd, args);
	if (r.code) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr ?? r.code}`);
	return r.stdout ?? '';
}

const mwan3 = (rpc: Rpc, ...args: string[]) => exec(rpc, '/usr/sbin/mwan3', args);

/** Add a target to the tracking list of the interface editor, replacing the defaults. */
async function setTargets(page: Page, ...targets: string[]) {
	const list = page.getByTestId('mwan3-iface-targets');
	const remove = list.getByRole('button', { name: /^Remove / });
	while ((await remove.count()) > 0) await remove.first().click();
	for (const ip of targets) {
		await list.getByLabel('New entry for Tracking targets').fill(ip);
		await list.getByRole('button', { name: 'Add entry' }).click();
	}
}

test.describe.configure({ mode: 'serial' });

test.describe('mwan3', () => {
	let rpc: Rpc;
	let mwanBefore: Awaited<ReturnType<Rpc['uci']['getAll']>>;
	let netBefore: Awaited<ReturnType<Rpc['uci']['getAll']>>;

	test.beforeAll(async () => {
		test.setTimeout(slow(180_000));
		rpc = await api();
		mwanBefore = await rpc.uci.getAll('mwan3');
		netBefore = await rpc.uci.getAll('network');
		// Installing the package starts it and switches the start at boot on.
		await exec(rpc, '/etc/init.d/mwan3', ['stop']).catch(() => {});
		await exec(rpc, '/etc/init.d/mwan3', ['disable']).catch(() => {});

		// The second uplink: a veth pair (kmod-veth) with the router at both ends. It is
		// not the default route, so the lab's own traffic keeps using wan.
		await rpc.uci.add(
			'network',
			'device',
			{ type: 'veth', name: 'mwlab0', peer_name: 'mwlab1' },
			'vethmw',
		);
		await rpc.uci.add(
			'network',
			'interface',
			{
				proto: 'static',
				device: 'mwlab0',
				ipaddr: '10.99.0.1/24',
				gateway: '10.99.0.2',
				defaultroute: '0',
			},
			'wanb',
		);
		await rpc.uci.add(
			'network',
			'interface',
			{ proto: 'static', device: 'mwlab1', ipaddr: '10.99.0.2/24', defaultroute: '0' },
			'wanbpeer',
		);
		// mwan3 starts with an empty configuration: the page creates everything.
		for (const name of Object.keys(mwanBefore))
			if (mwanBefore[name]!['.type'] !== 'globals') await rpc.uci.delete('mwan3', name);
		await rpc.uci.apply(false);
		await expect
			.poll(
				async () => {
					try {
						return (
							await rpc.client.call<{ up: boolean }>(
								'network.interface.wanb',
								'status',
							)
						).up;
					} catch {
						return false;
					}
				},
				{ timeout: slow(60_000) },
			)
			.toBe(true);
	});

	test.afterAll(async () => {
		test.setTimeout(slow(180_000));
		await exec(rpc, '/etc/init.d/mwan3', ['stop']).catch(() => {});
		await exec(rpc, '/etc/init.d/mwan3', ['disable']).catch(() => {});
		await restoreConfig(rpc, 'mwan3', mwanBefore);
		await restoreConfig(rpc, 'network', netBefore);
		await rpc.uci.apply(false);
		// A new session only sees what is committed.
		const check = await api();
		expect(Object.keys(await check.uci.getAll('mwan3')).sort()).toEqual(
			Object.keys(mwanBefore).sort(),
		);
		expect(Object.keys(await check.uci.getAll('network')).sort()).toEqual(
			Object.keys(netBefore).sort(),
		);
	});

	test('mwan3: interfaces, members, a policy and a rule from the page; mwan3 builds the routing from them', async ({
		page,
	}) => {
		test.setTimeout(slow(360_000));
		await login(page, 'network/mwan3');
		await expect(page.getByTestId('mwan3-running')).toHaveText('Stopped');
		await expect(page.getByTestId('mwan3-off')).toContainText('mwan3 is not running');

		// Interfaces: the lab's wan (checked through the QEMU gateway) and the veth uplink.
		await page.getByRole('tab', { name: 'Interfaces' }).click();
		const ifaces = page.getByTestId('mwan3-interfaces');
		for (const [name, target] of [
			['wan', '10.0.2.2'],
			['wanb', '10.99.0.1'],
		] as const) {
			await page.getByTestId('mwan3-interfaces-add').click();
			await page.getByTestId('mwan3-interfaces-name').selectOption(name);
			await setTargets(page, target);
			await page.getByTestId('mwan3-iface-interval').fill('5');
			await page.getByTestId('mwan3-interfaces-done').click();
			await expect(ifaces.locator(`tr[data-section="${name}"]`)).toContainText(target);
		}
		// An interface is only listed once.
		await page.getByTestId('mwan3-interfaces-add').click();
		await expect(
			page.getByTestId('mwan3-interfaces-name').locator('option', { hasText: /^wanb?$/ }),
		).toHaveCount(0);
		await page.getByRole('button', { name: 'Cancel' }).click();

		// Members: wan carries 3 shares, wanb 2, at the same metric.
		await page.getByRole('tab', { name: 'Members' }).click();
		const members = page.getByTestId('mwan3-members');
		for (const [name, iface, weight] of [
			['wan_m1', 'wan', '3'],
			['wanb_m1', 'wanb', '2'],
		] as const) {
			await page.getByTestId('mwan3-members-add').click();
			await page.getByTestId('mwan3-members-name').fill(name);
			await page.getByTestId('mwan3-member-interface').selectOption(iface);
			await page.getByTestId('mwan3-member-metric').fill('1');
			await page.getByTestId('mwan3-member-weight').fill(weight);
			await page.getByTestId('mwan3-members-done').click();
			await expect(members.locator(`tr[data-section="${name}"]`)).toContainText(iface);
		}
		// Names are validated.
		await page.getByTestId('mwan3-members-add').click();
		await page.getByTestId('mwan3-members-name').fill('wan_m1');
		await expect(page.getByText('This name is already in use.')).toBeVisible();
		await page.getByTestId('mwan3-members-name').fill('a name with spaces');
		await expect(page.getByText('Use 1 to 15 letters, digits or underscores.')).toBeVisible();
		await page.getByRole('button', { name: 'Cancel' }).click();

		// Policy: both members.
		await page.getByRole('tab', { name: 'Policies' }).click();
		await page.getByTestId('mwan3-policies-add').click();
		await page.getByTestId('mwan3-policies-name').fill('balanced');
		const pm = page.getByTestId('mwan3-policy-members');
		await pm.getByRole('checkbox', { name: /^wan_m1 / }).check();
		await pm.getByRole('checkbox', { name: /^wanb_m1 / }).check();
		await page.getByTestId('mwan3-policies-done').click();
		await expect(
			page.getByTestId('mwan3-policies').locator('tr[data-section="balanced"]'),
		).toContainText('wan_m1, wanb_m1');

		// Rule: HTTPS to a documentation range goes through the policy (sticky). Ports need a protocol.
		await page.getByRole('tab', { name: 'Rules' }).click();
		await page.getByTestId('mwan3-rules-add').click();
		await page.getByTestId('mwan3-rules-name').fill('probe');
		await expect(page.getByText('TCP and UDP rules can also match ports.')).toBeVisible();
		await page.getByTestId('mwan3-rule-proto').selectOption('tcp');
		await page.getByTestId('mwan3-rule-family').selectOption('ipv4');
		await page.getByTestId('mwan3-rule-policy').selectOption('balanced');
		await page.getByTestId('mwan3-rule-dest-ip').fill('203.0.113.0/24');
		await page.getByTestId('mwan3-rule-dest-port').fill('44x');
		await expect(page.getByText('Enter ports like 80, 80,443 or 1000:2000.')).toBeVisible();
		await page.getByTestId('mwan3-rule-dest-port').fill('443');
		await page.getByTestId('mwan3-rule-sticky').check();
		await page.getByTestId('mwan3-rules-done').click();
		await expect(
			page.getByTestId('mwan3-rules').locator('tr[data-section="probe"]'),
		).toContainText('tcp any → 203.0.113.0/24:443');

		// Apply with the rollback protocol, then start mwan3.
		await saveAndApply(page, { countdown: true });
		const cfg = await rpc.uci.getAll('mwan3');
		expect(cfg.balanced).toMatchObject({
			'.type': 'policy',
			use_member: ['wan_m1', 'wanb_m1'],
		});
		expect(cfg.wanb_m1).toMatchObject({ interface: 'wanb', metric: '1', weight: '2' });
		expect(cfg.wan).toMatchObject({
			'.type': 'interface',
			enabled: '1',
			track_ip: ['10.0.2.2'],
		});
		expect(cfg.probe).toMatchObject({
			proto: 'tcp',
			family: 'ipv4',
			dest_ip: '203.0.113.0/24',
			dest_port: '443',
			sticky: '1',
			use_policy: 'balanced',
		});

		await page.getByTestId('mwan3-start').click();
		await expect(page.getByTestId('mwan3-running')).toHaveText('Running', {
			timeout: slow(90_000),
		});
		await page.getByRole('tab', { name: 'State' }).click();
		for (const name of ['wan', 'wanb'])
			await expect(page.getByTestId(`mwan3-state-${name}`)).toContainText('Online', {
				timeout: slow(90_000),
			});
		const dist = page.getByTestId('mwan3-share-balanced-IPv4');
		await expect(dist).toContainText('wan 60%');
		await expect(dist).toContainText('wanb 40%');

		// mwan3's own view, the routing rules and the firewall rules built from the policy.
		const status = await mwan3(rpc, 'status');
		expect(status).toContain('interface wan is online');
		expect(status).toContain('interface wanb is online');
		expect(status).toMatch(/balanced:\s+wanb \(40%\)\s+wan \(60%\)/);
		const rules = await exec(rpc, '/sbin/ip', ['rule']);
		expect(rules).toMatch(/fwmark 0x100\/0x3f00 lookup 1/);
		expect(rules).toMatch(/fwmark 0x200\/0x3f00 lookup 2/);
		const ipt = await exec(rpc, '/usr/sbin/iptables', ['-t', 'mangle', '-w', '-S']);
		expect(ipt).toContain('-N mwan3_policy_balanced');
		expect(ipt).toContain(
			'-A mwan3_rules -d 203.0.113.0/24 -p tcp -m multiport --dports 443 -m mark --mark 0x0/0x3f00 -j mwan3_rule_probe',
		);
		expect(ipt).toMatch(
			/-A mwan3_policy_balanced .*--comment "wan 3 3" -j MARK --set-xmark 0x100\/0x3f00/,
		);
		expect(await exec(rpc, '/usr/sbin/nft', ['list', 'ruleset'])).toContain(
			'mwan3_policy_balanced',
		);
		// The page and the router still talk to each other.
		const fetched = await fetch(`${base}/nuci/probe`);
		expect(fetched.ok).toBe(true);
	});

	test('mwan3: a failed uplink leaves the policy and comes back; start at boot can be switched', async ({
		page,
	}) => {
		test.setTimeout(slow(300_000));
		await login(page, 'network/mwan3');
		await expect(page.getByTestId('mwan3-running')).toHaveText('Running', {
			timeout: slow(60_000),
		});
		const dist = page.getByTestId('mwan3-share-balanced-IPv4');
		await expect(dist).toContainText('wanb 40%', { timeout: slow(60_000) });

		// wanb goes down: its share moves to wan.
		await rpc.client.call('network.interface.wanb', 'down');
		await expect(page.getByTestId('mwan3-state-wanb')).not.toContainText('Online', {
			timeout: slow(60_000),
		});
		await expect(dist).toContainText('wan 100%', { timeout: slow(60_000) });
		await expect(dist).not.toContainText('wanb');
		await rpc.client.call('network.interface.wanb', 'up');
		await expect(page.getByTestId('mwan3-state-wanb')).toContainText('Online', {
			timeout: slow(90_000),
		});
		await expect(dist).toContainText('wanb 40%', { timeout: slow(60_000) });

		// Start at boot.
		await expect(page.getByTestId('mwan3-boot')).toHaveText('Does not start at boot');
		await page.getByTestId('mwan3-enable').click();
		await expect(page.getByTestId('mwan3-boot')).toHaveText('Starts at boot', {
			timeout: slow(30_000),
		});
		await page.getByTestId('mwan3-disable').click();
		await expect(page.getByTestId('mwan3-boot')).toHaveText('Does not start at boot', {
			timeout: slow(30_000),
		});

		// Switching the boot start leaves the running service alone. Restart and stop: the routing rules go away with the service.
		await page.getByTestId('mwan3-restart').click();
		await expect(page.getByTestId('mwan3-stop')).toBeDisabled({ timeout: slow(10_000) });
		await expect(page.getByTestId('mwan3-stop')).toBeEnabled({ timeout: slow(90_000) });
		await expect(page.getByTestId('mwan3-state-wanb')).toContainText('Online', {
			timeout: slow(90_000),
		});
		await page.getByTestId('mwan3-stop').click();
		await expect(page.getByTestId('mwan3-running')).toHaveText('Stopped', {
			timeout: slow(60_000),
		});
		await expect(page.getByTestId('mwan3-start')).toBeEnabled({ timeout: slow(30_000) });
		await expect
			.poll(async () => exec(rpc, '/sbin/ip', ['rule']), { timeout: slow(30_000) })
			.not.toContain('fwmark 0x100/0x3f00');
	});

	test('mwan3: removing a member cleans the policies; moving a rule changes the order', async ({
		page,
	}) => {
		test.setTimeout(slow(180_000));
		await login(page, 'network/mwan3');
		await page.getByRole('tab', { name: 'Members' }).click();
		await page.getByRole('button', { name: 'Delete wanb_m1' }).click();
		await page.getByRole('tab', { name: 'Policies' }).click();
		await expect(
			page.getByTestId('mwan3-policies').locator('tr[data-section="balanced"]'),
		).not.toContainText('wanb_m1');

		// A second rule, moved above the first one.
		await page.getByRole('tab', { name: 'Rules' }).click();
		await page.getByTestId('mwan3-rules-add').click();
		await page.getByTestId('mwan3-rules-name').fill('first');
		await page.getByTestId('mwan3-rule-policy').selectOption('default');
		await page.getByTestId('mwan3-rule-family').selectOption('ipv4');
		await page.getByTestId('mwan3-rule-dest-ip').fill('203.0.113.7');
		await page.getByTestId('mwan3-rules-done').click();
		// The new rule keeps its place although it was moved before it was saved.
		await page.getByRole('button', { name: 'Move first up' }).click();
		await saveAndApply(page, { countdown: true });

		const cfg = await rpc.uci.getAll('mwan3');
		expect(cfg.balanced).toMatchObject({ use_member: ['wan_m1'] });
		const order = Object.entries(cfg)
			.filter(([, s]) => s['.type'] === 'rule')
			.sort(([, a], [, b]) => Number(a['.index']) - Number(b['.index']))
			.map(([n]) => n);
		expect(order).toEqual(['first', 'probe']);
	});
});

appChecks({
	id: 'mwan3',
	route: 'network/mwan3',
	username: 'e2emwanview',
	ready: 'mwan3-running',
	control: { object: 'nuci.mwan3', method: 'service', args: { action: 'stop' } },
	config: { name: 'mwan3', section: 'globals', option: 'logging', value: '1' },
});
