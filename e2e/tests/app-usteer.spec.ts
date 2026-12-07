// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { UsteerStatus } from '../../apps/nuci-app-usteer/src/api';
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

test('usteer: verify live ubus object, stage debug_level & min_snr, restart daemon, confirm active_config reflects changes', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/usteer');
	try {
		await ssh('/etc/init.d/usteer start >/dev/null 2>&1 || true');

		await login(page, 'network/usteer');
		await expect(page.getByTestId('usteer-ubus')).toContainText('ubus active', {
			timeout: 15000,
		});

		await page.getByRole('tab', { name: 'Settings' }).click();
		await expect(page.getByTestId('usteer-debug-level')).toBeVisible();
		await page.getByTestId('usteer-debug-level').selectOption('3');
		await page.getByTestId('usteer-min-snr').fill('-72');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('usteer-restart').click();
		await page.waitForTimeout(2500);

		let st: UsteerStatus | null = null;
		for (let i = 0; i < 12; i++) {
			st = await rpc.client.call<UsteerStatus>('nuci.usteer', 'status');
			if (st.running && st.ubus_available && st.active_config?.debug_level === 3) break;
			await page.waitForTimeout(500);
		}
		expect(st?.running).toBe(true);
		expect(st?.ubus_available).toBe(true);
		expect(st?.active_config?.debug_level).toBe(3);
		expect(st?.active_config?.min_snr).toBe(-72);
	} finally {
		await ssh(`
			cat <<'EOF_UCI' > /etc/config/usteer
${origUci}EOF_UCI
			/etc/init.d/usteer restart >/dev/null 2>&1 || true
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'usteer',
	route: 'network/usteer',
	username: 'nuciusteerview',
	ready: 'usteer-refresh',
	control: {
		object: 'nuci.usteer',
		method: 'service',
		args: { action: 'restart' },
	},
});
