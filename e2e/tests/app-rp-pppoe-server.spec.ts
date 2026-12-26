// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { PppoeStatus } from '../../apps/nuci-app-rp-pppoe-server/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
const execFileAsync = promisify(execFile);

async function ssh(script: string): Promise<string> {
	const child = execFileAsync(
		'bash',
		[
			'-c',
			`. tools/qemu/common.sh\nNUCI_SSH_PORT=${Number(process.env.NUCI_SSH_PORT ?? 2222)}\nlab_ssh 'sh -s'`,
		],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			encoding: 'utf8',
			timeout: 45000,
		},
	);
	child.child.stdin?.end(script);
	const { stdout } = await child;
	return stdout;
}

test('RP PPPoE Server: staged server entries, live pppoe-server daemons start/stop and boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<PppoeStatus>('nuci.rp-pppoe-server', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-pppoe-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job?.running ?? false, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job?.rc ?? 0).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/pppoe '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/pppoe-server stop >/dev/null 2>&1 || true
cp /dev/null /etc/config/pppoe
uci -q batch <<'X'
add pppoe pppoe_server
set pppoe.@pppoe_server[0].interface='wan'
set pppoe.@pppoe_server[0].nuci_unknown='preserved'
commit pppoe
X
`);

		await login(page, 'services/rp-pppoe-server');
		// The init script would start this one without its session limit and fail.
		await expect(page.getByTestId('pppoe-incomplete')).toBeVisible();

		// Add a server on lan; a name with a space must not reach the daemon's argv
		await page.getByTestId('pppoe-servers-add').click();
		const editor = page.getByTestId('pppoe-servers-editor');
		await editor.getByTestId('pppoe-iface').selectOption('lan');
		await editor.getByTestId('pppoe-ac').fill('NuCI AC');
		await editor.getByTestId('pppoe-ac').blur();
		await page.getByTestId('pppoe-servers-done').click();
		await expect(editor).toBeVisible();
		await editor.getByTestId('pppoe-ac').fill('NuCI-AC');
		await editor.getByTestId('pppoe-localip').fill('10.10.0.1');
		await editor.getByTestId('pppoe-remoteip').fill('10.10.0.10');
		const services = editor.getByTestId('pppoe-services').getByRole('textbox').last();
		await services.fill('fiber-lan');
		await services.press('Enter');
		await editor.getByTestId('pppoe-mss').fill('1412');
		await editor.getByTestId('pppoe-random').click();
		await page.getByTestId('pppoe-servers-done').click();
		await expect(editor).toBeHidden();

		// Complete the first one, too
		await page.getByRole('button', { name: 'Edit wan' }).click();
		await editor.getByTestId('pppoe-maxsessions').fill('128');
		await editor.getByTestId('pppoe-optionsfile').fill('/etc/ppp/pppoe-server-options');
		await page.getByTestId('pppoe-servers-done').click();
		await expect(page.getByTestId('pppoe-incomplete')).toHaveCount(0);

		await apply();

		const uciDump = await ssh('uci show pppoe');
		expect(uciDump).toContain("interface='lan'");
		expect(uciDump).toContain("ac_name='NuCI-AC'");
		expect(uciDump).toContain("localip='10.10.0.1'");
		expect(uciDump).toContain("service_name='fiber-lan'");
		expect(uciDump).toContain("mss='1412'");
		expect(uciDump).toContain("maxsessions='128'");
		expect(uciDump).toContain("nuci_unknown='preserved'");

		// Start real pppoe-server daemon and verify live process + argv on br-lan
		await page.getByTestId('pppoe-start').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(true);

		await expect.poll(async () => (await status()).instances).toBe(2);
		const psOut = await ssh(
			"for p in $(pidof pppoe-server); do tr '\\0' ' ' < /proc/$p/cmdline; echo; done",
		);
		expect(psOut).toContain('-C NuCI-AC');
		expect(psOut).toContain('-S fiber-lan');
		expect(psOut).toContain(
			'-L 10.10.0.1 -R 10.10.0.10 -N 64 -O /etc/ppp/pppoe-server-options',
		);
		expect(psOut).toContain('-m 1412');
		expect(psOut).toContain('-N 128 -O /etc/ppp/pppoe-server-options -r');

		// Boot toggle & stop
		const bootBtn = page.getByTestId(initial.enabled ? 'pppoe-disable' : 'pppoe-enable');
		await bootBtn.click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(!initial.enabled);

		await page.getByTestId('pppoe-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/pppoe-server stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/pppoe; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/pppoe-server ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/pppoe-server start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'rp-pppoe-server',
	route: 'services/rp-pppoe-server',
	username: 'nucipppoeview',
	ready: 'pppoe-running',
	control: {
		object: 'nuci.rp-pppoe-server',
		method: 'service',
		args: { action: 'restart' },
	},
	config: {
		name: 'pppoe',
		section: '@pppoe_server[0]',
		option: 'maxsessions',
		value: '32',
	},
});
