// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { SquidStatus } from '../../apps/nuci-app-squid/src/api';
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

test('Squid proxy: staged UCI settings, /etc/squid/squid.conf editor, live HTTP proxy response and service controls', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/squid');
	const origConf = await ssh('cat /etc/squid/squid.conf');
	const owner = () => ssh("ls -l /etc/squid/squid.conf | awk '{ print $1, $3, $4 }'");
	const origMode = await owner();
	try {
		await ssh('/etc/init.d/squid stop >/dev/null 2>&1 || true');

		await login(page, 'services/squid');
		await expect(page.getByTestId('squid-http-port')).toBeVisible();
		// On stock 25.12 squid (--disable-icmp), pinger checkbox must be disabled.
		await expect(page.getByTestId('squid-pinger-enable')).toBeDisabled();

		// A path outside /etc/squid is refused and never staged.
		await page.getByTestId('squid-config-file').fill('/etc/passwd');
		await expect(page.getByTestId('squid-config-file')).toHaveAttribute('aria-invalid', 'true');
		await page.getByTestId('squid-config-file').fill('/etc/squid/squid.conf');
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);

		// Stage port 3129 and custom visible_hostname via host UCI apply bar.
		await page.getByTestId('squid-http-port').fill('3129');
		await page.getByTestId('squid-visible-hostname').fill('nuci-squid-lab');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(60000) });

		// Switch to Configuration Files tab and append a marker comment to /etc/squid/squid.conf.
		await page.getByRole('tab', { name: 'Configuration file' }).click();
		await expect(page.getByTestId('squid-file-editor')).toBeVisible({ timeout: 10000 });
		const curConf = await page.getByTestId('squid-file-editor').inputValue();
		const updatedConf = `${curConf.trimEnd()}\n# nuci-squid-marker\n`;
		await page.getByTestId('squid-file-editor').fill(updatedConf);
		await page.getByTestId('squid-file-save').click();
		await expect(page.getByText('Saved /etc/squid/squid.conf')).toBeVisible({
			timeout: 10000,
		});
		expect(await owner()).toBe(origMode);

		// Start Squid via UI and verify live listening + real HTTP proxy response.
		await page.getByTestId('squid-start').click();
		await expect(page.getByTestId('squid-running')).toHaveText('Running', {
			timeout: slow(20000),
		});

		const st = await rpc.client.call<SquidStatus>('nuci.squid', 'status');
		expect(st.running).toBe(true);
		expect(st.version).toBeTruthy();

		const probe = await ssh(`
			grep -q '# nuci-squid-marker' /tmp/squid/squid.conf
			grep -q 'visible_hostname nuci-squid-lab' /tmp/squid/squid.conf
			for i in $(seq 20); do
				# squid drops a request whose client has already closed its side.
				(printf 'GET http://127.0.0.1/nuci/ HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n'; sleep 2) |
					nc 127.0.0.1 3129 && break
				sleep 1
			done
		`);
		// The page itself, relayed by this proxy.
		expect(probe).toContain('<title>NuCI</title>');
		expect(probe).toMatch(/Via: .*nuci-squid-lab \(squid/);

		// Stop Squid via UI.
		await page.getByTestId('squid-stop').click();
		await expect(page.getByTestId('squid-running')).toHaveText('Stopped', {
			timeout: slow(20000),
		});
	} finally {
		await ssh(`
			/etc/init.d/squid stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/squid
${origUci}EOF_UCI
			cat <<'EOF_CONF' > /etc/squid/squid.conf
${origConf}EOF_CONF
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'squid',
	route: 'services/squid',
	username: 'nucisquidview',
	ready: 'squid-running',
	readonlyControls: ['squid-start', 'squid-stop', 'squid-enable', 'squid-disable'],
	control: {
		object: 'nuci.squid',
		method: 'service',
		args: { action: 'start' },
	},
	extraDenied: [
		{
			object: 'nuci.squid',
			method: 'write_file',
			args: { target: 'config_file', content: '# denied\n' },
		},
	],
});
