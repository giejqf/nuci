// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-nut/src/api';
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

test('NUT: staged dummy-ups driver, upsd, upsmon, CGI host, live upsc telemetry and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.nut', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-nut-' + Date.now();
	const devFile = '/etc/nut/nuci-e2e.dev';

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('nut-ready')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
for c in nut_server nut_monitor nut_cgi; do cp -p "/etc/config/$c" '${home}/'"$c"; done
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/nut-monitor stop >/dev/null 2>&1 || true
/etc/init.d/nut-server stop >/dev/null 2>&1 || true
mkdir -p /etc/nut
cat > '${devFile}' <<'DEV'
ups.mfr: NuCI Lab
ups.model: Virtual UPS
ups.status: OL
battery.charge: 98
ups.load: 17
DEV
chmod 644 '${devFile}'
`);

		await login(page, 'services/nut');
		await expect(page.getByTestId('nut-ready')).toBeVisible();

		// Server tab: add dummy-ups driver, user and listen address.
		await page.getByRole('tab', { name: 'Server', exact: true }).click();
		await page.getByTestId('nut-add-driver').click();
		await page.getByTestId('nut-driver-name').fill('labups');
		await page.getByTestId('nut-driver-type').fill('dummy-ups');
		await page.getByTestId('nut-driver-port').fill('nuci-e2e.dev');
		await page.getByTestId('nut-driver-desc').fill('Lab Virtual UPS');
		await page.getByTestId('nut-driver-done').click();
		await expect(page.getByTestId('nut-drivers-table')).toContainText('labups');

		await page.getByTestId('nut-add-user').click();
		await page.getByTestId('nut-user-name').fill('monuser');
		await page.getByTestId('nut-user-password').fill('nuci-nut-secret-42');
		await page.getByTestId('nut-user-role').selectOption('master');
		await page.getByTestId('nut-user-done').click();
		await expect(page.getByTestId('nut-users-table')).toContainText('monuser');
		await expect(page.locator('body')).not.toContainText('nuci-nut-secret-42');

		await page.getByTestId('nut-add-listen').click();
		await page.getByTestId('nut-listen-addr').fill('127.0.0.1');
		await page.getByTestId('nut-listen-port').fill('3493');
		await page.getByTestId('nut-listen-done').click();
		await expect(page.getByTestId('nut-listen-table')).toContainText('127.0.0.1');

		// Monitor tab: add primary UPS target.
		await page.getByRole('tab', { name: 'Monitor', exact: true }).click();
		await page.getByTestId('nut-add-master').click();
		await page.getByTestId('nut-mon-upsname').fill('labups');
		await page.getByTestId('nut-mon-host').fill('127.0.0.1');
		await page.getByTestId('nut-mon-port').fill('3493');
		await page.getByTestId('nut-mon-power').fill('1');
		await page.getByTestId('nut-mon-user').fill('monuser');
		await page.getByTestId('nut-mon-pass').fill('nuci-nut-secret-42');
		await page.getByTestId('nut-mon-done').click();
		await expect(page.getByTestId('nut-monitor-table')).toContainText('labups');

		// CGI tab: add CGI host.
		await page.getByRole('tab', { name: 'CGI', exact: true }).click();
		await page.getByTestId('nut-add-cgi').click();
		await page.getByTestId('nut-cgi-upsname').fill('labups');
		await page.getByTestId('nut-cgi-host').fill('127.0.0.1');
		await page.getByTestId('nut-cgi-port').fill('3493');
		await page.getByTestId('nut-cgi-display').fill('Lab Virtual UPS');
		await page.getByTestId('nut-cgi-done').click();
		await expect(page.getByTestId('nut-cgi-table')).toContainText('Lab Virtual UPS');

		await apply();

		// Overview tab: start nut-server and nut-monitor, verify live upsc telemetry!
		await page.getByRole('tab', { name: 'Overview', exact: true }).click();
		await page.getByTestId('nut-server-start').click();
		await waitJob();
		await expect
			.poll(
				async () => {
					const s = await status();
					return (
						s.server.running &&
						s.ups.some(
							(u) =>
								u.name === 'labups' &&
								u.online &&
								u.data['ups.status'] === 'OL' &&
								u.data['battery.charge'] === '98',
						)
					);
				},
				{ timeout: slow(30000) },
			)
			.toBe(true);
		await expect(page.getByTestId('nut-telemetry-table')).toContainText('Virtual UPS');
		await expect(page.getByTestId('nut-telemetry-table')).toContainText('98%');

		await page.getByTestId('nut-monitor-start').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).monitor.running, { timeout: slow(30000) })
			.toBe(true);

		const live = await status();
		expect(JSON.stringify(live)).not.toContain('nuci-nut-secret-42');

		await page.getByTestId('nut-monitor-stop').click();
		await waitJob();
		await page.getByTestId('nut-server-stop').click();
		await waitJob();
	} finally {
		await ssh(`set -eu
/etc/init.d/nut-monitor stop >/dev/null 2>&1 || true
/etc/init.d/nut-server stop >/dev/null 2>&1 || true
for c in nut_server nut_monitor nut_cgi; do
	if [ -f '${home}/'"$c" ]; then cp -p '${home}/'"$c" "/etc/config/$c"; fi
done
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/nut-server ${initial.server.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
/etc/init.d/nut-monitor ${initial.monitor.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
/etc/init.d/nut-cgi ${initial.cgi.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
rm -rf '${home}' '${devFile}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'nut',
	route: 'services/nut',
	username: 'nucinutview',
	ready: 'nut-ready',
	control: {
		object: 'nuci.nut',
		method: 'service',
		args: { target: 'server', action: 'restart' },
	},
	config: { name: 'nut_cgi', section: '@upsset[0]', option: 'enable', value: '1' },
});
