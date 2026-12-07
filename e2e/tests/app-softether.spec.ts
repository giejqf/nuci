// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { SoftEtherStatus } from '../../apps/nuci-app-softether/src/api';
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

test('SoftEther VPN: start client, create/delete virtual adapter, inspect live vpncmd account and service controls', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	try {
		await ssh('/etc/init.d/softethervpnclient stop >/dev/null 2>&1 || true');

		await login(page, 'status/softether');
		await expect(page.getByTestId('softether-start')).toBeVisible();
		await page.getByTestId('softether-start').click();
		await expect(page.getByTestId('softether-stop')).toBeVisible({ timeout: 15000 });

		// Create a virtual adapter through the NuCI UI.
		await page.getByTestId('softether-nic-input').fill('nuci0');
		await page.getByTestId('softether-nic-create').click();
		await expect(page.getByTestId('softether-nics-table')).toContainText('nuci0', {
			timeout: 10000,
		});

		// Create a real SoftEther account via vpncmd bound to nuci0 and verify the UI displays it.
		await ssh(
			'/usr/bin/vpncmd localhost /client /csv /cmd:accountcreate nuci-vpn /SERVER:127.0.0.1:443 /HUB:CORPHUB /USERNAME:labuser /NICNAME:nuci0 >/dev/null',
		);

		await page.getByTestId('softether-refresh').click();
		await expect(page.getByTestId('softether-accounts')).toContainText('nuci-vpn', {
			timeout: 10000,
		});
		await expect(page.getByTestId('softether-accounts')).toContainText('CORPHUB');
		await expect(page.getByTestId('softether-accounts')).toContainText('127.0.0.1:443');

		// Verify RPC status reflects live NIC and account.
		const st = await rpc.client.call<SoftEtherStatus>('nuci.softether', 'status');
		expect(st.running).toBe(true);
		expect(st.nics.some((n) => n.name === 'nuci0')).toBe(true);
		expect(st.accounts.some((a) => a.name === 'nuci-vpn' && a.hub === 'CORPHUB')).toBe(true);

		// Remove account then delete adapter through UI.
		await ssh('/usr/bin/vpncmd localhost /client /csv /cmd:accountdelete nuci-vpn >/dev/null');
		await page.getByTestId('softether-nic-delete-nuci0').click();
		await expect(page.getByTestId('softether-nics-table')).toHaveCount(0, { timeout: 10000 });

		// Stop client via UI.
		await page.getByTestId('softether-stop').click();
		await expect(page.getByTestId('softether-start')).toBeVisible({ timeout: 15000 });
	} finally {
		await ssh(`
			/usr/bin/vpncmd localhost /client /csv /cmd:accountdelete nuci-vpn >/dev/null 2>&1 || true
			/usr/bin/vpncmd localhost /client /csv /cmd:nicdelete nuci0 >/dev/null 2>&1 || true
			/etc/init.d/softethervpnclient stop >/dev/null 2>&1 || true
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'softether',
	route: 'status/softether',
	username: 'nuciseview',
	ready: 'softether-refresh',
	control: {
		object: 'nuci.softether',
		method: 'service',
		args: { action: 'start' },
	},
	extraDenied: [
		{ object: 'nuci.softether', method: 'nic_create', args: { name: 'denied0' } },
		{ object: 'nuci.softether', method: 'nic_delete', args: { name: 'denied0' } },
	],
});
