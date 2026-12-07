// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { WeechatStatus } from '../../apps/nuci-app-weechat/src/api';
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

test('weechat: generate self-signed TLS cert, stage loopback relay on port 9009, start daemon, verify live listening socket', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/weechat');
	try {
		await ssh('/etc/init.d/weechat stop >/dev/null 2>&1 || true');

		await login(page, 'services/weechat');
		await expect(page.getByTestId('weechat-version')).toContainText('v4.');

		// Generate self-signed cert via UI.
		await page.getByTestId('weechat-cert-cn').fill('openwrt.lan');
		await page.getByTestId('weechat-generate-cert').click();
		await expect(
			page.getByText('Generated certificate at /etc/weechat/tls/relay.pem'),
		).toBeVisible({ timeout: 15000 });
		await expect(page.getByTestId('weechat-cert-badge')).toContainText(
			'Certificate and private key present',
		);

		// Stage loopback relay on port 9009.
		await page.getByTestId('weechat-enabled').check();
		await page.getByTestId('weechat-relay-enabled').check();
		await page.getByTestId('weechat-relay-address').fill('127.0.0.1');
		await page.getByTestId('weechat-relay-port').fill('9009');
		await page.getByTestId('weechat-relay-password').fill('nuci-test-pw');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('weechat-start').click();
		await expect(page.getByTestId('weechat-stop')).toBeVisible({ timeout: 20000 });

		const st = await rpc.client.call<WeechatStatus>('nuci.weechat', 'status');
		expect(st.running).toBe(true);
		expect(st.version).toMatch(/^4\./);

		const probe = await ssh(`
			python3 -c '
import socket, time
for _ in range(20):
    try:
        s = socket.create_connection(("127.0.0.1", 9009), timeout=2)
        s.close()
        print("WEECHAT_RELAY_OK")
        raise SystemExit(0)
    except OSError:
        time.sleep(0.5)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('WEECHAT_RELAY_OK');

		await page.getByTestId('weechat-stop').click();
		await expect(page.getByTestId('weechat-start')).toBeVisible({ timeout: 15000 });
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
	ready: 'weechat-refresh',
	control: {
		object: 'nuci.weechat',
		method: 'service',
		args: { action: 'start' },
	},
});
