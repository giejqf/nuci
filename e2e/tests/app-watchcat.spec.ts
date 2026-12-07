// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { WatchcatStatus } from '../../apps/nuci-app-watchcat/src/api';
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

test('watchcat: stage safe run_script rule for 127.0.0.1, start watchcat, verify live procd instance PID', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/watchcat');
	try {
		await ssh('/etc/init.d/watchcat stop >/dev/null 2>&1 || true');

		await login(page, 'services/watchcat');
		await expect(page.getByTestId('watchcat-mode-0')).toBeVisible();

		await page.getByTestId('watchcat-mode-0').selectOption('run_script');
		await page.getByTestId('watchcat-period-0').fill('6h');
		await page.getByTestId('watchcat-hosts-0').fill('127.0.0.1');
		await page.getByTestId('watchcat-script-0').fill('/bin/true');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('watchcat-start').click();
		await expect(page.getByTestId('watchcat-stop')).toBeVisible({ timeout: 15000 });

		const st = await rpc.client.call<WatchcatStatus>('nuci.watchcat', 'status');
		expect(st.running).toBe(true);
		expect(st.instances.some((i) => i.running && i.pid !== null)).toBe(true);

		await page.getByTestId('watchcat-stop').click();
		await expect(page.getByTestId('watchcat-start')).toBeVisible({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/watchcat stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/watchcat
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'watchcat',
	route: 'services/watchcat',
	username: 'nuciwatchcatview',
	ready: 'watchcat-refresh',
	control: {
		object: 'nuci.watchcat',
		method: 'service',
		args: { action: 'start' },
	},
});
