// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-privoxy/src/api';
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

test('Privoxy: staged config, real HTTP proxy status request on 127.0.0.1:8118, live log viewer and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.privoxy', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-privoxy-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('privoxy-ready')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/privoxy '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/privoxy stop >/dev/null 2>&1 || true
uci set privoxy.system='system'
uci set privoxy.system.nuci_unknown='preserved'
uci commit privoxy
`);

		await login(page, 'services/privoxy');
		await expect(page.getByTestId('privoxy-ready')).toBeVisible();

		// Add loopback listen address and loopback permit_access, adjust buffer_limit.
		const listenInput = page.locator('[data-testid="privoxy-listen"] input').last();
		await listenInput.fill('127.0.0.1:8118');
		await page.locator('[data-testid="privoxy-listen"] button').last().click();

		const permitInput = page.locator('[data-testid="privoxy-permit"] input').last();
		await permitInput.fill('127.0.0.1');
		await page.locator('[data-testid="privoxy-permit"] button').last().click();

		await page.getByTestId('privoxy-buffer').fill('2048');

		await apply();

		await page.getByTestId('privoxy-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('privoxy-running')).toContainText('Running');

		// Issue a real HTTP request through Privoxy 4.0.0 on 127.0.0.1:8118 to its built-in CGI status page.
		const resp = await ssh(`set -eu
[ "$(uci get privoxy.system.nuci_unknown)" = "preserved" ]
grep -q 'buffer-limit.*2048' /var/etc/privoxy.conf
n=0
while [ "$n" -lt 15 ]; do
	if netstat -tlnp 2>/dev/null | grep -q '127.0.0.1:8118'; then
		break
	fi
	n=$((n + 1))
	sleep 1
done
out="$(printf 'GET http://config.privoxy.org/show-status HTTP/1.0\r\nHost: config.privoxy.org\r\n\r\n' | nc 127.0.0.1 8118)"
printf '%s\n' "$out" | grep -q '200 OK'
printf '%s\n' "$out" | grep -q 'Privoxy'
echo "PRIVOXY_HTTP_OK"
`);
		expect(resp).toContain('PRIVOXY_HTTP_OK');

		// Logs tab displays bounded entries from /var/log/privoxy.log.
		await page.getByRole('tab', { name: 'Logs', exact: true }).click();
		await page.getByTestId('privoxy-log-refresh').click();
		await expect(page.getByTestId('privoxy-log-output')).toContainText('Privoxy', {
			timeout: slow(15000),
		});

		// Boot enable/disable and stop controls.
		await page.getByTestId('privoxy-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(false);
		await page.getByTestId('privoxy-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(true);
		await page.getByTestId('privoxy-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/privoxy stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/privoxy; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/privoxy ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/privoxy start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'privoxy',
	route: 'services/privoxy',
	username: 'nuciprivoxyview',
	ready: 'privoxy-ready',
	control: { object: 'nuci.privoxy', method: 'service', args: { action: 'restart' } },
	config: { name: 'privoxy', section: 'privoxy', option: 'buffer_limit', value: '4096' },
});
