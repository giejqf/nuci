// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Radicale3Status } from '../../apps/nuci-app-radicale3/src/api';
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

test('Radicale3: staged server/auth/user encryption, live CalDAV HTTP Basic auth, storage/logging and service controls', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Radicale3Status>('nuci.radicale3', 'status');
	const initial = await status();
	const home = '/tmp/nuci-e2e-radicale3-' + Date.now();

	async function waitJob() {
		await expect
			.poll(async () => (await status()).job?.running ?? false, { timeout: slow(30000) })
			.toBe(false);
		expect((await status()).job?.rc ?? 0).toBe(0);
	}

	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('radicale3-start')).toBeVisible();
	}

	try {
		await ssh(`set -eu
umask 077
mkdir -m 700 '${home}'
cp -p /etc/config/radicale3 '${home}/config'
for c in network firewall dhcp uhttpd; do sha256sum "/etc/config/$c"; done > '${home}/core.sha'
/etc/init.d/radicale3 stop >/dev/null 2>&1 || true
uci set radicale3.server=section
uci set radicale3.server.nuci_unknown='preserved'
uci commit radicale3
`);

		await login(page, 'services/radicale3');
		await expect(page.getByTestId('radicale3-host-input')).toBeVisible();

		// Server tab: set loopback listener and max_connections
		await page.getByTestId('radicale3-host-input').fill('127.0.0.1:5232');
		await page.getByTestId('radicale3-host-add').click();
		await page.getByTestId('radicale3-max-connections').fill('25');

		// Auth & Users tab: select sha512 and create user 'alice' via rad3-enc RPC
		await page.getByRole('tab', { name: 'Authentication & Users' }).click();
		await page.getByTestId('radicale3-auth-encryption').selectOption('sha512');
		await page.getByTestId('radicale3-realm').fill('NuCI CalDAV');
		await page.getByTestId('radicale3-user-add').click();
		await page.getByTestId('radicale3-user-name').fill('alice');
		await page.getByTestId('radicale3-user-pass').fill('NuciSecret!23');
		await page.getByTestId('radicale3-user-confirm').fill('NuciSecret!23');
		await page.getByTestId('radicale3-user-save').click();
		await expect(page.getByTestId('radicale3-user-row-alice')).toBeVisible();

		// Storage & Rights tab
		await page.getByRole('tab', { name: 'Storage & Rights' }).click();
		await page.getByTestId('radicale3-rights-type').selectOption('owner_only');

		// Web & Logging tab
		await page.getByRole('tab', { name: 'Web & Logging' }).click();
		await page.getByTestId('radicale3-log-level').selectOption('info');

		await apply();

		// Verify UCI contains hashed password (never plaintext), max_connections, and preserved unknown option
		const uciDump = await ssh('uci show radicale3');
		expect(uciDump).toContain("radicale3.server.max_connections='25'");
		expect(uciDump).toContain("radicale3.server.nuci_unknown='preserved'");
		expect(uciDump).toContain("radicale3.auth.htpasswd_encryption='sha512'");
		expect(uciDump).toContain("name='alice'");
		expect(uciDump).toContain('$6$');
		expect(uciDump).not.toContain('NuciSecret!23');

		// Start service via UI and verify live HTTP Basic auth against 127.0.0.1:5232
		await page.getByTestId('radicale3-start').click();
		await waitJob();
		await expect(page.getByTestId('radicale3-stop')).toBeEnabled();

		const authCheck = (
			await ssh(`python3 - <<'PY'
import base64, time, urllib.error, urllib.request
url = 'http://127.0.0.1:5232/alice/'
good = base64.b64encode(b'alice:NuciSecret!23').decode()
bad = base64.b64encode(b'alice:WrongPass!99').decode()
def req_code(tok=None):
    hdrs = {'Depth': '0'}
    if tok:
        hdrs['Authorization'] = 'Basic ' + tok
    req = urllib.request.Request(url, method='PROPFIND', headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=2) as resp:
            return resp.status
    except urllib.error.HTTPError as e:
        return e.code
for _ in range(30):
    try:
        unauth = req_code()
    except Exception:
        time.sleep(0.5)
        continue
    if unauth == 401:
        wrong = req_code(bad)
        auth = req_code(good)
        print(f'UNAUTH={unauth} WRONG={wrong} AUTH={auth}')
        raise SystemExit(0)
    time.sleep(0.5)
print('TIMEOUT')
raise SystemExit(1)
PY`)
		).trim();
		expect(authCheck).toBe('UNAUTH=401 WRONG=401 AUTH=207');

		// Boot toggle & stop
		const bootBtn = page.getByTestId(
			initial.enabled ? 'radicale3-disable' : 'radicale3-enable',
		);
		await bootBtn.click();
		await waitJob();
		await expect.poll(async () => (await status()).enabled).toBe(!initial.enabled);
		await page.getByTestId('radicale3-stop').click();
		await waitJob();
		await expect.poll(async () => (await status()).running).toBe(false);
	} finally {
		await ssh(`set -eu
/etc/init.d/radicale3 stop >/dev/null 2>&1 || true
if [ -f '${home}/config' ]; then cp -p '${home}/config' /etc/config/radicale3; fi
if [ -f '${home}/core.sha' ]; then sha256sum -c '${home}/core.sha' >/dev/null; fi
/etc/init.d/radicale3 ${initial.enabled ? 'enable' : 'disable'} >/dev/null 2>&1 || true
${initial.running ? '/etc/init.d/radicale3 start >/dev/null 2>&1 || true' : ''}
rm -rf '${home}'
`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'radicale3',
	route: 'services/radicale3',
	username: 'nucirad3view',
	ready: 'radicale3-start',
	control: { object: 'nuci.radicale3', method: 'service', args: { action: 'restart' } },
	extraDenied: [
		{
			object: 'nuci.radicale3',
			method: 'encrypt',
			args: { method: 'sha512', password: 'test' },
		},
	],
	config: {
		name: 'radicale3',
		section: 'server',
		option: 'max_connections',
		value: '30',
	},
});
