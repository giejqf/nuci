// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status, Keys, Custom } from '../../apps/nuci-app-fwknopd/src/api';
import { settled } from '../lib/a11y';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { stopService } from '../lib/service';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
function ssh(script: string) {
	return execFileSync('bash', ['-c', ". tools/qemu/common.sh\nlab_ssh 'sh -s'"], {
		cwd: fileURLToPath(new URL('../..', import.meta.url)),
		input: script,
		encoding: 'utf8',
		timeout: 30000,
	});
}
function quote(v: string) {
	return "'" + v.replaceAll("'", "'\"'\"'") + "'";
}
test('fwknopd: staged keys, QR export, real SPA access/expiry, key rotation and bounded raw includes', async ({
	page,
}) => {
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.fwknopd', 'status'),
		initial = await status();
	await stopService(rpc, 'nuci.fwknopd');
	// Drops the stock reload trigger that a fresh installation registers: from here an apply
	// must leave the stopped service alone.
	ssh('/etc/init.d/fwknopd stop 2>/dev/null\n/etc/init.d/fwknopd disable\n');
	// The client that sends the packets.
	ssh('command -v fwknop >/dev/null || { apk update && apk add fwknop; } >/dev/null 2>&1\n');
	const home = '/tmp/nuci-e2e-fwknopd-' + Date.now();
	async function apply() {
		const start = Date.now();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect(Date.now() - start).toBeGreaterThanOrEqual(10000);
		await expect(page.getByTestId('fwknopd-running')).toBeVisible();
	}
	async function run(action: string) {
		await rpc.client.call('nuci.fwknopd', 'service', { action });
		await expect.poll(async () => (await status()).job.running).toBe(false);
	}
	const fetchCanary = () =>
		ssh(
			`if uclient-fetch -T 1 -O '${home}/response' http://127.0.0.1:48321/index.html >/dev/null 2>&1; then cat '${home}/response'; else printf blocked; fi\n`,
		).trim();
	function profile(name: string, keys: Keys) {
		ssh(
			`umask 077\nprintf '%s\\n' '[test]' ${quote('KEY_BASE64 ' + keys.KEY_BASE64)} ${quote('HMAC_KEY_BASE64 ' + keys.HMAC_KEY_BASE64)} > '${home}/${name}'\n`,
		);
	}
	function send(name: string, port = 48321) {
		ssh(
			`fwknop --rc-file '${home}/${name}' -n test --no-save-args --no-home-dir -E '${home}/args' --use-hmac -D 127.0.0.1 -a 127.0.0.1 -A tcp/${port} -f 3 > '${home}/client.log' 2>&1\n`,
		);
	}
	async function keys() {
		const rows = await rpc.uci.getAll('fwknopd'),
			access = Object.values(rows).find((s) => s['.type'] === 'access')!;
		return {
			KEY_BASE64: String(access.KEY_BASE64),
			HMAC_KEY_BASE64: String(access.HMAC_KEY_BASE64),
		};
	}
	async function edit() {
		await page
			.getByTestId('fwknopd-stanzas')
			.getByRole('button', { name: 'Edit ANY', exact: true })
			.click();
		await expect(page.getByRole('dialog')).toBeVisible();
	}
	async function done() {
		await page.getByTestId('fwknopd-stanzas-done').click();
		await expect(page.getByRole('dialog')).toBeHidden();
	}
	try {
		ssh(`set -e\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/fwknopd '${home}/original-config'\ncp -p /etc/fwknop/access.conf '${home}/original-access'\ncp -p /etc/fwknop/fwknopd.conf '${home}/original-native'\nif test -d /var/etc/fwknop; then cp -Rp /var/etc/fwknop '${home}/original-generated'; else : > '${home}/generated-absent'; fi\nif test -d /var/run/fwknop; then cp -Rp /var/run/fwknop '${home}/original-state'; else : > '${home}/state-absent'; fi\nfor config in system network firewall uhttpd; do test ! -f "/etc/config/$config" || sha256sum "/etc/config/$config"; done > '${home}/core.sha'\ncat > /etc/config/fwknopd <<'CONFIG'
config global main
 option uci_enabled '0'
config network link
config config server
 option ENABLE_IPT_FORWARDING 'N'
 option ENABLE_NAT_DNS 'N'
 option IPT_INPUT_ACCESS 'ACCEPT, filter, INPUT, 1, NUCI_FWKNOP_E2E, 1'
config access test
 option SOURCE 'ANY'
 option KEY '__CHANGEME__'
 option HMAC_KEY '__CHANGEME__'
 option REQUIRE_SOURCE_ADDRESS 'Y'
CONFIG
printf 'nuci-fwknop-canary' > '${home}/index.html'\nchmod 644 '${home}/index.html'\n/sbin/start-stop-daemon -S -b -m -p '${home}/http.pid' -x /usr/sbin/uhttpd -- -f -p 127.0.0.1:48321 -I index.html -h '${home}'\n`);
		const before = await rpc.uci.getAll('fwknopd');
		await login(page, 'services/fwknopd');
		await expect(page.getByTestId('fwknopd-running')).toBeVisible();
		await expect.poll(fetchCanary).toBe('nuci-fwknop-canary');
		ssh(
			'iptables -I INPUT 1 -s 127.0.0.1 -p tcp --dport 48321 -m comment --comment nuci-fwknop-e2e -j DROP\n',
		);
		expect(fetchCanary()).toBe('blocked');
		await page.getByTestId('fwknopd-managed').check();
		await page.getByTestId('fwknopd-interface').fill('lo');
		await edit();
		await page.getByTestId('fwknopd-genkey').click();
		await expect(page.getByTestId('fwknopd-key')).toHaveValue(/^[A-Za-z0-9+/]{43}=$/);
		await expect(page.getByTestId('fwknopd-hmac')).toHaveValue(/^[A-Za-z0-9+/]{86}==$/);
		await page.getByTestId('fwknopd-open-ports').fill('tcp/48321');
		await page.getByTestId('fwknopd-timeout').fill('3');
		await page.getByTestId('fwknopd-qr').click();
		await expect(page.getByTestId('fwknopd-qr-image')).toBeVisible();
		expect(
			await page
				.getByTestId('fwknopd-qr-image')
				.evaluate((e) => (e as HTMLImageElement).naturalWidth),
		).toBeGreaterThan(0);
		await settled(page);
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await done();
		expect(await rpc.uci.getAll('fwknopd')).toEqual(before);
		await apply();
		expect((await status()).running).toBe(false);
		expect((await status()).issues).toEqual([]);
		const first = await keys();
		profile('first', first);
		profile('wrong', { ...first, HMAC_KEY_BASE64: Buffer.alloc(64, 5).toString('base64') });
		await page.getByTestId('fwknopd-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		send('wrong');
		expect(fetchCanary()).toBe('blocked');
		send('first');
		await expect.poll(fetchCanary).toBe('nuci-fwknop-canary');
		expect(ssh('iptables -S NUCI_FWKNOP_E2E\n')).toContain('--dport 48321');
		await expect.poll(fetchCanary, { timeout: slow(15000) }).toBe('blocked');
		send('first', 48322);
		expect(ssh('iptables -S NUCI_FWKNOP_E2E\n')).not.toContain('--dport 48322');
		await edit();
		await page.getByTestId('fwknopd-genkey').click();
		await done();
		await apply();
		const second = await keys();
		expect(second.KEY_BASE64).not.toBe(first.KEY_BASE64);
		expect((await status()).running).toBe(true);
		profile('second', second);
		send('first');
		expect(fetchCanary()).toBe('blocked');
		send('second');
		await expect.poll(fetchCanary).toBe('nuci-fwknop-canary');
		await expect.poll(fetchCanary, { timeout: slow(15000) }).toBe('blocked');
		await page.getByTestId('fwknopd-enable').click();
		await expect.poll(async () => (await status()).boot).toBe(true);
		await page.getByTestId('fwknopd-disable').click();
		await expect.poll(async () => (await status()).boot).toBe(false);
		// Raw-file projection reuses included key files and ignores an escaping symlink.
		ssh(
			`set -e\nmkdir -m 700 /etc/fwknop/nuci-e2e-includes\nln -s /etc/config /etc/fwknop/nuci-e2e-includes/escape\nprintf '%s\\n' ${quote('KEY_BASE64 ' + second.KEY_BASE64)} ${quote('HMAC_KEY_BASE64 ' + second.HMAC_KEY_BASE64)} > /etc/fwknop/nuci-e2e-includes/keys\nprintf 'SOURCE 192.0.2.1\\n%%include_keys /etc/fwknop/nuci-e2e-includes/keys\\nSOURCE 198.51.100.1\\n%%include_keys /etc/fwknop/nuci-e2e-includes/keys\\n%%include /etc/fwknop/nuci-e2e-includes/escape/network\\n' > /etc/fwknop/access.conf\n`,
		);
		const custom = await rpc.client.call<Custom>('nuci.fwknopd', 'custom');
		expect(custom.stanzas).toHaveLength(2);
		expect(custom.warnings).toBe(1);
		expect(custom.stanzas[1]!.HMAC_KEY_BASE64).toBe(second.HMAC_KEY_BASE64);
		await page.getByTestId('fwknopd-custom').click();
		await expect(page.getByText('192.0.2.1', { exact: true })).toBeVisible();
		await run('stop');
		// The init script returns before the daemon has ended.
		await expect.poll(async () => (await status()).running).toBe(false);
		await edit();
		await page.getByTestId('fwknopd-timeout').fill('4');
		await done();
		// The first entry that fits decides, and fwknopd wants the global section in front.
		await page.getByTestId('fwknopd-stanzas-add').click();
		await page.getByTestId('fwknopd-source').fill('192.0.2.7');
		await page.getByTestId('fwknopd-genkey').click();
		await expect(page.getByTestId('fwknopd-hmac')).toHaveValue(/^[A-Za-z0-9+/]{86}==$/);
		await done();
		await apply();
		await page.getByRole('button', { name: 'Move 192.0.2.7 up' }).click();
		await apply();
		expect(ssh('uci show fwknopd | head -n 1\nuci get fwknopd.@access[0].SOURCE\n')).toBe(
			'fwknopd.main=global\n192.0.2.7\n',
		);
		expect((await status()).issues).toEqual([]);
		expect((await status()).running).toBe(false);
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		await run('stop').catch(() => {});
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		ssh(
			`set -e\n/sbin/start-stop-daemon -K -p '${home}/http.pid' -x /usr/sbin/uhttpd 2>/dev/null || true\niptables -D INPUT -s 127.0.0.1 -p tcp --dport 48321 -m comment --comment nuci-fwknop-e2e -j DROP 2>/dev/null || true\niptables -D INPUT -j NUCI_FWKNOP_E2E 2>/dev/null || true\niptables -F NUCI_FWKNOP_E2E 2>/dev/null || true\niptables -X NUCI_FWKNOP_E2E 2>/dev/null || true\nif test -f '${home}/original-config'; then cp -p '${home}/original-config' /etc/config/fwknopd; cp -p '${home}/original-access' /etc/fwknop/access.conf; cp -p '${home}/original-native' /etc/fwknop/fwknopd.conf; fi\nrm -rf /etc/fwknop/nuci-e2e-includes\nif test -f '${home}/generated-absent'; then rm -rf /var/etc/fwknop; elif test -d '${home}/original-generated'; then rm -rf /var/etc/fwknop; cp -Rp '${home}/original-generated' /var/etc/fwknop; fi\nif test -f '${home}/state-absent'; then rm -rf /var/run/fwknop; elif test -d '${home}/original-state'; then rm -rf /var/run/fwknop; cp -Rp '${home}/original-state' /var/run/fwknop; fi\nrm -rf '${home}'\n`,
		);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'fwknopd',
	route: 'services/fwknopd',
	username: 'nucivfwknop',
	ready: 'fwknopd-running',
	readonlyControls: [
		'fwknopd-start',
		'fwknopd-stop',
		'fwknopd-enable',
		'fwknopd-disable',
		'fwknopd-managed',
		'fwknopd-initialize',
	],
	control: { object: 'nuci.fwknopd', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{ object: 'nuci.fwknopd', method: 'genkey', args: {} },
		// Both read secret keys from files that only root can open.
		{ object: 'nuci.fwknopd', method: 'custom', args: {} },
		{
			object: 'nuci.fwknopd',
			method: 'qr',
			args: { key_kind: 'KEY', key: 'x', hmac_kind: 'HMAC_KEY', hmac: 'y' },
		},
	],
	config: { name: 'fwknopd', section: 'main', option: 'uci_enabled', value: '1' },
});
