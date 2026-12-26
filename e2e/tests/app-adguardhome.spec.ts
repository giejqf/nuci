// SPDX-License-Identifier: Apache-2.0
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import type { Status } from '../../apps/nuci-app-adguardhome/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

test('adguardhome: cancelled settings stay local; applied runtime settings reach the real service', async ({
	page,
}) => {
	test.setTimeout(slow(180_000));
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('adguardhome');
	const initial = await rpc.client.call<Status>('nuci.adguardhome', 'status');
	async function run(action: string) {
		await rpc.client.call('nuci.adguardhome', 'service', { action });
		await expect
			.poll(
				async () =>
					(await rpc.client.call<Status>('nuci.adguardhome', 'status')).job.running,
				{ timeout: slow(60_000) },
			)
			.toBe(false);
	}
	try {
		await login(page, 'services/adguardhome');
		await page.getByTestId('agh-edit').click();
		await page.getByTestId('agh-maxprocs').fill('3');
		await page.getByTestId('agh-cancel').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('agh-edit').click();
		await page.getByTestId('agh-config-input').fill('/etc/adguardhome.yaml');
		await page.getByTestId('agh-done').click();
		await expect(
			page.getByText(
				'Use a .yaml or .yml file in its own directory, such as /etc/adguardhome/adguardhome.yaml.',
			),
		).toBeVisible();
		await page.getByTestId('agh-config-input').fill(String(before.config?.config_file));
		await page.getByTestId('agh-verbose').check();
		await page.getByTestId('agh-maxprocs').fill('1');
		const a11y = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
		expect(
			a11y.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await page.getByTestId('agh-done').click();
		expect(await rpc.uci.get('adguardhome', 'config', 'verbose')).toBe(before.config?.verbose);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120_000) });
		expect(await rpc.uci.get('adguardhome', 'config', 'maxprocs')).toBe('1');
		await page.getByTestId('agh-restart').click();
		await expect(page.getByTestId('agh-running')).toHaveText('Running', {
			timeout: slow(60_000),
		});
		await waitForHttp();
		await expect(page.getByTestId('agh-web')).toHaveAttribute(
			'href',
			`http://127.0.0.1:${(await rpc.client.call<Status>('nuci.adguardhome', 'status')).web_port}/`,
		);
		await page.getByTestId('agh-stop').click();
		await expect(page.getByTestId('agh-running')).toHaveText('Stopped', {
			timeout: slow(60_000),
		});
		await expect(
			rpc.client.call('nuci.adguardhome', 'service', { action: 'start; reboot' }),
		).rejects.toThrow();
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'adguardhome', before);
		await rpc.uci.apply(false);
		await run(initial.enabled ? 'enable' : 'disable');
		if (initial.running) await run('start');
		await rpc.session.logout();
	}
	async function waitForHttp() {
		await expect
			.poll(
				async () => {
					const r = await rpc.file.exec('/bin/uclient-fetch', [
						'-q',
						'-T',
						'2',
						'-O',
						'-',
						'http://127.0.0.1:3000/',
					]);
					return r.stdout ?? '';
				},
				{ timeout: slow(60_000) },
			)
			.toContain('AdGuard');
	}
});

appChecks({
	id: 'adguardhome',
	route: 'services/adguardhome',
	username: 'e2eaghview',
	ready: 'agh-config',
	readonlyDialog: { open: 'agh-edit', field: 'agh-config-input' },
	control: { object: 'nuci.adguardhome', method: 'service', args: { action: 'stop' } },
	config: { name: 'adguardhome', section: 'config', option: 'verbose', value: '1' },
});
