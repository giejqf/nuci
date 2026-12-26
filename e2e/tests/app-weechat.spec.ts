// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { WeechatStatus } from '../../apps/nuci-app-weechat/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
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

test('weechat: generate self-signed TLS cert, stage loopback relay on port 9009, start daemon, verify live listening socket', async ({
	page,
}) => {
	test.setTimeout(slow(150000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/weechat');
	try {
		await ssh('/etc/init.d/weechat stop >/dev/null 2>&1 || true');

		await login(page, 'services/weechat');
		await expect(page.getByTestId('weechat-version')).toContainText('v4.');

		// Generate self-signed cert via UI.
		await page.getByTestId('weechat-cert-cn').fill('openwrt.lan');
		await page.getByTestId('weechat-cert-san').fill('openwrt.lan,192.168.1.1');
		await page.getByTestId('weechat-generate-cert').click();
		await expect(
			page.getByText('Generated a certificate at /etc/weechat/tls/relay.pem'),
		).toBeVisible({ timeout: slow(15000) });
		await expect(page.getByTestId('weechat-cert-badge')).toContainText(
			'Certificate and key present',
		);

		// Only the public part leaves the router.
		const pem = await ssh("sed -n '/BEGIN CERT/,/END CERT/p' /etc/weechat/tls/relay.pem");
		const made = new X509Certificate(pem);
		expect(made.subjectAltName?.split(', ').sort()).toEqual([
			'DNS:openwrt.lan',
			'IP Address:192.168.1.1',
		]);
		expect(made.keyUsage).toEqual(['1.3.6.1.5.5.7.3.1']);

		// Stage loopback relay on port 9009; it does not start without a password.
		await page.getByTestId('weechat-enabled').check();
		await page.getByTestId('weechat-relay-enabled').check();
		await page.getByTestId('weechat-relay-address').fill('127.0.0.1');
		await page.getByTestId('weechat-relay-port').fill('9009');
		await expect(page.getByTestId('weechat-problems')).toContainText('needs a password');
		await page.getByTestId('weechat-relay-password').fill('nuci-test-pw');
		await expect(page.getByTestId('weechat-problems')).toHaveCount(0);

		// WeeChat names a server after its section and refuses unnamed ones.
		await page.getByRole('tab', { name: 'IRC servers' }).click();
		await page.getByTestId('weechat-servers-add').click();
		await page.getByTestId('weechat-servers-name').fill('nuci_e2e');
		await page.getByTestId('weechat-server-address').fill('127.0.0.1');
		await page.getByTestId('weechat-server-auth').selectOption('sasl_plain');
		await page.getByTestId('weechat-servers-done').click();
		await expect(page.getByTestId('weechat-servers-editor')).toBeVisible();
		await page.getByTestId('weechat-server-auth').selectOption('none');
		await page.getByTestId('weechat-servers-done').click();
		await expect(page.getByTestId('weechat-servers-editor')).toBeHidden();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(30000) });
		expect(await ssh('uci get weechat.nuci_e2e')).toBe('server\n');

		// The init script refuses to run without the password: the page says that the start failed.
		await ssh('uci delete weechat.weechat.relay_password; uci commit weechat');
		await page.getByTestId('weechat-start').click();
		await expect(page.getByTestId('weechat-failed')).toBeVisible({ timeout: slow(20000) });
		await ssh('uci set weechat.weechat.relay_password=nuci-test-pw; uci commit weechat');
		await page.getByTestId('weechat-start').click();
		await expect(page.getByTestId('weechat-stop')).toBeEnabled({ timeout: slow(20000) });
		await expect(page.getByTestId('weechat-failed')).toHaveCount(0);
		await expect
			.poll(() => ssh('grep "^nuci_e2e.addresses" /etc/weechat/config/irc.conf || true'))
			.toContain('127.0.0.1/6697');

		const st = await rpc.client.call<WeechatStatus>('nuci.weechat', 'status');
		expect(st.running).toBe(true);
		expect(st.version).toMatch(/^4\./);

		const probe = await ssh(`
for i in $(seq 20); do
	if nc 127.0.0.1 9009 </dev/null 2>/dev/null; then echo WEECHAT_RELAY_OK; exit 0; fi
	sleep 1
done
exit 1
`);
		expect(probe).toContain('WEECHAT_RELAY_OK');

		await page.getByTestId('weechat-stop').click();
		await expect(page.getByTestId('weechat-start')).toBeEnabled({ timeout: slow(15000) });
	} finally {
		await ssh(`
			/etc/init.d/weechat stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/weechat
${origUci}EOF_UCI
			rm -f /etc/weechat/tls/relay.pem
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'weechat',
	route: 'services/weechat',
	username: 'nuciweechatview',
	ready: 'weechat-running',
	control: {
		object: 'nuci.weechat',
		method: 'service',
		args: { action: 'start' },
	},
});
