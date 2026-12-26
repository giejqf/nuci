// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-keepalived/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { stopService } from '../lib/service';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
function ssh(script: string) {
	const port = Number(process.env.NUCI_SSH_PORT ?? '2222');
	return execFileSync(
		'bash',
		['-c', `. tools/qemu/common.sh\nNUCI_SSH_PORT=${port}\nlab_ssh 'sh -s'`],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			input: script,
			encoding: 'utf8',
			timeout: 30000,
		},
	);
}
const TABS: Record<string, string> = {
	vrrp_instance: 'VRRP',
	route: 'Addresses and routes',
	static_routes: 'Addresses and routes',
	virtual_server: 'Load balancing',
	real_server: 'Load balancing',
};
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
async function edit(page: Page, kind: string, id: string) {
	await tab(page, TABS[kind]!);
	await page.locator(`[data-section="${id}"]`).getByRole('button', { name: /^Edit/ }).click();
	await expect(page.getByTestId(`keepalived-${kind}-editor`)).toBeVisible();
}
async function add(page: Page, kind: string) {
	await tab(page, TABS[kind]!);
	await page.getByTestId(`keepalived-${kind}-add`).click();
	await expect(page.getByTestId(`keepalived-${kind}-editor`)).toBeVisible();
}
async function done(page: Page, kind: string) {
	await page.getByTestId(`keepalived-${kind}-done`).click();
	await expect(page.getByTestId(`keepalived-${kind}-editor`)).toBeHidden();
}
test('keepalived: staged settings, real VRRP failover, counters, notifications and scoped files', async ({
	page,
}) => {
	test.setTimeout(slow(360000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.keepalived', 'status'),
		initial = await status(),
		home = '/tmp/nuci-e2e-keepalived-' + Date.now();
	await stopService(rpc, 'nuci.keepalived');
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('keepalived-ready')).toBeVisible();
	}
	async function run(action: string) {
		await rpc.client.call('nuci.keepalived', 'service', { action });
		await expect.poll(async () => (await status()).job.running).toBe(false);
		if (action === 'stop') await expect.poll(async () => (await status()).running).toBe(false);
	}
	async function current() {
		return (await status()).instances.find((r) => r.name === 'NuCI_HA')?.state;
	}
	try {
		ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/keepalived '${home}/config'
cp -p /etc/keepalived.user '${home}/notification'
for config in system network firewall uhttpd; do test ! -f "/etc/config/$config" || sha256sum "/etc/config/$config"; done > '${home}/core.sha'
ip netns add nuci-ka-e2e
ip link add nuci-ke-a type veth peer name nuci-ke-b
ip link set nuci-ke-b netns nuci-ka-e2e
ip address add 198.18.240.1/24 dev nuci-ke-a
ip link set nuci-ke-a up
ip netns exec nuci-ka-e2e ip address add 198.18.240.2/24 dev nuci-ke-b
ip netns exec nuci-ka-e2e ip link set nuci-ke-b up
ip netns exec nuci-ka-e2e ip link set lo up
cat > /etc/config/keepalived <<'CFG'
config globals globals
 option enabled '0'
 option router_id 'NUCI_E2E'
 option retained_native_option 'preserved'
config ipaddress vip
 option name 'vip'
 option address '198.18.240.9/32'
 option device 'nuci-ke-a'
config peer other
 option name 'other'
 option address '198.18.240.2'
config vrrp_instance ha
 option name 'NuCI_HA'
 option state 'BACKUP'
 option interface 'nuci-ke-a'
 option virtual_router_id '232'
 option priority '150'
 option advert_int '1'
 option unicast_src_ip '198.18.240.1'
 list unicast_peer 'other'
 list virtual_ipaddress 'vip'
CFG
cat > '${home}/peer.conf' <<'CFG'
global_defs { router_id NUCI_PEER }
vrrp_instance NuCI_PEER {
 state BACKUP
 interface nuci-ke-b
 virtual_router_id 232
 priority 100
 advert_int 1
 unicast_src_ip 198.18.240.2
 unicast_peer { 198.18.240.1 }
 virtual_ipaddress { 198.18.240.9/32 dev nuci-ke-b }
}
CFG
ip netns exec nuci-ka-e2e /usr/sbin/keepalived -n -l -P -f '${home}/peer.conf' -p '${home}/peer.pid' -r '${home}/peer-vrrp.pid' > '${home}/peer.log' 2>&1 &
`);
		const before = await rpc.uci.getAll('keepalived');
		await login(page, 'services/keepalived');
		await expect(page.getByTestId('keepalived-ready')).toBeVisible();
		const retained = page.getByTestId('keepalived-field-priority');
		await edit(page, 'vrrp_instance', 'ha');
		await retained.fill('77');
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await edit(page, 'vrrp_instance', 'ha');
		await expect(retained).toHaveValue('150');
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		// An entry that others refer to keeps its name and cannot be deleted.
		await tab(page, 'Addresses and routes');
		await page
			.locator('[data-section="vip"]')
			.getByRole('button', { name: /^Delete/ })
			.click();
		await expect(page.getByText('Other entries use this one')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.locator('[data-section="vip"]')).toBeVisible();
		await tab(page, 'General');
		await expect(page.getByTestId('keepalived-field-router_id')).toHaveValue('NUCI_E2E');
		await page.getByTestId('keepalived-field-enabled').check();
		expect(await rpc.uci.getAll('keepalived')).toEqual(before);
		// File edits are direct, distinct from the pending UCI apply.
		await tab(page, 'Files');
		await page.getByTestId('keepalived-file-load').click();
		await expect(page.getByTestId('keepalived-file-text')).toBeVisible();
		const notification = `#!/bin/sh\ncase "$NAME:$ACTION" in NuCI_HA:NOTIFY_MASTER|NuCI_HA:NOTIFY_BACKUP) echo "$ACTION" >> '${home}/events' ;; esac\n`;
		await page.getByTestId('keepalived-file-text').fill(notification);
		await page.getByTestId('keepalived-file-save').click();
		await expect(page.getByTestId('keepalived-file-save')).toBeDisabled();
		await page.getByTestId('keepalived-file-kind').selectOption('key');
		await page.getByTestId('keepalived-file-name').fill('nuci-e2e-key');
		await page.getByTestId('keepalived-file-load').click();
		await page.getByTestId('keepalived-file-upload').setInputFiles({
			name: 'key.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from('owned-private-key-fixture\n'),
		});
		await page.getByTestId('keepalived-file-save').click();
		await expect(page.getByTestId('keepalived-file-save')).toBeDisabled();
		expect(
			ssh(
				`ucode -e 'import {stat} from "fs"; let s=stat("/etc/keepalived/keys/nuci-e2e-key"); print(s.perm.user_read&&!s.perm.group_read&&!s.perm.other_read?"private":"bad");'\n`,
			),
		).toBe('private');
		// Neither the page nor the call gives the stored key away.
		await expect(page.getByTestId('keepalived-file-text')).toHaveValue('');
		const old = await rpc.client.call<{ revision: string; text: string }>(
			'nuci.keepalived',
			'file_get',
			{ kind: 'key', name: 'nuci-e2e-key' },
		);
		expect(old.text).toBe('');
		expect(ssh('cat /etc/keepalived/keys/nuci-e2e-key\n')).toBe('owned-private-key-fixture\n');
		ssh('echo external > /etc/keepalived/keys/nuci-e2e-key\n');
		const stale = await rpc.client
			.call('nuci.keepalived', 'file_set', {
				kind: 'key',
				name: 'nuci-e2e-key',
				text: 'stale',
				revision: old.revision,
			})
			.catch((e) => e);
		expect(isRpcError(stale) && stale.code === 2).toBe(true);
		await apply();
		expect((await status()).running).toBe(false);
		await page.getByTestId('keepalived-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect.poll(current, { timeout: slow(25000) }).toBe('MASTER');
		expect(ssh('ip -4 address show dev nuci-ke-a\n')).toContain('198.18.240.9/32');
		await tab(page, 'Status');
		await page.getByTestId('keepalived-snapshot').click();
		await expect.poll(async () => (await status()).instances[0]?.sent ?? 0).toBeGreaterThan(0);
		// SIGHUP updates native priority; the lower-priority node yields to its peer.
		const pid = (await status()).pid;
		await edit(page, 'vrrp_instance', 'ha');
		await page.getByTestId('keepalived-field-virtual_router_id').fill('256');
		await page.getByTestId('keepalived-vrrp_instance-done').click();
		await expect(page.getByTestId('keepalived-vrrp_instance-editor')).toContainText(
			'Enter a whole number from 1 to 255.',
		);
		await page.getByTestId('keepalived-field-virtual_router_id').fill('232');
		await page.getByTestId('keepalived-field-priority').fill('90');
		await done(page, 'vrrp_instance');
		const applyAt = Date.now();
		await apply();
		expect(Date.now() - applyAt).toBeGreaterThanOrEqual(9000);
		await expect.poll(current, { timeout: slow(25000) }).toBe('BACKUP');
		expect((await status()).pid).toBe(pid);
		expect(ssh('ip -4 address show dev nuci-ke-a\n')).not.toContain('198.18.240.9/32');
		expect(ssh('ip netns exec nuci-ka-e2e ip -4 address show dev nuci-ke-b\n')).toContain(
			'198.18.240.9/32',
		);
		await tab(page, 'Status');
		await page.getByTestId('keepalived-snapshot').click();
		await expect
			.poll(async () => (await status()).instances[0]?.received ?? 0)
			.toBeGreaterThan(0);
		await edit(page, 'vrrp_instance', 'ha');
		await page.getByTestId('keepalived-field-priority').fill('150');
		await done(page, 'vrrp_instance');
		await apply();
		await expect.poll(current, { timeout: slow(25000) }).toBe('MASTER');
		const events = ssh(`cat '${home}/events'\n`);
		expect(events).toContain('NOTIFY_MASTER');
		expect(events).toContain('NOTIFY_BACKUP');
		// Cover reference-list editing and a real static blackhole route on the owned subnet.
		await add(page, 'route');
		await page.getByTestId('keepalived-field-name').fill('owned_route');
		await page.getByTestId('keepalived-field-address').fill('198.18.242.0/24');
		// keepalived cannot use a route without a device, except to discard traffic.
		await page.getByTestId('keepalived-route-done').click();
		await expect(page.getByTestId('keepalived-route-editor')).toBeVisible();
		await page.getByTestId('keepalived-field-blackhole').check();
		await done(page, 'route');
		await add(page, 'static_routes');
		await page
			.getByTestId('keepalived-field-route')
			.getByLabel('owned_route (198.18.242.0/24)')
			.check();
		await done(page, 'static_routes');
		await apply();
		expect(ssh('ip -4 route show type blackhole\n')).toContain('198.18.242.0/24');
		await page.getByTestId('keepalived-enable').click();
		await expect.poll(async () => (await status()).boot).toBe(true);
		await page.getByTestId('keepalived-disable').click();
		await expect.poll(async () => (await status()).boot).toBe(false);
		await page.getByTestId('keepalived-stop').click();
		await expect.poll(async () => (await status()).running).toBe(false);
		await expect
			.poll(() => ssh('ip netns exec nuci-ka-e2e ip -4 address show dev nuci-ke-b\n'), {
				timeout: slow(20000),
			})
			.toContain('198.18.240.9/32');
		await tab(page, 'General');
		await page.getByTestId('keepalived-field-router_id').fill('NUCI_APPLY_STOPPED');
		await apply();
		expect((await status()).running).toBe(false);
		const currentConfig = await rpc.uci.getAll('keepalived');
		expect(currentConfig.globals?.retained_native_option).toBe('preserved');
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		await run('stop').catch(() => {});
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		ssh(`set -e
for pid in $(ip netns pids nuci-ka-e2e 2>/dev/null); do kill "$pid" 2>/dev/null || true; done
sleep 1
ip netns del nuci-ka-e2e 2>/dev/null || true
ip link del nuci-ke-a 2>/dev/null || true
if test -f '${home}/config'; then cp -p '${home}/config' /etc/config/keepalived; fi
if test -f '${home}/notification'; then cp -p '${home}/notification' /etc/keepalived.user; fi
rm -f /etc/keepalived/keys/nuci-e2e-key
rm -rf /var/run/keepalived/NuCI_HA_INSTANCE '${home}'
`);
		await rpc.session.logout();
	}
});
test('keepalived: staged LVS scheduler and native TCP health-check removal/recovery', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.keepalived', 'status'),
		home = '/tmp/nuci-e2e-keepalived-lvs-' + Date.now();
	await stopService(rpc, 'nuci.keepalived');
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('keepalived-ready')).toBeVisible();
	}
	// The table exists once the kernel module is loaded, on the first start.
	const backend = () => ssh('cat /proc/net/ip_vs 2>/dev/null || true\n');
	try {
		ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/keepalived '${home}/config'
ip netns add nuci-kl-e2e
ip link add nuci-kl-a type veth peer name nuci-kl-b
ip link set nuci-kl-b netns nuci-kl-e2e
ip address add 198.18.243.1/24 dev nuci-kl-a
ip address add 198.18.243.9/32 dev nuci-kl-a
ip link set nuci-kl-a up
ip netns exec nuci-kl-e2e ip address add 198.18.243.2/24 dev nuci-kl-b
ip netns exec nuci-kl-e2e ip link set nuci-kl-b up
ip netns exec nuci-kl-e2e ip link set lo up
echo 'owned backend' > '${home}/index.html'
chmod 644 '${home}/index.html'
ip netns exec nuci-kl-e2e /usr/sbin/uhttpd -f -p 198.18.243.2:18080 -h '${home}' > '${home}/http.log' 2>&1 &
cat > /etc/config/keepalived <<'CFG'
config globals globals
 option enabled '0'
 option router_id 'NUCI_LVS_E2E'
config real_server backend
 option name 'backend'
 option enabled '1'
 option ipaddr '198.18.243.2'
 option port '18080'
 option weight '1'
 option check 'TCP_CHECK'
 option connect_port '18080'
 option connect_timeout '1'
config virtual_server frontend
 option enabled '1'
 option ipaddr '198.18.243.9'
 option port '18080'
 option protocol 'TCP'
 option lb_kind 'NAT'
 option delay_loop '1'
 option lb_algo 'rr'
 list real_server 'backend'
CFG
`);
		await login(page, 'services/keepalived');
		await expect(page.getByTestId('keepalived-ready')).toBeVisible();
		await tab(page, 'General');
		await page.getByTestId('keepalived-field-enabled').check();
		await edit(page, 'real_server', 'backend');
		await page.getByTestId('keepalived-field-weight').fill('2');
		await done(page, 'real_server');
		await edit(page, 'virtual_server', 'frontend');
		await page.getByTestId('keepalived-field-lb_algo').selectOption('wrr');
		await done(page, 'virtual_server');
		await apply();
		await page.getByTestId('keepalived-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect
			.poll(backend, { timeout: slow(15000) })
			.toMatch(/C612F309:46A0 wrr[\s\S]*C612F302:46A0\s+Masq\s+2/);
		const pid = (await status()).pid;
		await edit(page, 'real_server', 'backend');
		await page.getByTestId('keepalived-field-enabled').uncheck();
		await done(page, 'real_server');
		await apply();
		await expect.poll(backend).not.toContain('C612F302:46A0');
		expect((await status()).pid).toBe(pid);
		await edit(page, 'real_server', 'backend');
		await page.getByTestId('keepalived-field-enabled').check();
		await page.getByTestId('keepalived-field-weight').fill('3');
		await done(page, 'real_server');
		await apply();
		await expect.poll(backend).toMatch(/C612F302:46A0\s+Masq\s+3/);
		ssh('for pid in $(ip netns pids nuci-kl-e2e); do kill "$pid" 2>/dev/null || true; done\n');
		await expect.poll(backend, { timeout: slow(15000) }).not.toContain('C612F302:46A0');
		ssh(
			`ip netns exec nuci-kl-e2e /usr/sbin/uhttpd -f -p 198.18.243.2:18080 -h '${home}' > '${home}/http.log' 2>&1 &\n`,
		);
		await expect.poll(backend, { timeout: slow(15000) }).toContain('C612F302:46A0');
	} finally {
		await rpc.client.call('nuci.keepalived', 'service', { action: 'stop' }).catch(() => {});
		await expect.poll(async () => (await status()).job.running).toBe(false);
		await expect.poll(async () => (await status()).running).toBe(false);
		ssh(`set -e
for pid in $(ip netns pids nuci-kl-e2e 2>/dev/null); do kill "$pid" 2>/dev/null || true; done
sleep 1
ip netns del nuci-kl-e2e 2>/dev/null || true
ip link del nuci-kl-a 2>/dev/null || true
if test -f '${home}/config'; then cp -p '${home}/config' /etc/config/keepalived; fi
rm -rf '${home}'
`);
		expect(backend()).not.toContain('C612F309:46A0');
		await rpc.session.logout();
	}
});
test('keepalived: alternative configuration, executable health script and native fault recovery', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.keepalived', 'status'),
		home = '/tmp/nuci-e2e-keepalived-alt-' + Date.now();
	await stopService(rpc, 'nuci.keepalived');
	async function sample() {
		await rpc.client.call('nuci.keepalived', 'snapshot');
		await expect.poll(async () => (await status()).snapshot_job.running).toBe(false);
		return (await status()).instances.find((r) => r.name === 'NuCI_Alt')?.state;
	}
	try {
		ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/keepalived '${home}/config'
touch '${home}/healthy'
ip link add nuci-kalt-a type veth peer name nuci-kalt-b
ip address add 198.18.244.1/24 dev nuci-kalt-a
ip link set nuci-kalt-a up
ip link set nuci-kalt-b up
cat > /etc/config/keepalived <<'CFG'
config globals globals
 option enabled '0'
 option router_id 'NUCI_ALT_E2E'
CFG
`);
		await login(page, 'services/keepalived');
		await expect(page.getByTestId('keepalived-ready')).toBeVisible();
		async function saveFile(kind: string, name: string, text: string) {
			await tab(page, 'Files');
			await page.getByTestId('keepalived-file-kind').selectOption(kind);
			await page.getByTestId('keepalived-file-name').fill(name);
			await page.getByTestId('keepalived-file-load').click();
			await page.getByTestId('keepalived-file-text').fill(text);
			await page.getByTestId('keepalived-file-save').click();
			await expect(page.getByTestId('keepalived-file-save')).toBeDisabled();
		}
		await saveFile('script', 'nuci-e2e-check.sh', `#!/bin/sh\ntest -f '${home}/healthy'\n`);
		expect(
			ssh(
				`ucode -e 'import {stat} from "fs"; let s=stat("/etc/keepalived/scripts/nuci-e2e-check.sh"); print(s.perm.user_exec&&!s.perm.group_exec&&!s.perm.other_exec?"private-executable":"bad");'\n`,
			),
		).toBe('private-executable');
		await saveFile(
			'alternative',
			'nuci-e2e-alternative.conf',
			`global_defs {
 router_id NUCI_ALT
 script_user root
 enable_script_security
}
vrrp_script NuCI_Check {
 script "/etc/keepalived/scripts/nuci-e2e-check.sh"
 interval 1
 fall 1
 rise 1
}
vrrp_instance NuCI_Alt {
 state BACKUP
 interface nuci-kalt-a
 virtual_router_id 234
 priority 100
 advert_int 1
 virtual_ipaddress { 198.18.244.9/32 dev nuci-kalt-a }
 track_script { NuCI_Check }
}
`,
		);
		await tab(page, 'General');
		await page.getByTestId('keepalived-field-enabled').check();
		await page
			.getByTestId('keepalived-field-alt_config_file')
			.fill('/etc/keepalived/nuci-e2e-alternative.conf');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('keepalived-ready')).toBeVisible();
		await page.getByTestId('keepalived-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect.poll(sample, { timeout: slow(25000) }).toBe('MASTER');
		expect(ssh('ip -4 address show dev nuci-kalt-a\n')).toContain('198.18.244.9/32');
		expect(ssh('readlink /tmp/keepalived.conf\n').trim()).toBe(
			'/etc/keepalived/nuci-e2e-alternative.conf',
		);
		await tab(page, 'Status');
		await expect(page.getByTestId('keepalived-instance-NuCI_Alt')).toContainText('Master');
		ssh(`rm '${home}/healthy'\n`);
		await expect.poll(sample, { timeout: slow(15000) }).toBe('FAULT');
		expect(ssh('ip -4 address show dev nuci-kalt-a\n')).not.toContain('198.18.244.9/32');
		ssh(`touch '${home}/healthy'\n`);
		await expect.poll(sample, { timeout: slow(25000) }).toBe('MASTER');
		expect(ssh('ip -4 address show dev nuci-kalt-a\n')).toContain('198.18.244.9/32');
	} finally {
		await rpc.client.call('nuci.keepalived', 'service', { action: 'stop' }).catch(() => {});
		await expect.poll(async () => (await status()).job.running).toBe(false);
		await expect.poll(async () => (await status()).running).toBe(false);
		ssh(`set -e
ip link del nuci-kalt-a 2>/dev/null || true
if test -f '${home}/config'; then cp -p '${home}/config' /etc/config/keepalived; fi
rm -f /etc/keepalived/nuci-e2e-alternative.conf /etc/keepalived/scripts/nuci-e2e-check.sh
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'keepalived',
	route: 'services/keepalived',
	username: 'nucivkeepal',
	ready: 'keepalived-ready',
	readonlyControls: [
		'keepalived-start',
		'keepalived-stop',
		'keepalived-restart',
		'keepalived-reload',
		'keepalived-enable',
		'keepalived-disable',
	],
	control: { object: 'nuci.keepalived', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{
			object: 'nuci.keepalived',
			method: 'file_get',
			args: { kind: 'key', name: 'nuci-e2e-key' },
		},
		{
			object: 'nuci.keepalived',
			method: 'file_set',
			args: { kind: 'notification', name: '', text: '# denied', revision: 'absent' },
		},
	],
	config: { name: 'keepalived', section: 'globals', option: 'enabled', value: '1' },
});
