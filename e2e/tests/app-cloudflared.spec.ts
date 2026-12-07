// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-cloudflared/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('cloudflared: staged native settings, local daemon metrics and reload', async ({ page }) => {
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.cloudflared', 'status'),
		initial = await status(),
		before = await rpc.uci.getAll('cloudflared');
	const dir = `/tmp/nuci-e2e-cloudflared-${Date.now()}`;
	async function exec(command: string, params: string[]) {
		const r = await rpc.file.exec(command, params);
		expect(r.code, r.stderr).toBe(0);
		return r.stdout ?? '';
	}
	async function action(action: string) {
		await rpc.client.call('nuci.cloudflared', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	async function metrics() {
		const r = await rpc.file.exec('/bin/uclient-fetch', [
			'-q',
			'-T',
			'2',
			'-O',
			'-',
			'http://127.0.0.1:42041/metrics',
		]);
		return r.stdout ?? '';
	}
	try {
		await action('stop');
		await exec('/bin/mkdir', ['-m', '700', dir]);
		await rpc.file.write(
			`${dir}/cred.json`,
			JSON.stringify({
				AccountTag: '00000000000000000000000000000000',
				TunnelSecret: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
				TunnelID: '11111111-1111-4111-8111-111111111111',
			}),
		);
		await rpc.file.write(
			`${dir}/config.yml`,
			`tunnel: 11111111-1111-4111-8111-111111111111\ncredentials-file: ${dir}/cred.json\nedge:\n  - 127.0.0.1:47844\nno-prechecks: true\nha-connections: 1\ningress:\n  - service: http_status:404\n`,
		);
		await login(page, 'services/cloudflared');
		await page.getByLabel('Enabled', { exact: true }).check();
		await page.getByTestId('cf-token').fill('');
		await page.getByTestId('cf-config').fill(`${dir}/config.yml`);
		await page.getByTestId('cf-origincert').fill(`${dir}/unused.pem`);
		await page.getByTestId('cf-metrics').fill('127.0.0.1:42041');
		await page.getByTestId('cf-logfile').fill(`${dir}/cloudflared.log`);
		await page.getByLabel('Transport protocol', { exact: true }).selectOption('http2');
		await page.getByTestId('cf-grace_period').fill('1s');
		expect(await rpc.uci.get('cloudflared', 'config', 'config')).toBe(before.config?.config);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect(await rpc.uci.get('cloudflared', 'config', 'config')).toBe(`${dir}/config.yml`);
		await action('restart');
		await expect
			.poll(async () => (await status()).running, { timeout: slow(30000) })
			.toBe(true);
		await expect
			.poll(metrics, { timeout: slow(30000) })
			.toContain('cloudflared_orchestration_config_version 0');
		await page.getByTestId('cf-tag').fill('site=nuci-e2e');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect.poll(metrics, { timeout: slow(30000) }).toContain('build_info');
		await expect
			.poll(
				async () => {
					const s = await rpc.client.call<
						Record<string, { instances?: Record<string, { command?: string[] }> }>
					>('service', 'list', { name: 'cloudflared' });
					return Object.values(s.cloudflared?.instances ?? {}).some((v) =>
						v.command?.includes('site=nuci-e2e'),
					);
				},
				{ timeout: slow(30000) },
			)
			.toBe(true);
		expect(JSON.stringify(await status())).not.toContain('TunnelSecret');
		await expect(
			rpc.client.call('nuci.cloudflared', 'service', { action: 'restart;reboot' }),
		).rejects.toThrow();
		await action(initial.boot ? 'disable' : 'enable');
		expect((await status()).boot).toBe(!initial.boot);
		await action('stop');
		await expect(page.getByTestId('cf-running')).toHaveText('Stopped', {
			timeout: slow(30000),
		});
	} finally {
		await action('stop');
		await restoreConfig(rpc, 'cloudflared', before);
		await rpc.uci.apply(false);
		await action(initial.boot ? 'enable' : 'disable');
		if (initial.running) await action('start');
		await exec('/bin/rm', ['-rf', dir]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'cloudflared',
	route: 'services/cloudflared',
	username: 'e2ecfview',
	ready: 'cf-config',
	control: { object: 'nuci.cloudflared', method: 'service', args: { action: 'stop' } },
	config: { name: 'cloudflared', section: 'config', option: 'protocol', value: 'quic' },
});
