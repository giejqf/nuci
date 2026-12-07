// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { StrongSwanStatus } from '../../apps/nuci-app-strongswan-swanctl/src/api';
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

test('strongSwan IPsec: staged ipsec UCI, start charon daemon, verify live swanmon version/stats and stop', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/ipsec');
	try {
		await ssh('/etc/init.d/swanctl stop >/dev/null 2>&1 || true');

		await login(page, 'network/strongswan-swanctl');
		await expect(page.getByTestId('strongswan-refresh')).toBeVisible();

		// Initialize General section and add a proposal via host UCI apply bar.
		await page.getByRole('tab', { name: 'General' }).click();
		if (await page.getByTestId('strongswan-init-general').isVisible()) {
			await page.getByTestId('strongswan-init-general').click();
		}
		await page.getByTestId('strongswan-debug').selectOption('1');

		await page.getByRole('tab', { name: 'Proposals' }).click();
		await page.getByTestId('strongswan-new-proposal').fill('ike_lab');
		await page.getByTestId('strongswan-add-proposal').click();

		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		// Start strongSwan charon via UI and inspect live swanmon telemetry on Status tab.
		await page.getByRole('tab', { name: 'Status & SAs' }).click();
		await page.getByTestId('strongswan-start').click();
		await expect(page.getByTestId('strongswan-stop')).toBeVisible({ timeout: 20000 });
		await expect(page.getByTestId('strongswan-stats')).toContainText('charon', {
			timeout: 15000,
		});

		const st = await rpc.client.call<StrongSwanStatus>('nuci.strongswan-swanctl', 'status');
		expect(st.running).toBe(true);
		expect(st.version?.daemon).toBe('charon');
		expect(st.version?.version).toBeTruthy();

		// Stop charon via UI.
		await page.getByTestId('strongswan-stop').click();
		await expect(page.getByTestId('strongswan-start')).toBeVisible({ timeout: 20000 });
	} finally {
		await ssh(`
			/etc/init.d/swanctl stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/ipsec
${origUci}EOF_UCI
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'strongswan-swanctl',
	route: 'network/strongswan-swanctl',
	username: 'nuciswanview',
	ready: 'strongswan-refresh',
	control: {
		object: 'nuci.strongswan-swanctl',
		method: 'service',
		args: { action: 'start' },
	},
});
