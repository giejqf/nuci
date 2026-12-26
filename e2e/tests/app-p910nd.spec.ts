// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-p910nd/src/api';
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

test('p910nd: staged printer with mDNS fields, real TCP/9101 print payload delivery and service/boot controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.p910nd', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-p910nd-' + Date.now();
	const sink = '/tmp/nuci-e2e-p910nd.out';

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('p910nd-printers')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/p910nd '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/p910nd stop >/dev/null 2>&1 || true
: > '${sink}'
chmod 666 '${sink}'
uci set p910nd.@p910nd[0].nuci_unknown='preserved'
uci commit p910nd
`);

		await login(page, 'services/p910nd');
		const printers = page.getByTestId('p910nd-printers');
		const editor = page.getByTestId('p910nd-printers-editor');
		const done = page.getByTestId('p910nd-printers-done');
		await expect(printers).toContainText('/dev/usb/lp0 (not connected)');

		// Edit the stock printer: listen on 127.0.0.1:9101, write to our sink file, announce with mDNS.
		await printers
			.locator('tr[data-section]')
			.first()
			.getByRole('button', { name: /^Edit/ })
			.click();
		await page.getByTestId('p910nd-device').fill('dev/lp 0');
		await done.click();
		await expect(editor.getByRole('alert')).toBeVisible();
		await page.getByTestId('p910nd-device').fill(sink);
		await page.getByTestId('p910nd-port').selectOption('1');
		await page.getByTestId('p910nd-bind').selectOption('127.0.0.1');
		await page.getByTestId('p910nd-enabled').check();
		await page.getByTestId('p910nd-bidi').uncheck();
		await page.getByTestId('p910nd-mdns').check();
		await page.getByTestId('p910nd-mdns-ty').fill('NuCI Virtual Printer');
		// The formats Bonjour clients expect are enforced, not rewritten behind the user's back.
		await page.getByTestId('p910nd-mdns-product').fill('Virtual Laser');
		await page.getByTestId('p910nd-mdns-cmd').fill('PS, PCL');
		await done.click();
		await expect(editor.getByRole('alert')).toHaveCount(2);
		await page.getByTestId('p910nd-mdns-product').fill('(Virtual Laser)');
		await page.getByTestId('p910nd-mdns-cmd').fill('PCL,PS');
		await done.click();
		await expect(editor).toBeHidden();
		await expect(printers).toContainText('9101');
		await expect(printers).toContainText('NuCI Virtual Printer');

		await apply();

		await page.getByTestId('p910nd-restart').click();
		await waitJob();
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect(page.getByTestId('p910nd-running')).toContainText('Running');

		// Send real raw print job over TCP 127.0.0.1:9101 and verify bytes land in sink file.
		const delivered = await ssh(`set -eu
[ "$(uci get p910nd.@p910nd[0].nuci_unknown)" = "preserved" ]
uci show p910nd | grep -q "mdns_product='(Virtual Laser)'"
uci show p910nd | grep -q "mdns_cmd='PCL,PS'"
n=0
while [ "$n" -lt 15 ]; do
	if netstat -tlnp 2>/dev/null | grep -q '127.0.0.1:9101'; then
		break
	fi
	n=$((n + 1))
	sleep 1
done
printf 'NUCI-PRINT-JOB-9101\n' | nc 127.0.0.1 9101
sleep 1
grep -q 'NUCI-PRINT-JOB-9101' '${sink}'
echo "PRINT_DELIVERED"
`);
		expect(delivered).toContain('PRINT_DELIVERED');

		// Boot enable/disable and stop controls.
		await page.getByTestId('p910nd-disable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(false);
		await page.getByTestId('p910nd-enable').click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(true);
		await page.getByTestId('p910nd-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/p910nd stop >/dev/null 2>&1 || true
rm -f '${sink}'
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/p910nd; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/p910nd ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/p910nd start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'p910nd',
	route: 'services/p910nd',
	username: 'nucip910ndview',
	ready: 'p910nd-printers',
	control: { object: 'nuci.p910nd', method: 'service', args: { action: 'restart' } },
	config: { name: 'p910nd', section: '@p910nd[0]', option: 'enabled', value: '1' },
});
