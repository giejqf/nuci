// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Status, Report } from '../../apps/nuci-app-chrony/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('chrony: staged pool normalization, local NTP exchange, applied source replacement and recovery', async ({
	page,
}) => {
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.chrony', 'status'),
		initial = await status(),
		before = await rpc.uci.getAll('chrony');
	const stamp = Date.now(),
		base = `/tmp/nuci-e2e-chrony-${stamp}`;
	const exec = async (command: string, params: string[]) => {
		const r = await rpc.file.exec(command, params);
		expect(r.code, `${command}: ${r.stderr}`).toBe(0);
		return r.stdout ?? '';
	};
	async function run(action: string) {
		await rpc.client.call('nuci.chrony', 'service', { action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}
	const selected = async (address: string) =>
		(await status()).sources.some((s) => s.address === address && s.state === '*');
	try {
		expect(initial.running).toBe(false);
		expect(before.pool).toBeUndefined();
		await exec('/bin/mkdir', ['-m', '700', base]);
		await rpc.file.write(
			`${base}/peer.conf`,
			`port 43123\nbindaddress 127.0.0.1\nbindcmdaddress ${base}/peer.sock\ncmdport 0\npidfile ${base}/peer.pid\nlocal stratum 8\nallow 127.0.0.0/8\nuser root\n`,
		);
		await exec('/sbin/start-stop-daemon', [
			'-S',
			'-b',
			'-x',
			'/usr/sbin/chronyd',
			'-p',
			`${base}/peer.pid`,
			'--',
			'-x',
			'-n',
			'-f',
			`${base}/peer.conf`,
		]);
		await login(page, 'system/chrony');
		await expect(page.getByTestId('ch-config')).toBeVisible();
		await page.getByTestId('ch-edit-makestep').click();
		await page.getByTestId('ch-field-threshold').fill('12');
		await page.getByTestId('ch-cancel').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await page.getByTestId('ch-add-server').click();
		await page.getByTestId('ch-name').fill('cancelled');
		await page.getByTestId('ch-field-hostname').fill('127.0.0.1');
		await page.getByTestId('ch-cancel').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		const pool = Object.values(before).find((s) => s['.type'] === 'pool')!;
		await page.getByTestId(`ch-edit-${pool['.name']}`).click();
		if (pool['.anonymous']) await expect(page.getByTestId('ch-name')).toHaveValue('pool');
		else await page.getByTestId('ch-name').fill('pool');
		await page.getByTestId('ch-field-hostname').fill('bad server');
		await page.getByTestId('ch-done').click();
		await expect(page.getByTestId('ch-editor')).toBeVisible();
		await page.getByTestId('ch-field-hostname').fill('127.0.0.1');
		await page.getByTestId('ch-field-port').fill('43123');
		await page.getByTestId('ch-field-minpoll').fill('0');
		await page.getByTestId('ch-field-maxpoll').fill('0');
		await page.getByTestId('ch-field-maxsources').fill('1');
		await page.getByTestId('ch-done').click();
		for (const s of Object.values(before))
			if (['allow', 'makestep', 'nts'].includes(s['.type']))
				await page.getByTestId(`ch-remove-${s['.name']}`).click();
		await page.getByTestId('ch-edit-dhcp_ntp_server').click();
		await page.getByTestId('ch-field-disabled').selectOption('1');
		await page.getByTestId('ch-done').click();
		await page.getByTestId('ch-add-allow').click();
		await page.getByTestId('ch-name').fill('local_access');
		await page.getByTestId('ch-field-interface').fill('loopback');
		await page.getByTestId('ch-done').click();
		expect(await rpc.uci.getAll('chrony')).toEqual(before);
		await apply();
		expect((await status()).running).toBe(false);
		const saved = await rpc.uci.getAll('chrony');
		expect(saved.pool?.maxsources).toBe('1');
		expect(saved[pool['.name']]).toBeUndefined();
		if (initial.sysntpd_running) {
			await expect(page.getByTestId('ch-start')).toBeDisabled();
			const denied = await rpc.client
				.call('nuci.chrony', 'service', { action: 'start' })
				.catch((e: unknown) => e);
			expect(isRpcError(denied) && denied.code === 2).toBe(true);
			await page.getByTestId('ch-stop-sysntpd').click();
			await expect.poll(async () => (await status()).sysntpd_running).toBe(false);
		}
		await page.getByTestId('ch-start').click();
		await expect.poll(() => selected('127.0.0.1'), { timeout: slow(60000) }).toBe(true);
		await expect(page.getByTestId('ch-track-stratum')).toContainText('9');
		await expect(page.getByTestId('ch-sources')).toContainText('127.0.0.1');
		await expect(page.getByTestId('ch-stats')).toContainText('127.0.0.1');
		const generated = await rpc.client.call<Report>('nuci.chrony', 'report', {
			kind: 'config',
		});
		expect(generated.text).toMatch(/pool 127\.0\.0\.1 .*port 43123 maxsources 1/);
		expect(generated.text).toContain('allow 127.0.0.1/8');
		// -Q only measures the offset; it never changes the clock.
		await exec('/usr/sbin/chronyd', [
			'-Q',
			'-t',
			'10',
			'server 127.0.0.1 iburst maxsamples 1',
			'port 0',
			`pidfile ${base}/query.pid`,
		]);
		writeFileSync(
			'/tmp/nuci-chrony-browser-live.json',
			JSON.stringify(await status(), null, 2) + '\n',
		);
		await page.getByTestId('ch-edit-pool').click();
		await page.getByTestId('ch-field-hostname').fill('127.0.0.2');
		await page.getByTestId('ch-done').click();
		await apply();
		await expect
			.poll(
				async () =>
					(await status()).sources.some(
						(s) => s.address === '127.0.0.2' && s.state === '?',
					),
				{ timeout: slow(30000) },
			)
			.toBe(true);
		expect(await selected('127.0.0.1')).toBe(false);
		await page.getByTestId('ch-edit-pool').click();
		await page.getByTestId('ch-field-hostname').fill('127.0.0.1');
		await page.getByTestId('ch-done').click();
		await apply();
		await expect.poll(() => selected('127.0.0.1'), { timeout: slow(60000) }).toBe(true);
		await page.getByTestId('ch-report-config').click();
		await expect(page.getByTestId('ch-report')).toContainText('maxsources 1');
		await page.getByTestId('ch-report-log').click();
		await expect(page.getByTestId('ch-report')).toBeVisible();
		await run('enable');
		expect((await status()).boot).toBe(true);
		await run('disable');
		expect((await status()).boot).toBe(false);
		await run('stop');
		expect((await status()).running).toBe(false);
	} finally {
		await run('stop');
		await rpc.file.exec('/usr/bin/chronyc', [
			'-u',
			'root',
			'-h',
			`${base}/peer.sock`,
			'shutdown',
		]);
		await restoreConfig(rpc, 'chrony', before);
		await rpc.uci.apply(false).catch((e: unknown) => {
			if (!isRpcError(e) || e.code !== 5) throw e;
		});
		await run(initial.boot ? 'enable' : 'disable');
		if (initial.running) await run('start');
		if (initial.sysntpd_running) await exec('/etc/init.d/sysntpd', ['start']);
		await rpc.file.exec('/bin/rm', ['-rf', base]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'chrony',
	route: 'system/chrony',
	username: 'e2echview',
	ready: 'ch-config',
	readonlyDialog: { open: 'ch-edit-makestep', field: 'ch-field-threshold' },
	control: { object: 'nuci.chrony', method: 'service', args: { action: 'stop' } },
	extraDenied: [{ object: 'nuci.chrony', method: 'service', args: { action: 'stop-sysntpd' } }],
	config: { name: 'chrony', section: 'makestep', option: 'threshold', value: '99' },
});
