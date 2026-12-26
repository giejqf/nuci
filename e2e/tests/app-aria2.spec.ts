// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status, Report } from '../../apps/nuci-app-aria2/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const origin = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;
test('aria2: local drafts apply to native settings, disable DHT and download through authenticated RPC', async ({
	page,
}) => {
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint: origin + '/ubus', storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('aria2');
	const initial = await rpc.client.call<Status>('nuci.aria2', 'status');
	const base = `/tmp/nuci-e2e-aria2-${Date.now()}`;
	let token = '';
	const status = () => rpc.client.call<Status>('nuci.aria2', 'status');
	async function exec(bin: string, args: string[]) {
		const r = await rpc.file.exec(bin, args);
		expect(r.code, r.stderr).toBe(0);
		return r;
	}
	async function run(action: string) {
		await rpc.client.call('nuci.aria2', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
	}
	async function native<T>(
		method: string,
		params: unknown[] = [],
		port = 16800,
		auth = token,
	): Promise<T> {
		// uclient POST bodies are chunked; use Aria2's documented GET encoding for this oracle.
		const query = new URLSearchParams({
			method,
			id: 'nuci-test',
			params: Buffer.from(JSON.stringify(['token:' + auth, ...params])).toString('base64'),
		});
		const r = await exec('/bin/uclient-fetch', [
			'-q',
			'-T',
			'3',
			'-O',
			'-',
			`http://127.0.0.1:${port}/jsonrpc?${query}`,
		]);
		const result = JSON.parse(r.stdout ?? '{}') as { result: T; error?: unknown };
		expect(result.error).toBeUndefined();
		return result.result;
	}
	try {
		await exec('/bin/mkdir', ['-p', base + '/downloads']);
		await exec('/bin/chown', ['aria2:aria2', base + '/downloads']);
		await login(page, 'services/aria2');
		await expect(page.getByTestId('aria2-config')).toBeVisible();
		await page.getByTestId('aria2-edit-main').click();
		await page.getByTestId('aria2-field-dir').fill(base + '/cancelled');
		await page.getByTestId('aria2-cancel').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('aria2-add').click();
		await page.getByTestId('aria2-name').fill('cancelled');
		await page.getByTestId('aria2-group').selectOption('rpc');
		await page.getByTestId('aria2-generate').click();
		expect(await page.getByTestId('aria2-field-rpc_secret').inputValue()).toMatch(
			/^[a-f0-9]{64}$/,
		);
		await expect(page.getByTestId('aria2-field-rpc_secret')).toHaveAttribute(
			'type',
			'password',
		);
		await page.getByTestId('aria2-reveal').click();
		await expect(page.getByTestId('aria2-field-rpc_secret')).toHaveAttribute('type', 'text');
		await page.getByTestId('aria2-reveal').click();
		await page.getByTestId('aria2-cancel').click();
		await expect(page.getByTestId('aria2-instance')).toHaveCount(
			Object.values(before).filter((s) => s['.type'] === 'aria2').length,
		);
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('aria2-edit-main').click();
		await page.getByTestId('aria2-field-enabled').selectOption('1');
		await page.getByTestId('aria2-field-dir').fill(base + '/downloads');
		await page.getByTestId('aria2-field-config_dir').fill(base + '/state');
		await page.getByTestId('aria2-field-enable_logging').selectOption('1');
		await page.getByTestId('aria2-field-log').fill(base + '/aria2.log');
		await page.getByTestId('aria2-field-save_session_interval').fill('1');
		await page.getByTestId('aria2-group').selectOption('rpc');
		await page.getByTestId('aria2-field-rpc_listen_port').fill('80');
		await page.getByTestId('aria2-done').click();
		await expect(page.getByTestId('aria2-error')).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('aria2-field-rpc_listen_port').fill('16800');
		await page.getByTestId('aria2-generate').click();
		token = await page.getByTestId('aria2-field-rpc_secret').inputValue();
		await page.getByTestId('aria2-group').selectOption('bt');
		for (const key of ['enable_dht', 'enable_dht6', 'bt_enable_lpd'])
			await page.getByTestId('aria2-field-' + key).selectOption('false');
		await page.getByTestId('aria2-group').selectOption('general');
		await page.getByTestId('aria2-field-user').fill('-e x');
		await page.getByTestId('aria2-done').click();
		await expect(page.getByTestId('aria2-error')).toBeVisible();
		await page.getByTestId('aria2-field-user').fill('aria2');
		await page.getByTestId('aria2-group').selectOption('http');
		await page
			.getByTestId('aria2-field-header')
			.getByRole('textbox')
			.last()
			.fill('X-Nuci-Test: private-header');
		await page.getByTestId('aria2-group').selectOption('advanced');
		const extras = page.getByTestId('aria2-field-extra_settings');
		await extras.getByRole('textbox').last().fill('rpc-listen-all=false');
		await extras.getByRole('button', { name: 'Add entry', exact: true }).click();
		await page.getByTestId('aria2-done').click();
		await expect(page.getByTestId('aria2-editor')).not.toBeVisible();
		expect(await rpc.uci.getAll('aria2')).toEqual(before);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await run('restart');
		await expect(page.getByTestId('aria2-running')).toHaveText('Running', {
			timeout: slow(60000),
		});
		const config = await rpc.client.call<Report>('nuci.aria2', 'report', {
			instance: 'main',
			kind: 'config',
		});
		expect(config.text).toContain('enable-dht=false');
		expect(config.text).toContain('enable-dht6=false');
		expect(config.text).toContain('rpc-listen-port=16800');
		expect(config.text).not.toContain(token);
		expect(config.text).not.toContain('private-header');
		await expect(async () => {
			const options = await native<Record<string, string>>('aria2.getGlobalOption');
			expect(options['enable-dht']).toBe('false');
			expect(options['enable-dht6']).toBe('false');
			// Not `"X-Nuci-Test: …"`, as the init script writes the list `header`.
			expect(options.header?.trim()).toBe('X-Nuci-Test: private-header');
		}).toPass({ timeout: slow(60000), intervals: [500, 1000, 2000] });
		const gid = await native<string>('aria2.addUri', [
			['http://127.0.0.1/nuci/index.html?private-test-token=hidden'],
			{ pause: 'true', out: 'index.html' },
		]);
		await native('aria2.saveSession');
		await page.getByTestId('aria2-report-kind').selectOption('session');
		await expect(page.getByTestId('aria2-report')).toBeVisible();
		const saved = await rpc.client.call<Report>('nuci.aria2', 'report', {
			instance: 'main',
			kind: 'session',
		});
		expect(saved.exists).toBe(true);
		expect(saved.text).not.toContain('private-test-token');
		expect(saved.text).not.toContain(token);
		await native('aria2.unpause', [gid]);
		await expect
			.poll(
				async () => (await native<{ status: string }>('aria2.tellStatus', [gid])).status,
				{ timeout: slow(60000) },
			)
			.toBe('complete');
		expect(await rpc.file.read(base + '/downloads/index.html')).toBe(
			await (await page.request.get(origin + '/nuci/index.html')).text(),
		);
		await page.getByTestId('aria2-report-kind').selectOption('config');
		await expect(page.getByTestId('aria2-report')).toContainText('enable-dht=false');
		await expect(page.getByTestId('aria2-report')).not.toContainText(token);
		await page.getByTestId('aria2-report-kind').selectOption('log');
		await expect(page.getByTestId('aria2-report')).toBeVisible();
		expect(
			(
				await rpc.client.call<Report>('nuci.aria2', 'report', {
					instance: 'main',
					kind: 'log',
				})
			).text,
		).not.toContain('private-test-token');
		// A second real instance also exercises named Add and numeric port collision checks.
		expect(before.nuci_worker).toBeUndefined();
		await page.getByTestId('aria2-add').click();
		await page.getByTestId('aria2-name').fill('nuci_worker');
		await page.getByTestId('aria2-field-enabled').selectOption('1');
		await page.getByTestId('aria2-field-dir').fill(base + '/downloads');
		await page.getByTestId('aria2-field-config_dir').fill(base + '/state');
		await page.getByTestId('aria2-group').selectOption('rpc');
		await page.getByTestId('aria2-field-rpc_listen_port').fill('016800');
		await page.getByTestId('aria2-generate').click();
		const secondaryToken = await page.getByTestId('aria2-field-rpc_secret').inputValue();
		await page.getByTestId('aria2-group').selectOption('bt');
		for (const key of ['enable_dht', 'enable_dht6', 'bt_enable_lpd'])
			await page.getByTestId('aria2-field-' + key).selectOption('false');
		await page.getByTestId('aria2-done').click();
		await expect(page.getByTestId('aria2-editor')).toBeVisible();
		await expect(page.getByTestId('aria2-group')).toHaveValue('rpc');
		await page.getByTestId('aria2-field-rpc_listen_port').fill('16801');
		await page.getByTestId('aria2-done').click();
		await expect(page.getByTestId('aria2-editor')).toBeVisible();
		await expect(page.getByTestId('aria2-group')).toHaveValue('general');
		await page.getByTestId('aria2-field-config_dir').fill(base + '/worker-state');
		await page.getByTestId('aria2-done').click();
		expect((await rpc.uci.getAll('aria2')).nuci_worker).toBeUndefined();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await run('restart');
		await expect(async () => {
			expect(
				(await status()).instances
					.filter((i) => i.running)
					.map((i) => i.name)
					.sort(),
			).toEqual(['main', 'nuci_worker']);
			expect(
				(await native<{ version: string }>('aria2.getVersion', [], 16801, secondaryToken))
					.version,
			).toMatch(/^\d+\./);
		}).toPass({ timeout: slow(60000) });
		for (const path of [
			base + '/state/aria2.conf.main',
			base + '/worker-state/aria2.conf.nuci_worker',
		]) {
			const file = await rpc.file.stat(path);
			expect(file.mode & 0o777).toBe(0o600);
		}
		// The page offers the action that changes the state: both, from either one.
		for (let i = 0; i < 2; i++) {
			const enabled = (await status()).enabled;
			await page.getByTestId(enabled ? 'aria2-disable' : 'aria2-enable').click();
			await expect.poll(async () => (await status()).enabled).toBe(!enabled);
		}
		await page.getByTestId('aria2-stop').click();
		await expect(page.getByTestId('aria2-running')).toHaveText('Stopped', {
			timeout: slow(60000),
		});
	} finally {
		await run('stop');
		await restoreConfig(rpc, 'aria2', before);
		await rpc.uci.apply(false);
		await run(initial.enabled ? 'enable' : 'disable');
		if (initial.instances.some((i) => i.running)) await run('start');
		await rpc.file.exec('/bin/rm', ['-rf', base]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'aria2',
	route: 'services/aria2',
	username: 'e2eariaview',
	ready: 'aria2-config',
	readonlyDialog: { open: 'aria2-edit-main', field: 'aria2-field-dir' },
	control: { object: 'nuci.aria2', method: 'service', args: { action: 'stop' } },
	config: { name: 'aria2', section: 'main', option: 'enabled', value: '1' },
});
