// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import type { Status, Log } from '../../apps/nuci-app-openlist/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

type Rpc = ReturnType<typeof createRpc>;
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

async function apply(page: Page) {
	await page.getByTestId('apply-apply').click();
	await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120_000) });
}

/** Apply this session's changes; rpcd refuses an apply without any. */
async function applyStaged(rpc: Rpc) {
	if (Object.keys(await rpc.uci.changes()).length) await rpc.uci.apply(false);
}

/** The code in the answer of OpenList's public API, 0 without one. */
async function answers(rpc: Rpc, port: number): Promise<number> {
	const r = await rpc.file.exec('/bin/uclient-fetch', [
		'-q',
		'-T',
		'2',
		'-O',
		'-',
		`http://127.0.0.1:${port}/api/public/settings`,
	]);
	try {
		return (JSON.parse(r.stdout ?? '') as { code?: number }).code ?? 0;
	} catch {
		return 0;
	}
}

test('openlist: settings reach the generated configuration and the running backend', async ({
	page,
}) => {
	test.setTimeout(slow(240_000));
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('openlist');
	const initial = await rpc.client.call<Status>('nuci.openlist', 'status');
	async function run(action: string) {
		await rpc.client.call('nuci.openlist', 'service', { action });
		await expect
			.poll(
				async () => (await rpc.client.call<Status>('nuci.openlist', 'status')).job.running,
				{ timeout: slow(60_000) },
			)
			.toBe(false);
	}
	try {
		await run('stop');
		// A database without an administrator, as after the first installation.
		await rpc.file.exec('/bin/rm', ['-rf', '/etc/openlist']);
		await rpc.uci.set('openlist', 'config', { enabled: '0', listen_http_port: '5244' });
		await applyStaged(rpc);
		await login(page, 'services/openlist');
		const running = page.getByTestId('ol-running');
		await expect(running).toHaveText('Stopped');
		// The init script starts nothing while the option is off.
		await expect(page.getByTestId('ol-off')).toBeVisible();
		await expect(page.getByTestId('ol-start')).toBeDisabled();

		const port = page.getByTestId('ol-listen_http_port');
		await port.fill('0');
		await expect(page.getByText('Enter a port between 1 and 65535.')).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await port.fill('15244');
		await page.getByTestId('ol-listen_addr').fill('127.0.0.1');
		await page.getByTestId('ol-enabled').check();
		// HTTPS asks for its files; without them nothing is applied.
		await page.getByTestId('ol-https').check();
		await page.getByTestId('ol-listen_cert_file').fill('relative.crt');
		await expect(page.getByText('Enter an absolute file path without "..".')).toBeVisible();
		await page.getByTestId('ol-https').uncheck();
		await tab(page, 'Website');
		await page.getByTestId('ol-site_login_expire').fill('24');
		await page.getByTestId('ol-site_max_connections').fill('64');
		await tab(page, 'Database');
		await expect(page.getByTestId('ol-db_host')).toHaveCount(0);
		await page.getByTestId('ol-db_type').selectOption('mysql');
		await expect(page.getByTestId('ol-db_host')).toBeVisible();
		await page.getByTestId('ol-db_type').selectOption('sqlite3');
		expect(await rpc.uci.get('openlist', 'config', 'listen_http_port')).toBe('5244');
		await apply(page);
		expect(await rpc.uci.get('openlist', 'config', 'listen_http_port')).toBe('15244');

		// An apply does not start a stopped service.
		await expect(running).toHaveText('Stopped');
		await page.getByTestId('ol-start').click();
		await expect(running).toHaveText('Running', { timeout: slow(60_000) });
		await expect.poll(() => answers(rpc, 15244), { timeout: slow(90_000) }).toBe(200);
		const generated = JSON.parse(
			(await rpc.file.read('/etc/openlist/config.json')) ?? '{}',
		) as {
			scheme: { http_port: number; https_port: number; address: string };
			token_expires_in: number;
			max_connections: number;
			database: { type: string };
		};
		expect(generated.scheme.http_port).toBe(15244);
		expect(generated.scheme.https_port).toBe(-1);
		expect(generated.scheme.address).toBe('127.0.0.1');
		expect(generated.token_expires_in).toBe(24);
		expect(generated.max_connections).toBe(64);
		expect(generated.database.type).toBe('sqlite3');

		// Nobody owns this installation yet: the page says so until somebody does.
		await expect(page.getByTestId('ol-setup')).toBeVisible({ timeout: slow(30_000) });
		await rpc.file.exec('/bin/uclient-fetch', [
			'-q',
			'-O',
			'-',
			'--header=Content-Type: application/json',
			'--post-data={"username":"admin","password":"synthetic-e2e-1"}',
			'http://127.0.0.1:15244/api/public/init/setup',
		]);
		await expect(page.getByTestId('ol-setup')).toHaveCount(0, { timeout: slow(30_000) });

		await tab(page, 'Log');
		await expect(page.getByTestId('ol-log')).toContainText('start HTTP server', {
			timeout: slow(30_000),
		});
		const log = await rpc.client.call<Log>('nuci.openlist', 'log');
		expect(log.exists).toBe(true);
		expect(log.text.length).toBeLessThanOrEqual(65536);
		expect(log.text).not.toContain('\u001b');

		// A running OpenList takes over applied settings (the stock reload does not do that).
		await tab(page, 'Access');
		await port.fill('15245');
		await apply(page);
		await expect.poll(() => answers(rpc, 15245), { timeout: slow(90_000) }).toBe(200);
		await expect(running).toHaveText('Running');

		// Switching it off in the settings stops it.
		await page.getByTestId('ol-enabled').uncheck();
		await apply(page);
		await expect(running).toHaveText('Stopped', { timeout: slow(60_000) });
		await expect(page.getByTestId('ol-start')).toBeDisabled();

		for (const action of ['start; reboot', 'stop\nstart', 'reload'])
			await expect(rpc.client.call('nuci.openlist', 'service', { action })).rejects.toThrow();
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'openlist', before);
		await applyStaged(rpc);
		await rpc.file.exec('/bin/rm', ['-rf', '/etc/openlist']);
		await run(initial.enabled ? 'enable' : 'disable');
		if (initial.running) await run('start');
		await rpc.session.logout();
	}
});

appChecks({
	id: 'openlist',
	route: 'services/openlist',
	username: 'e2eolview',
	ready: 'ol-running',
	readonlyControls: ['ol-start', 'ol-stop', 'ol-restart', 'ol-http', 'ol-https'],
	control: { object: 'nuci.openlist', method: 'service', args: { action: 'stop' } },
	extraDenied: [{ object: 'file', method: 'read', args: { path: '/etc/openlist/config.json' } }],
	config: { name: 'openlist', section: 'config', option: 'debug', value: '1' },
});
