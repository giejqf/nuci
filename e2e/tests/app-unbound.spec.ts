// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { UnboundStats, UnboundStatus } from '../../apps/nuci-app-unbound/src/api';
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

test('unbound: stage port 5354 & local control, save srv include, start daemon, verify live unbound-control stats', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const origUci = await ssh('cat /etc/config/unbound');
	const origSrv = await ssh('cat /etc/unbound/unbound_srv.conf');
	try {
		await ssh('/etc/init.d/unbound stop >/dev/null 2>&1 || true');

		await login(page, 'services/unbound');
		await expect(page.getByTestId('unbound-port')).toBeVisible();

		await page.getByTestId('unbound-port').fill('5354');
		await page.getByTestId('unbound-control').selectOption('1');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: 15000 });

		// Save a harmless comment to /etc/unbound/unbound_srv.conf via Files tab.
		await page.getByRole('tab', { name: 'Files' }).click();
		await expect(page.getByTestId('unbound-file-editor')).toBeVisible();
		const currentText = await page.getByTestId('unbound-file-editor').inputValue();
		await page
			.getByTestId('unbound-file-editor')
			.fill(`${currentText.trimEnd()}\n# nuci-unbound-e2e-marker\n`);
		await page.getByTestId('unbound-file-save').click();
		await expect(
			page.getByText('Saved /etc/unbound/unbound_srv.conf. Restart Unbound to use it.'),
		).toBeVisible({ timeout: 10000 });
		expect(await ssh('cat /etc/unbound/unbound_srv.conf')).toContain(
			'# nuci-unbound-e2e-marker',
		);

		// Start unbound on port 5354 and verify live unbound-control stats.
		await page.getByTestId('unbound-start').click();
		await expect(page.getByTestId('unbound-running')).toHaveText('Running', { timeout: 20000 });

		const st = await rpc.client.call<UnboundStatus>('nuci.unbound', 'status');
		expect(st.running).toBe(true);
		expect(st.has_control).toBe(true);

		let statsRes: UnboundStats | null = null;
		for (let i = 0; i < 15; i++) {
			statsRes = await rpc.client.call<UnboundStats>('nuci.unbound', 'stats');
			if (statsRes.stats.includes('total.num.queries')) break;
			await page.waitForTimeout(500);
		}
		expect(statsRes?.stats).toContain('total.num.queries');

		await page.getByRole('tab', { name: 'Status and log' }).click();
		await expect(page.getByTestId('unbound-stats-output')).toContainText('total.num.queries');
		await expect(page.getByTestId('unbound-log')).toContainText('start of service');

		await page.getByTestId('unbound-stop').click();
		await expect(page.getByTestId('unbound-running')).toHaveText('Stopped', { timeout: 15000 });
	} finally {
		await ssh(`
			/etc/init.d/unbound stop >/dev/null 2>&1 || true
			cat <<'EOF_UCI' > /etc/config/unbound
${origUci}EOF_UCI
			cat <<'EOF_SRV' > /etc/unbound/unbound_srv.conf
${origSrv}EOF_SRV
			chmod 600 /etc/unbound/unbound_srv.conf
		`);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'unbound',
	route: 'services/unbound',
	username: 'nuciunboundview',
	ready: 'unbound-port',
	config: { name: 'unbound', section: 'ub_main', option: 'listen_port', value: '5354' },
	control: {
		object: 'nuci.unbound',
		method: 'service',
		args: { action: 'start' },
	},
	extraDenied: [
		{ object: 'nuci.unbound', method: 'write_file', args: { name: 'srv', content: '#\n' } },
	],
});
