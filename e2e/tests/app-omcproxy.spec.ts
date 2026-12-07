// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-omcproxy/src/api';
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

test('omcproxy: staged proxy instances, live procd active rules and service/boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.omcproxy', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-omcproxy-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('omcproxy-ready')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/omcproxy '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
uci set omcproxy.@proxy[0].nuci_unknown='preserved'
uci commit omcproxy
`);

		await login(page, 'services/omcproxy');
		await expect(page.getByTestId('omcproxy-ready')).toBeVisible();

		// Add a site-local proxy instance and apply.
		await page.getByTestId('omcproxy-scope').selectOption('site');
		await page.getByTestId('omcproxy-uplink').selectOption('wan');
		await page.getByTestId('omcproxy-downlink').fill('lan');
		await page.getByTestId('omcproxy-add').click();
		await expect(page.getByTestId('omcproxy-table')).toContainText('Site-local');

		await apply();

		// Restart omcproxy and verify active proxy rules include scope=site.
		await page.getByTestId('omcproxy-restart').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('omcproxy-active')).toContainText('scope=site', {
			timeout: slow(20000),
		});

		const check = await ssh(`set -eu
[ "$(uci get omcproxy.@proxy[0].nuci_unknown)" = "preserved" ]
uci show omcproxy | grep -q "scope='site'"
echo "OMCPROXY_OK"
`);
		expect(check).toContain('OMCPROXY_OK');

		// Boot enable/disable and stop controls.
		await page.getByTestId('omcproxy-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(false);
		await page.getByTestId('omcproxy-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(true);
		await page.getByTestId('omcproxy-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/omcproxy stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/omcproxy; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/omcproxy ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/omcproxy start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'omcproxy',
	route: 'services/omcproxy',
	username: 'nuciomcproxyview',
	ready: 'omcproxy-ready',
	control: { object: 'nuci.omcproxy', method: 'service', args: { action: 'restart' } },
	config: { name: 'omcproxy', section: '@proxy[0]', option: 'scope', value: 'site' },
});
