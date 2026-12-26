// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { WatchcatStatus } from '../../apps/nuci-app-watchcat/src/api';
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

test('watchcat: stage safe run_script rule for 127.0.0.1, start watchcat, verify live procd instance PID', async ({
	page,
}) => {
	test.setTimeout(slow(120000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/watchcat');
	try {
		await ssh('/etc/init.d/watchcat stop >/dev/null 2>&1 || true');

		await login(page, 'services/watchcat');
		const rules = page.getByTestId('watchcat-rules');
		await rules.getByRole('button', { name: 'Edit Reboot when unreachable' }).first().click();

		// A period or script the init script cannot use keeps the dialog open.
		await page.getByTestId('watchcat-mode').selectOption('run_script');
		await page.getByTestId('watchcat-period').fill('0');
		await page.getByTestId('watchcat-rules-done').click();
		await expect(page.getByTestId('watchcat-rules-editor')).toBeVisible();
		await page.getByTestId('watchcat-period').fill('6h');
		await page.getByTestId('watchcat-hosts').getByRole('textbox').first().fill('127.0.0.1');
		await page.getByTestId('watchcat-script').fill('/bin/true');
		await page.getByTestId('watchcat-rules-done').click();
		await expect(page.getByTestId('watchcat-rules-editor')).toBeHidden();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(30000) });

		await page.getByTestId('watchcat-start').click();
		await expect(page.getByTestId('watchcat-stop')).toBeEnabled({ timeout: slow(15000) });
		await expect(rules.getByRole('row').nth(1)).toContainText('127.0.0.1 → /bin/true');
		await expect(rules.getByRole('row').nth(1)).toContainText('Running');

		const st = await rpc.client.call<WatchcatStatus>('nuci.watchcat', 'status');
		expect(st.running).toBe(true);
		expect(st.instances.some((i) => i.running && i.pid !== null)).toBe(true);

		await page.getByTestId('watchcat-stop').click();
		await expect(page.getByTestId('watchcat-start')).toBeEnabled({ timeout: slow(15000) });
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
	ready: 'watchcat-running',
	control: {
		object: 'nuci.watchcat',
		method: 'service',
		args: { action: 'start' },
	},
});
