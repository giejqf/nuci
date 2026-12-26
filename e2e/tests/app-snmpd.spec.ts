// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { SnmpdStatus } from '../../apps/nuci-app-snmpd/src/api';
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

test('SNMPd: staged system/port settings, live SNMPv2c UDP GET sysName.0 response and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<SnmpdStatus>('nuci.snmpd', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-snmpd-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc ?? 0).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('snmpd-start')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/snmpd '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/snmpd stop >/dev/null 2>&1 || true
uci set snmpd.general.nuci_unknown='preserved'
uci commit snmpd
`);

		await login(page, 'services/snmpd');
		await expect(page.getByTestId('snmpd-sysname')).toBeVisible();

		await page.getByTestId('snmpd-ip-protocol').selectOption('ipv4');
		await page.getByTestId('snmpd-port').fill('1161');
		await page.getByTestId('snmpd-sysname').fill('NuCI-SNMP-Lab');
		await page.getByTestId('snmpd-syscontact').fill('ops@nuci.test');
		await page.getByTestId('snmpd-syslocation').fill('QEMU-Rack-1');

		await apply();

		const uciDump = await ssh('uci show snmpd');
		expect(uciDump).toContain("snmpd.general.nuci_unknown='preserved'");
		expect(uciDump).toContain("agentaddress='UDP:1161'");
		expect(uciDump).toContain("sysName='NuCI-SNMP-Lab'");

		await page.getByTestId('snmpd-start').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(true);

		// Ask the daemon itself, on the new port and with the stock community.
		const snmpReply = await ssh(`set -eu
command -v snmpget >/dev/null || apk add snmp-utils >/dev/null 2>&1
for i in 1 2 3 4 5; do
	MIBS= snmpget -v2c -c public -t 2 -r 1 -Ovq 127.0.0.1:1161 1.3.6.1.2.1.1.5.0 2>&1 && exit 0
	sleep 1
done
exit 1`);
		expect(snmpReply).toContain('NuCI-SNMP-Lab');

		// A read-only community for one network, added in its dialog: invalid input stays there.
		await page.getByRole('tab', { name: 'Communities' }).click();
		await page.getByTestId('snmpd-host-add').click();
		await page.getByTestId('snmpd-host-name').fill('127.0.0.1 -V all');
		await page.getByTestId('snmpd-community').fill('nuci-e2e-synthetic');
		await page.getByTestId('snmpd-host-done').click();
		await expect(page.getByTestId('snmpd-host-editor')).toBeVisible();
		await page.getByTestId('snmpd-host-name').fill('127.0.0.1');
		await page.getByTestId('snmpd-host-done').click();
		await expect(page.getByTestId('snmpd-host-editor')).toBeHidden();
		await expect(page.getByTestId('snmpd-host')).not.toContainText('nuci-e2e-synthetic');
		await apply();
		const ask = () =>
			ssh(
				'MIBS= snmpget -v2c -c nuci-e2e-synthetic -t 1 -r 0 -Ovq 127.0.0.1:1161 1.3.6.1.2.1.1.5.0 2>&1 || true',
			);
		// The running daemon takes the change over, and forgets a deleted community.
		await expect.poll(ask, { timeout: slow(30000) }).toContain('NuCI-SNMP-Lab');
		await page
			.getByTestId('snmpd-host')
			.getByRole('button', { name: 'Delete 127.0.0.1' })
			.click();
		await apply();
		await expect.poll(ask, { timeout: slow(30000) }).toContain('No Response');
		await expect.poll(async () => (await status()).running).toBe(true);

		// Boot toggle & stop
		const bootBtn = page.getByTestId(initial.enabled ? 'snmpd-disable' : 'snmpd-enable');
		await bootBtn.click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(!initial.enabled);

		await page.getByTestId('snmpd-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/snmpd stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/snmpd; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/snmpd ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/snmpd start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'snmpd',
	route: 'services/snmpd',
	username: 'nucisnmpview',
	ready: 'snmpd-running',
	control: { object: 'nuci.snmpd', method: 'service', args: { action: 'restart' } },
	config: {
		name: 'snmpd',
		section: '@system[0]',
		option: 'sysName',
		value: 'Denied',
	},
});
