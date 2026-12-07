// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-qos/src/api';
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

test('QoS: staged interface speeds, classification rules, live qos-start qdiscs and boot/service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.qos', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-qos-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('qos-ready')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/qos '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
qos-stop >/dev/null 2>&1 || true
uci set qos.wan.nuci_unknown='preserved'
uci commit qos
`);

		await login(page, 'network/qos');
		await expect(page.getByTestId('qos-ready')).toBeVisible();

		await page.getByTestId('qos-iface-wan-enabled').check();
		await page.getByTestId('qos-iface-wan-down').fill('50000');
		await page.getByTestId('qos-iface-wan-up').fill('10000');

		await page.getByTestId('qos-rule-target').selectOption('Express');
		await page.getByTestId('qos-rule-proto').fill('udp');
		await page.getByTestId('qos-rule-ports').fill('51820');
		await page.getByTestId('qos-rule-comment').fill('WireGuard');
		await page.getByTestId('qos-rule-add').click();
		await expect(page.getByTestId('qos-rules-table')).toContainText('WireGuard');

		await apply();

		await page.getByTestId('qos-start').click();
		await waitJob();

		const check = await ssh(`set -eu
[ "$(uci get qos.wan.nuci_unknown)" = "preserved" ]
[ "$(uci get qos.wan.enabled)" = "1" ]
[ "$(uci get qos.wan.download)" = "50000" ]
[ "$(uci get qos.wan.upload)" = "10000" ]
uci show qos | grep -q "comment='WireGuard'"
echo "QOS_OK"
`);
		expect(check).toContain('QOS_OK');

		await page.getByTestId('qos-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(false);
		await page.getByTestId('qos-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(true);
		await page.getByTestId('qos-stop').click();
		await waitJob();
	} finally {
		await ssh(`set -eu
qos-stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/qos; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/qos ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'qos',
	route: 'network/qos',
	username: 'nuciqosview',
	ready: 'qos-ready',
	control: { object: 'nuci.qos', method: 'service', args: { action: 'reload' } },
	config: { name: 'qos', section: 'wan', option: 'upload', value: '256' },
});
