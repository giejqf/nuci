// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { UstreamerStatus } from '../../apps/nuci-app-ustreamer/src/api';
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

test('ustreamer: verify version badge, stage loopback port 8089, start daemon, verify live HTTP /state JSON', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/ustreamer');
	try {
		await ssh('/etc/init.d/ustreamer stop >/dev/null 2>&1 || true');

		await login(page, 'services/ustreamer');
		await expect(page.getByTestId('ustreamer-version')).toContainText('v6.');

		await page.getByTestId('ustreamer-enabled').check();
		await page.getByTestId('ustreamer-device').fill('/dev/null');
		await page.getByTestId('ustreamer-host').fill('127.0.0.1');
		await page.getByTestId('ustreamer-port').fill('8089');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await expect(page.getByTestId('ustreamer-stream-link')).toHaveAttribute('href', /:8089\/$/);

		await page.getByTestId('ustreamer-start').click();
		await expect(page.getByTestId('ustreamer-stop')).toBeVisible({ timeout: 15000 });

		const st = await rpc.client.call<UstreamerStatus>('nuci.ustreamer', 'status');
		expect(st.running).toBe(true);
		expect(st.version).toMatch(/^6\./);

		const probe = await ssh(`
			python3 -c '
import socket, time
for _ in range(20):
    try:
        s = socket.create_connection(("127.0.0.1", 8089), timeout=2)
        s.sendall(b"GET /state HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n")
        resp = s.recv(4096).decode("latin1", "replace")
        s.close()
        if "200" in resp and "ok" in resp:
            print("USTREAMER_STATE_OK")
            raise SystemExit(0)
    except OSError:
        time.sleep(0.4)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('USTREAMER_STATE_OK');

		await page.getByTestId('ustreamer-stop').click();
		await expect(page.getByTestId('ustreamer-start')).toBeVisible({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/ustreamer stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/ustreamer
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'ustreamer',
	route: 'services/ustreamer',
	username: 'nuciustreamerview',
	ready: 'ustreamer-refresh',
	control: {
		object: 'nuci.ustreamer',
		method: 'service',
		args: { action: 'start' },
	},
});
