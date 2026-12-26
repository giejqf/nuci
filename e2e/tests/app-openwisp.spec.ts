// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-openwisp/src/api';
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

test('OpenWISP: staged controller settings, masked credentials, running agent and service/boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.openwisp', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-openwisp-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/openwisp '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/openwisp-config stop >/dev/null 2>&1 || true
uci set openwisp.http.nuci_unknown='preserved'
uci commit openwisp
`);

		await login(page, 'services/openwisp');
		// Without a controller the agent would exit at once.
		await expect(page.getByTestId('openwisp-missing')).toContainText('address');
		await expect(page.getByTestId('openwisp-start')).toBeDisabled();

		await page.getByTestId('openwisp-url').fill('http://127.0.0.1:18999');
		await page.getByTestId('openwisp-secret').fill('nuci-shared-secret-token');
		await page.getByTestId('openwisp-verify-ssl').uncheck();

		await page.getByRole('tab', { name: 'Device', exact: true }).click();
		const tag = page.getByTestId('openwisp-tags').getByRole('textbox').last();
		await tag.fill('lab-node');
		await tag.press('Enter');

		await page.getByRole('tab', { name: 'Updates', exact: true }).click();
		await page.getByTestId('openwisp-interval').fill('180');
		await expect(page.getByTestId('openwisp-management-interval')).toHaveAttribute(
			'placeholder',
			'15',
		);
		await page.getByTestId('openwisp-test-retries').fill('7');

		await apply();

		// Start agent and confirm procd reports it running without leaking shared_secret in status RPC.
		await expect(page.getByTestId('openwisp-missing')).toHaveCount(0);
		await page.getByTestId('openwisp-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('openwisp-running')).toContainText('Running');

		const st = await status();
		expect(JSON.stringify(st)).not.toContain('nuci-shared-secret-token');

		const check = await ssh(`set -eu
[ "$(uci get openwisp.http.nuci_unknown)" = "preserved" ]
[ "$(uci get openwisp.http.url)" = "http://127.0.0.1:18999" ]
[ "$(uci get openwisp.http.interval)" = "180" ]
uci show openwisp.http.tags | grep -q 'lab-node'
ubus call service list '{"name":"openwisp-config"}' | grep -A1 -e '--test-retries' | grep -q '"7"'
echo "OPENWISP_OK"
`);
		expect(check).toContain('OPENWISP_OK');

		// Boot enable/disable and stop controls.
		for (const enabled of [!initial.enabled, initial.enabled]) {
			await page.getByTestId(enabled ? 'openwisp-enable' : 'openwisp-disable').click();
			await waitJob();
			await expect.poll(async () => (await status()).enabled).toBe(enabled);
		}
		await page.getByTestId('openwisp-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/openwisp-config stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/openwisp; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/openwisp-config ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/openwisp-config start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'openwisp',
	route: 'services/openwisp',
	username: 'nuciopenwispview',
	ready: 'openwisp-running',
	control: { object: 'nuci.openwisp', method: 'service', args: { action: 'restart' } },
	config: { name: 'openwisp', section: 'http', option: 'interval', value: '120' },
});
