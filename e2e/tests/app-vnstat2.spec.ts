// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { VnstatStatus } from '../../apps/nuci-app-vnstat2/src/api';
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

test('vnstat2: add br-lan via Configuration, start vnstat, verify live JSON stats and vnstati PNG graph', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/vnstat');
	try {
		await ssh('/etc/init.d/vnstat stop >/dev/null 2>&1 || true');

		await login(page, 'status/vnstat2');
		await page.getByRole('tab', { name: 'Configuration' }).click();
		await page.getByTestId('vnstat2-new-iface').fill('br-lan');
		await page.getByTestId('vnstat2-add-iface').click();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('vnstat2-start').click();
		await expect(page.getByTestId('vnstat2-stop')).toBeVisible({ timeout: 15000 });

		let st: VnstatStatus | null = null;
		for (let i = 0; i < 12; i++) {
			st = await rpc.client.call<VnstatStatus>('nuci.vnstat2', 'status');
			if (st.running && st.db_interfaces.includes('br-lan')) break;
			await page.waitForTimeout(500);
		}
		expect(st?.running).toBe(true);
		expect(st?.db_interfaces).toContain('br-lan');

		await page.getByTestId('vnstat2-refresh').click();
		await page.getByRole('tab', { name: 'Graphs' }).click();
		await page.getByTestId('vnstat2-render-graph').click();
		await expect(page.getByTestId('vnstat2-graph-img')).toHaveAttribute(
			'src',
			/^data:image\/png;base64,/,
			{ timeout: 15000 },
		);

		await page.getByTestId('vnstat2-stop').click();
		await expect(page.getByTestId('vnstat2-start')).toBeVisible({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/vnstat stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/vnstat
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'vnstat2',
	route: 'status/vnstat2',
	username: 'nucivnstat2view',
	ready: 'vnstat2-refresh',
	control: {
		object: 'nuci.vnstat2',
		method: 'service',
		args: { action: 'start' },
	},
});
