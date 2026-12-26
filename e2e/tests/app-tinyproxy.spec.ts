// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TinyproxyStatus } from '../../apps/nuci-app-tinyproxy/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';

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

test('Tinyproxy: proxy real requests, then require a login and add upstream rules', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/tinyproxy');
	const apply = async () => {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });
	};
	/** GET through the proxy; 192.168.1.1 is this router, 127.0.0.1 the statistics host. */
	const get = (url: string, header = '') =>
		ssh(
			`printf 'GET ${url} HTTP/1.0\\r\\nHost: 192.168.1.1\\r\\n${header}\\r\\n' | nc 127.0.0.1 8898 || true`,
		);
	try {
		await ssh(`
			/etc/init.d/tinyproxy stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' >/etc/config/tinyproxy
config tinyproxy
	option enabled '0'
	option User 'nobody'
	option Group 'nogroup'
	option Port '8888'
	option StatFile '/usr/share/tinyproxy/stats.html'
	option LogFile '/var/log/tinyproxy.log'
	option MaxClients '20'
	list Allow '127.0.0.1'
	list ConnectPort '443'
EOF_UCI
		`);

		await login(page, 'services/tinyproxy');
		await expect(page.getByTestId('tinyproxy-off')).toBeVisible();

		// A port tinyproxy cannot parse is not staged.
		await page.getByTestId('tinyproxy-port').fill('88980');
		await expect(page.getByRole('alert')).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);

		await page.getByTestId('tinyproxy-enabled').check();
		await page.getByTestId('tinyproxy-port').fill('8898');
		await apply();

		// Start tinyproxy via the UI and read the statistics parsed from its own page.
		await page.getByTestId('tinyproxy-start').click();
		await expect(page.getByTestId('tinyproxy-running')).toHaveText('Running', {
			timeout: 15000,
		});
		await expect(page.getByTestId('tinyproxy-stats')).toContainText('Requests', {
			timeout: 15000,
		});
		const st = await rpc.client.call<TinyproxyStatus>('nuci.tinyproxy', 'status');
		expect(st.running).toBe(true);
		expect(st.port).toBe(8898);
		expect(st.stats.length).toBeGreaterThan(0);

		// A page of the router's web server arrives through the proxy.
		const direct = await ssh('uclient-fetch -q -O - http://192.168.1.1/nuci/index.html');
		expect(direct).toContain('<title>');
		const proxied = await get('http://192.168.1.1/nuci/index.html');
		expect(proxied).toMatch(/^HTTP\/1\.[01] 200/);
		expect(proxied).toContain('Via: ');
		expect(proxied.replace(/\r/g, '')).toContain(direct.trim());

		// Login: name and password are staged together, a missing password blocks Done.
		await page.getByRole('tab', { name: 'Access and filter' }).click();
		await page.getByTestId('tinyproxy-login-set').click();
		await page.getByTestId('tinyproxy-login-name').fill('alice');
		await page.getByTestId('tinyproxy-login-done').click();
		await expect(page.getByTestId('tinyproxy-login-dialog')).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('tinyproxy-login-password').fill('s3cret');
		await page.getByTestId('tinyproxy-login-done').click();
		await expect(page.getByTestId('tinyproxy-login')).toContainText('alice');

		// Upstream rules: through a proxy nobody listens on, the router itself directly.
		await page.getByRole('tab', { name: 'Upstream' }).click();
		await page.getByTestId('tinyproxy-upstream-add').click();
		await page.getByTestId('tinyproxy-rule-via').fill('no-port.example');
		await page.getByTestId('tinyproxy-upstream-done').click();
		await expect(page.getByTestId('tinyproxy-upstream-editor')).toBeVisible();
		await page.getByTestId('tinyproxy-rule-via').fill('127.0.0.1:9');
		await page.getByTestId('tinyproxy-upstream-done').click();
		await page.getByTestId('tinyproxy-upstream-add').click();
		await page.getByTestId('tinyproxy-rule-type').selectOption('reject');
		await page.getByTestId('tinyproxy-rule-target').fill('192.168.1.0/24');
		await page.getByTestId('tinyproxy-upstream-done').click();
		await apply();
		await page.getByTestId('tinyproxy-restart').click();
		await expect
			.poll(() => ssh('cat /var/etc/tinyproxy.conf'), { timeout: 15000 })
			.toMatch(/upstream http 127\.0\.0\.1:9\nupstream none "192\.168\.1\.0\/24"/);

		const auth = `Proxy-Authorization: Basic ${Buffer.from('alice:s3cret').toString('base64')}\\r\\n`;
		await expect
			.poll(() => get('http://192.168.1.1/nuci/index.html'), { timeout: 20000 })
			.toMatch(/^HTTP\/1\.[01] 407/);
		expect(await get('http://192.168.1.1/nuci/index.html', auth)).toMatch(/^HTTP\/1\.[01] 200/);
		// Everything else goes to the upstream proxy, which is not there.
		expect(await get('http://198.51.100.1/', auth)).toMatch(/^HTTP\/1\.[01] 50[0-9]/);
		await expect(page.getByTestId('tinyproxy-no-stats')).toBeVisible({ timeout: 15000 });

		await page.getByTestId('tinyproxy-stop').click();
		await expect(page.getByTestId('tinyproxy-running')).toHaveText('Stopped', {
			timeout: 15000,
		});
	} finally {
		await ssh(`
			/etc/init.d/tinyproxy stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/tinyproxy
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'tinyproxy',
	route: 'services/tinyproxy',
	username: 'nucitpview',
	ready: 'tinyproxy-running',
	control: {
		object: 'nuci.tinyproxy',
		method: 'service',
		args: { action: 'start' },
	},
});
