// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { WifiScheduleStatus } from '../../apps/nuci-app-wifischedule/src/api';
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

test('wifischedule: enable global & Businesshours schedule via UCI, apply cron, verify live /etc/crontabs/root entries', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/wifi_schedule');
	try {
		await login(page, 'network/wifischedule');
		await expect(page.getByTestId('wifischedule-enabled')).toBeVisible();

		await page.getByTestId('wifischedule-enabled').check();
		await page.getByTestId('wifischedule-entry-enabled-0').check();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		await page.getByTestId('wifischedule-sync-cron').click();
		await expect(page.getByTestId('wifischedule-cron-list')).toContainText('wifi_schedule.sh', {
			timeout: 15000,
		});

		const st = await rpc.client.call<WifiScheduleStatus>('nuci.wifischedule', 'status');
		expect(st.cron_entries.length).toBeGreaterThan(0);
		expect(st.cron_entries.join('\n')).toContain('wifi_schedule.sh');
	} finally {
		await ssh(`
			cat <<'EOF_UCI' > /etc/config/wifi_schedule
${origUci}EOF_UCI
			/usr/bin/wifi_schedule.sh cron >/dev/null 2>&1 || true
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'wifischedule',
	route: 'network/wifischedule',
	username: 'nuciwifischeduleview',
	ready: 'wifischedule-refresh',
	control: {
		object: 'nuci.wifischedule',
		method: 'action',
		args: { op: 'cron' },
	},
});
