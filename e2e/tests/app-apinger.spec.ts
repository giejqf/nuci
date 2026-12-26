// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status, History } from '../../apps/nuci-app-apinger/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('apinger: staged alarms and target report a real failure, then ICMP replies and RRD updates', async ({
	page,
}) => {
	test.setTimeout(slow(240_000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('apinger');
	const initial = await rpc.client.call<Status>('nuci.apinger', 'status');
	const id = 'nuci_e2e';
	const status = () => rpc.client.call<Status>('nuci.apinger', 'status');
	async function run(action: string) {
		await rpc.client.call('nuci.apinger', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}
	try {
		expect(before[id]).toBeUndefined();
		await login(page, 'network/apinger');
		await expect(page.getByTestId('ap-target')).toBeVisible();
		const edit = (list: string, section: string) =>
			page
				.getByTestId(list)
				.locator(`[data-section="${section}"]`)
				.getByRole('button', { name: /^Edit/ })
				.click();
		const alarmsTab = page.getByRole('tab', { name: 'Alarms' });
		const targetsTab = page.getByRole('tab', { name: 'Targets' });
		const cancel = (list: string) =>
			page.getByTestId(`${list}-editor`).getByRole('button', { name: 'Cancel' }).click();
		await edit('ap-interface', 'wan');
		await page.getByTestId('ap-field-debug').check();
		await cancel('ap-interface');
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('ap-target-add').click();
		await page.getByTestId('ap-target-name').fill(id);
		await page.getByTestId('ap-field-address').fill('198.18.0.9');
		await cancel('ap-target');
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await expect(page.getByTestId('ap-target')).not.toContainText(id);
		await alarmsTab.click();
		for (const [kind, name, fields] of [
			['alarm_down', 'nuci_down', { time: '3' }],
			['alarm_delay', 'nuci_delay', { delay_low: '100', delay_high: '200' }],
			['alarm_loss', 'nuci_loss', { percent_low: '50', percent_high: '90' }],
		] as const) {
			await page.getByTestId(`ap-${kind}-add`).click();
			await page.getByTestId(`ap-${kind}-name`).fill(name);
			if (kind === 'alarm_loss') {
				await page.getByTestId('ap-field-percent_low').fill('90');
				await page.getByTestId('ap-field-percent_high').fill('50');
				await page.getByTestId(`ap-${kind}-done`).click();
				await expect(page.getByTestId(`ap-${kind}-editor`)).toBeVisible();
			}
			for (const [k, v] of Object.entries(fields))
				await page.getByTestId(`ap-field-${k}`).fill(v);
			await page.getByTestId(`ap-${kind}-done`).click();
			await expect(page.getByTestId(`ap-${kind}-editor`)).not.toBeVisible();
		}
		await targetsTab.click();
		await edit('ap-interface', 'wan');
		await page.getByTestId('ap-field-enabled').check();
		await page.getByTestId('ap-field-status_interval').fill('1');
		await page.getByTestId('ap-field-rrd_interval').fill('1');
		await page.getByTestId('ap-interface-done').click();
		await page.getByTestId('ap-target-add').click();
		await page.getByTestId('ap-target-name').fill(id);
		await page.getByTestId('ap-field-interface').selectOption('wan');
		await page.getByTestId('ap-field-address').fill('bad.example');
		await page.getByTestId('ap-target-done').click();
		await expect(page.getByTestId('ap-target-editor')).toBeVisible();
		await page.getByTestId('ap-field-address').fill('198.18.0.9');
		for (const k of ['avg_delay_samples', 'avg_loss_samples', 'avg_loss_delay_samples'])
			await page.getByTestId(`ap-field-${k}`).fill('2');
		for (const k of ['down', 'delay', 'loss'])
			await page.getByTestId(`ap-field-alarm_${k}`).selectOption(`nuci_${k}`);
		await page.getByTestId('ap-field-rrd').check();
		await page.getByTestId('ap-target-done').click();
		expect(await rpc.uci.getAll('apinger')).toEqual(before);
		await apply();
		await run('restart');
		await expect
			.poll(async () => (await status()).targets.find((t) => t.target === id)?.alarms ?? [], {
				timeout: slow(45000),
			})
			.toContain('nuci_down');
		const row = page.getByTestId('ap-status-row').filter({ hasText: id });
		await expect(row).toContainText('nuci_down');
		await edit('ap-target', id);
		await page.getByTestId('ap-field-address').fill('10.0.2.2');
		await cancel('ap-target');
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await edit('ap-target', id);
		await page.getByTestId('ap-field-address').fill('10.0.2.2');
		await page.getByTestId('ap-target-done').click();
		await apply();
		await run('restart');
		await expect
			.poll(
				async () => (await status()).targets.find((t) => t.target === id)?.received ?? 0,
				{ timeout: slow(45000) },
			)
			.toBeGreaterThan(3);
		await expect
			.poll(async () => (await status()).targets.find((t) => t.target === id)?.latency ?? 0, {
				timeout: slow(30000),
			})
			.toBeGreaterThan(0);
		await expect
			.poll(
				async () =>
					(await status()).targets.find((t) => t.target === id)?.alarms ?? ['pending'],
				{ timeout: slow(30000) },
			)
			.toEqual([]);
		await expect(row).toContainText('10.0.2.2');
		await expect
			.poll(
				async () =>
					(
						await rpc.client.call<History>('nuci.apinger', 'history', {
							target: id,
							span: 300,
						})
					).updated ?? 0,
				{ timeout: slow(30000) },
			)
			.toBeGreaterThan(0);
		await page.getByRole('tab', { name: 'History' }).click();
		await page.getByTestId('ap-history-target').selectOption(id);
		await page.getByTestId('ap-history-period').selectOption('300');
		await expect(page.getByTestId('ap-delay-chart')).toBeVisible();
		await expect(page.getByTestId('ap-loss-chart')).toBeVisible();
		await run('stop');
		await expect
			.poll(async () => (await status()).instances.some((i) => i.running))
			.toBe(false);
		await expect(
			rpc.client.call('nuci.apinger', 'history', { target: '../shadow', span: 300 }),
		).rejects.toThrow();
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'apinger', before);
		await rpc.uci.apply(false);
		await run(initial.enabled ? 'enable' : 'disable');
		if (initial.instances.some((i) => i.running)) await run('start');
		await rpc.file.exec('/bin/rm', ['-f', `/apinger/rrd/apinger-target-${id}.rrd`]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'apinger',
	route: 'network/apinger',
	username: 'e2eapview',
	ready: 'ap-running',
	readonlyDialog: { open: 'ap-interface-edit-wan', field: 'ap-field-status_interval' },
	control: { object: 'nuci.apinger', method: 'service', args: { action: 'stop' } },
	config: { name: 'apinger', section: 'wan', option: 'debug', value: '1' },
});
