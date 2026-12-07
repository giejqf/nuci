// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import type { Status, Log } from '../../apps/nuci-app-openlist/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

test('openlist: settings cancel locally, apply to generated configuration and serve the real backend', async ({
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
		await login(page, 'services/openlist');
		await page.getByTestId('ol-edit').click();
		await page.getByTestId('ol-listen_http_port').fill('15244');
		await page.getByTestId('ol-cancel').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('ol-edit').click();
		await page.getByTestId('ol-listen_http_port').fill('0');
		await page.getByTestId('ol-done').click();
		await expect(page.getByTestId('ol-modal')).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('ol-listen_http_port').fill('15244');
		await page.getByTestId('ol-listen_addr').fill('127.0.0.1');
		// Unset TLS port uses the backend's disabled default; it must not block Done.
		await page.getByTestId('ol-listen_https_port').fill('');
		await page.getByTestId('ol-enabled').check();
		await page.getByTestId('ol-log_enable').check();
		await page.getByTestId('ol-site_login_expire').fill('24');
		await page.getByTestId('ol-site_max_connections').fill('64');
		await page.getByTestId('ol-done').click();
		expect(await rpc.uci.get('openlist', 'config', 'listen_http_port')).toBe(
			before.config?.listen_http_port,
		);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120_000) });
		expect(await rpc.uci.get('openlist', 'config', 'listen_http_port')).toBe('15244');
		await page.getByTestId('ol-restart').click();
		await expect(page.getByTestId('ol-state')).toHaveText('Running', { timeout: slow(60_000) });
		await expect
			.poll(
				async () => {
					const r = await rpc.file.exec('/bin/uclient-fetch', [
						'-q',
						'-T',
						'2',
						'-O',
						'-',
						'http://127.0.0.1:15244/api/public/settings',
					]);
					try {
						return (JSON.parse(r.stdout ?? '{}') as { code?: number }).code;
					} catch {
						return 0;
					}
				},
				{ timeout: slow(90_000) },
			)
			.toBe(200);
		const generated = JSON.parse(
			(await rpc.file.read('/etc/openlist/config.json')) ?? '{}',
		) as {
			scheme: { http_port: number; https_port: number; address: string };
			token_expires_in: number;
			max_connections: number;
		};
		expect(generated.scheme.http_port).toBe(15244);
		expect(generated.scheme.https_port).toBe(-1);
		expect(generated.scheme.address).toBe('127.0.0.1');
		expect(generated.token_expires_in).toBe(24);
		expect(generated.max_connections).toBe(64);
		const logs = await rpc.client.call<Log>('nuci.openlist', 'log');
		expect(logs.text.length).toBeLessThanOrEqual(65536);
		expect(logs.exists).toBe(true);
		await page.getByTestId('ol-show-log').click();
		await expect(page.getByTestId('ol-log')).toBeVisible();
		await page.getByTestId('ol-stop').click();
		await expect(page.getByTestId('ol-state')).toHaveText('Stopped', { timeout: slow(60_000) });
		await expect(
			rpc.client.call('nuci.openlist', 'service', { action: 'start; reboot' }),
		).rejects.toThrow();
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'openlist', before);
		await rpc.uci.apply(false);
		await run(initial.enabled ? 'enable' : 'disable');
		if (initial.running) await run('start');
		await rpc.session.logout();
	}
});

appChecks({
	id: 'openlist',
	route: 'services/openlist',
	username: 'e2eolview',
	ready: 'ol-port',
	readonlyDialog: { open: 'ol-edit', field: 'ol-listen_addr' },
	control: { object: 'nuci.openlist', method: 'service', args: { action: 'stop' } },
	extraDenied: [{ object: 'file', method: 'read', args: { path: '/etc/openlist/config.json' } }],
	config: { name: 'openlist', section: 'config', option: 'debug', value: '1' },
});
