// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { WifiHistoryStatus } from '../../apps/nuci-app-wifihistory/src/api';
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

test('wifihistory: start collector daemon, render recorded station history, poll, and clear via UI', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	try {
		await ssh(`
			/etc/init.d/nuci-wifihistory stop >/dev/null 2>&1 || true
			mkdir -p /var/lib/nuci-wifihistory
			cat <<'EOF_HIST' > /var/lib/nuci-wifihistory/history.json
{"AA:BB:CC:DD:EE:99":{"mac":"AA:BB:CC:DD:EE:99","hostname":"nuci-lab-sta","ipv4":"192.168.1.99","network":"OpenWrtLab","ifname":"phy0-ap0","connected":false,"signal":-58,"noise":-92,"first_seen":1700000000,"last_seen":1700000600}}
EOF_HIST
		`);

		await login(page, 'status/wifihistory');
		await expect(page.getByTestId('wifihistory-table')).toContainText('AA:BB:CC:DD:EE:99');
		await expect(page.getByTestId('wifihistory-table')).toContainText('nuci-lab-sta');

		await page.getByTestId('wifihistory-start').click();
		await expect(page.getByTestId('wifihistory-stop')).toBeEnabled({ timeout: 15000 });

		const st = await rpc.client.call<WifiHistoryStatus>('nuci.wifihistory', 'status');
		expect(st.running).toBe(true);
		expect(st.history.some((s) => s.mac === 'AA:BB:CC:DD:EE:99')).toBe(true);

		// A check runs as a job of its own: rpcd keeps answering meanwhile.
		await page.getByTestId('wifihistory-poll').click();
		await expect
			.poll(async () => {
				const { check } = await rpc.client.call<WifiHistoryStatus>(
					'nuci.wifihistory',
					'status',
				);
				return check.running ? 'running' : check.rc;
			})
			.toBe(0);
		await expect(page.getByTestId('wifihistory-table')).toContainText('nuci-lab-sta');

		await page.getByTestId('wifihistory-show').selectOption('connected');
		await expect(page.getByTestId('wifihistory-table')).not.toContainText('nuci-lab-sta');
		await page.getByTestId('wifihistory-show').selectOption('all');

		await page.getByTestId('wifihistory-clear').click();
		await expect(page.getByTestId('wifihistory-table')).toContainText('nuci-lab-sta');
		await page.getByTestId('wifihistory-clear-confirm').click();
		await expect(page.getByTestId('wifihistory-table')).toContainText(
			'No devices recorded yet.',
			{ timeout: 10000 },
		);

		await page.getByTestId('wifihistory-stop').click();
		await expect(page.getByTestId('wifihistory-start')).toBeEnabled({ timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/nuci-wifihistory stop >/dev/null 2>&1 || true
			rm -f /var/lib/nuci-wifihistory/history.json
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'wifihistory',
	route: 'status/wifihistory',
	username: 'nuciwifihistoryview',
	ready: 'wifihistory-running',
	control: {
		object: 'nuci.wifihistory',
		method: 'clear',
		args: {},
	},
	extraDenied: [{ object: 'nuci.wifihistory', method: 'poll', args: {} }],
});
