// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TtydStatus } from '../../apps/nuci-app-ttyd/src/api';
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

test('ttyd: stage port 7682 on loopback, start ttyd, verify live HTTP terminal page and embedded iframe', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/ttyd');
	try {
		await ssh('/etc/init.d/ttyd stop >/dev/null 2>&1 || true');

		await login(page, 'services/ttyd');
		await expect(page.getByTestId('ttyd-port-0')).toBeVisible();

		// Stage port 7682 and bind lo so loopback HTTP probe succeeds.
		await page.getByTestId('ttyd-port-0').fill('7682');
		await page.getByTestId('ttyd-iface-0').fill('lo');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		// Start ttyd via UI and verify live HTTP response on 127.0.0.1:7682.
		await page.getByTestId('ttyd-start').click();
		await expect(page.getByTestId('ttyd-stop')).toBeVisible({ timeout: 15000 });

		const st = await rpc.client.call<TtydStatus>('nuci.ttyd', 'status');
		expect(st.running).toBe(true);
		expect(st.instances.some((i) => i.running)).toBe(true);

		const probe = await ssh(`
			python3 -c '
import socket, time
for _ in range(20):
    try:
        s = socket.create_connection(("127.0.0.1", 7682), timeout=2)
        s.sendall(b"GET / HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n")
        resp = s.recv(4096).decode("latin1", "replace")
        s.close()
        if "200" in resp and ("ttyd" in resp.lower() or "html" in resp.lower()):
            print("TTYD_HTTP_OK")
            raise SystemExit(0)
    except OSError:
        time.sleep(0.4)
raise SystemExit(1)
'
		`);
		expect(probe).toContain('TTYD_HTTP_OK');

		// Switch to Terminal tab and check embedded iframe src uses port 7682.
		await page.getByRole('tab', { name: 'Terminal' }).click();
		await expect(page.getByTestId('ttyd-iframe')).toHaveAttribute('src', /:7682$/);

		// Stop ttyd via UI.
		await page.getByTestId('ttyd-stop').click();
		await expect(page.getByTestId('ttyd-start')).toBeVisible({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/ttyd stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/ttyd
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'ttyd',
	route: 'services/ttyd',
	username: 'nucittydview',
	ready: 'ttyd-refresh',
	control: {
		object: 'nuci.ttyd',
		method: 'service',
		args: { action: 'start' },
	},
});
