// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { TailscaleStatus } from '../../apps/nuci-app-tailscale-community/src/api';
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

test('Tailscale: staged daemon port UCI, start tailscaled, verify live tailscale status --json and stop', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	await ssh('cp -p /etc/config/tailscale /tmp/nuci-e2e-tailscale');
	try {
		await ssh('/etc/init.d/tailscale stop >/dev/null 2>&1 || true');

		await login(page, 'network/tailscale');
		await expect(page.getByTestId('tailscale-running')).toBeVisible();

		// Stage custom UDP port 41642 via host UCI apply bar.
		await page.getByRole('tab', { name: 'Advanced' }).click();
		const port = page.getByTestId('tailscale-port');
		await port.fill('70000');
		await expect(page.locator('main').getByText('The value is out of range.')).toBeVisible();
		await port.fill('41642');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		// Start tailscaled via UI and verify live tailscale status --json version & backend state.
		await page.getByRole('tab', { name: 'Status' }).click();
		await page.getByTestId('tailscale-start').click();
		await expect(page.getByTestId('tailscale-stop')).toBeEnabled({ timeout: 20000 });
		await expect(page.getByTestId('tailscale-version')).toContainText('1.106', {
			timeout: 15000,
		});
		await expect(page.getByTestId('tailscale-backend-state')).toContainText(
			/Not signed in|Disconnected|Starting/,
		);

		const st = await rpc.client.call<TailscaleStatus>('nuci.tailscale-community', 'status');
		expect(st.running).toBe(true);
		expect(st.version).toContain('1.106');
		expect(['NeedsLogin', 'NoState', 'Stopped', 'Running', 'Starting']).toContain(
			st.backend_state,
		);

		// Preferences go to the daemon at once, and only the changed ones.
		await page.getByRole('tab', { name: 'Preferences' }).click();
		const save = page.getByTestId('tailscale-apply-prefs');
		await expect(save).toBeDisabled();
		await page.getByTestId('tailscale-pref-accept_routes').click();
		await save.click();
		await expect(save).toBeDisabled({ timeout: 20000 });
		await expect(page.getByTestId('tailscale-pref-accept_routes')).toBeChecked();
		await expect
			.poll(
				async () =>
					(await rpc.client.call<TailscaleStatus>('nuci.tailscale-community', 'status'))
						.prefs,
				{ timeout: 20000 },
			)
			.toEqual({ ...st.prefs, accept_routes: true });
		await page.getByTestId('tailscale-pref-accept_routes').click();
		await save.click();
		await expect(save).toBeDisabled({ timeout: 20000 });
		await expect(page.getByTestId('tailscale-pref-accept_routes')).not.toBeChecked();

		// Stop tailscaled via UI.
		await page.getByTestId('tailscale-stop').click();
		await expect(page.getByTestId('tailscale-start')).toBeEnabled({ timeout: 20000 });
	} finally {
		await ssh(`
			/etc/init.d/tailscale stop >/dev/null 2>&1 || true
			mv /tmp/nuci-e2e-tailscale /etc/config/tailscale
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'tailscale-community',
	route: 'network/tailscale',
	username: 'nucitsview',
	ready: 'tailscale-running',
	control: {
		object: 'nuci.tailscale-community',
		method: 'service',
		args: { action: 'start' },
	},
	extraDenied: [
		{ object: 'nuci.tailscale-community', method: 'action', args: { op: 'down' } },
		{ object: 'nuci.tailscale-community', method: 'login_url', args: {} },
		{
			object: 'nuci.tailscale-community',
			method: 'apply_prefs',
			args: { accept_routes: false },
		},
	],
});
