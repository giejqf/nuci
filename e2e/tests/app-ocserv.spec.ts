// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-ocserv/src/api';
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

test('OpenConnect VPN: staged settings, hashed ocpasswd user, live ocserv listener, CA cert, template editor and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.ocserv', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-ocserv-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('ocserv-running')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/ocserv '${home}/config'
cp -p /etc/ocserv/ocserv.conf.template '${home}/template'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
uci set ocserv.config.nuci_unknown='preserved'
uci commit ocserv
`);

		await login(page, 'services/ocserv');
		await expect(page.getByTestId('ocserv-running')).toBeVisible();

		// Stage general settings, DNS server, and route.
		await page.getByTestId('ocserv-port').fill('4444');
		await page.getByTestId('ocserv-max-clients').fill('12');
		await page.getByTestId('ocserv-dpd').fill('90');
		await page.getByRole('tab', { name: 'Addresses and routes', exact: true }).click();
		await page.getByTestId('ocserv-ipaddr').fill('192.168.120.0');
		await page.getByTestId('ocserv-netmask').fill('255.0.255.0');
		await expect(page.getByText('Enter a netmask such as 255.255.255.0.')).toBeVisible();
		await page.getByTestId('ocserv-netmask').fill('255.255.255.0');
		await page.getByTestId('ocserv-dns-add').click();
		await page.getByTestId('ocserv-dns-ip').fill('1.1.1.1');
		await page.getByTestId('ocserv-dns-done').click();
		await expect(page.getByTestId('ocserv-dns')).toContainText('1.1.1.1');

		await page.getByTestId('ocserv-routes-add').click();
		await page.getByTestId('ocserv-route-ip').fill('10.10.0.0');
		await page.getByTestId('ocserv-route-mask').fill('255.255.0.0');
		await page.getByTestId('ocserv-routes-done').click();
		await expect(page.getByTestId('ocserv-routes')).toContainText('10.10.0.0');

		// Add a user whose plaintext password is hashed via ocpasswd RPC before staging.
		await page.getByRole('tab', { name: 'Accounts and sessions', exact: true }).click();
		await page.getByTestId('ocserv-users-add').click();
		await page.getByTestId('ocserv-user-name').fill('-alice');
		await page.getByTestId('ocserv-user-group').fill('staff');
		await page.getByTestId('ocserv-user-password').fill('s3cr3t-ocserv-pw');
		await page.getByTestId('ocserv-users-done').click();
		await expect(page.getByTestId('ocserv-users-editor').getByRole('alert')).toBeVisible();
		await page.getByTestId('ocserv-user-name').fill('alice');
		await page.getByTestId('ocserv-users-done').click();
		const account = page.getByTestId('ocserv-users').locator('tr', { hasText: 'alice' });
		await expect(account).toContainText('staff');
		await expect(account).toContainText('Set');

		await apply();

		// Restart ocserv to regenerate /var/etc/ocserv.conf and /var/etc/ocpasswd on port 4444.
		await page.getByTestId('ocserv-restart').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('ocserv-running')).toContainText('Running');
		await expect(page.getByTestId('ocserv-sessions')).toContainText('Active sessions: 0');

		// Verify generated config, hashed ocpasswd, preserved unknown option, and live listener on 4444.
		const verify = await ssh(`set -eu
[ "$(uci get ocserv.config.nuci_unknown)" = "preserved" ]
grep -q '^tcp-port = 4444$' /var/etc/ocserv.conf
grep -q '^max-clients = 12$' /var/etc/ocserv.conf
grep -q '^ipv4-network = 192.168.120.0$' /var/etc/ocserv.conf
grep -q '^dns = 1.1.1.1$' /var/etc/ocserv.conf
grep -q '^route = 10.10.0.0/255.255.0.0$' /var/etc/ocserv.conf
grep -qE '^alice:staff:\\$[0-9a-zA-Z]+\\$' /var/etc/ocpasswd
! grep -q 's3cr3t-ocserv-pw' /var/etc/ocpasswd
! grep -q 's3cr3t-ocserv-pw' /etc/config/ocserv
ls -l /var/etc/ocpasswd | grep -q '^-rw-------'
n=0
while [ "$n" -lt 15 ]; do
	if netstat -tlnp 2>/dev/null | grep -q ':4444 '; then
		echo "LISTEN_OK"
		exit 0
	fi
	n=$((n + 1))
	sleep 1
done
echo "LISTEN_FAILED" >&2
exit 1
`);
		expect(verify).toContain('LISTEN_OK');

		// CA Certificate tab shows public PEM.
		await page.getByRole('tab', { name: 'CA certificate', exact: true }).click();
		await expect(page.getByTestId('ocserv-ca-pem')).toContainText(
			'-----BEGIN CERTIFICATE-----',
		);

		// Template tab loads, saves, and preserves mode 600.
		await page.getByRole('tab', { name: 'Template', exact: true }).click();
		const editor = page.getByTestId('ocserv-template-editor');
		await expect(editor).toHaveValue(/tcp-port = \|PORT\|/);
		const beforeTmpl = await editor.inputValue();
		await editor.fill(beforeTmpl + '\n# nuci-e2e-marker\n');
		await page.getByTestId('ocserv-template-save').click();
		await expect(editor).toHaveValue(/# nuci-e2e-marker/);

		const tmplCheck = await ssh(`set -eu
grep -q '^# nuci-e2e-marker$' /etc/ocserv/ocserv.conf.template
ls -l /etc/ocserv/ocserv.conf.template | grep -q '^-rw-------'
echo "TMPL_OK"
`);
		expect(tmplCheck).toContain('TMPL_OK');

		// A reload reaches the running server without restarting it.
		const pid = (await status()).pid;
		await page.getByTestId('ocserv-reload').click();
		await waitJob();
		expect((await status()).pid).toBe(pid);
		await ssh('logread -e ocserv | tail -n 5 | grep -q "main: reloading configuration"');

		// Boot enable/disable and stop controls.
		await page.getByTestId('ocserv-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(false);
		await page.getByTestId('ocserv-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(true);
		await page.getByTestId('ocserv-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/ocserv stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/ocserv; fi
if [ -f '${home}/template' ]; then cp -p '${home}/template' /etc/ocserv/ocserv.conf.template; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/ocserv ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/ocserv start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'ocserv',
	route: 'services/ocserv',
	username: 'nuciocservview',
	ready: 'ocserv-running',
	control: { object: 'nuci.ocserv', method: 'service', args: { action: 'restart' } },
	config: { name: 'ocserv', section: 'config', option: 'dpd', value: '120' },
});
