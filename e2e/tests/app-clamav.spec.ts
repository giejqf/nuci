// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc, isRpcError } from '../../packages/rpc/src/index';
import type { Status, Report } from '../../apps/nuci-app-clamav/src/api';
import type { Kind } from '../../apps/nuci-app-clamav/src/validate';
const kinds: Kind[] = ['clamav', 'freshclam', 'clamav-milter'];
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('clamav: staged scanner/updater/mail settings, real detection and custom signature reload', async ({
	page,
}) => {
	test.setTimeout(slow(360000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.clamav', 'status'),
		initial = await status();
	const before = Object.fromEntries(
		await Promise.all(kinds.map(async (k) => [k, await rpc.uci.getAll(k)] as const)),
	);
	const base = `/tmp/nuci-e2e-clamav-${Date.now()}`,
		a = 'NuCI signature alpha marker',
		b = 'NuCI signature beta marker';
	const signature = (marker: string) =>
		`NuCI.Integration.Test:0:*:${Buffer.from(marker).toString('hex')}\n`;
	const exec = async (command: string, params: string[]) => {
		const r = await rpc.file.exec(command, params);
		expect(r.code, `${command}: ${r.stderr}`).toBe(0);
		return r.stdout ?? '';
	};
	async function run(service: Kind, action: string) {
		await rpc.client.call('nuci.clamav', 'service', { service, action });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
	}
	const TABS: Record<Kind, string> = {
		clamav: 'Scanner',
		freshclam: 'Signatures',
		'clamav-milter': 'Mail filter',
	};
	async function edit(k: Kind, values: Record<string, string>) {
		await page.getByRole('tab', { name: TABS[k] }).click();
		for (const [key, value] of Object.entries(values)) {
			const field = page.getByTestId(`av-field-${key}`);
			if (await field.evaluate((el) => el.tagName === 'SELECT'))
				await field.selectOption(value);
			else if (['yes', 'no'].includes(value)) await field.setChecked(value === 'yes');
			else await field.fill(value);
		}
	}
	async function scan(path: string) {
		await rpc.client.call('nuci.clamav', 'scan', { path });
		await expect
			.poll(async () => (await status()).scan_job.running, { timeout: slow(60000) })
			.toBe(false);
		return (await status()).scan_job;
	}
	try {
		for (const s of initial.services) expect(s.running).toBe(false);
		await exec('/bin/mkdir', ['-m', '755', base, `${base}/db`, `${base}/source`]);
		for (const [path, data] of [
			[`${base}/db/nuci.ndb`, signature(a)],
			[`${base}/source/nuci.ndb`, signature(b)],
			[`${base}/alpha.dat`, a],
			[`${base}/beta.dat`, b],
			[`${base}/clean.txt`, 'Ordinary clean NuCI test file'],
		])
			await rpc.file.write(path!, data!, { mode: 420 });
		// rpcd creates these files mode 0600 even when file.write requests 0644.
		await exec('/bin/chmod', [
			'644',
			`${base}/db/nuci.ndb`,
			`${base}/source/nuci.ndb`,
			`${base}/alpha.dat`,
			`${base}/beta.dat`,
			`${base}/clean.txt`,
		]);
		await exec('/bin/chown', ['nobody:nogroup', `${base}/db`]);
		await login(page, 'services/clamav');
		// An invalid number is refused and never staged.
		await page.getByTestId('av-field-MaxThreads').fill('0');
		await expect(page.getByText('Enter a whole number from 1 to 256.')).toBeVisible();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await edit('clamav', {
			DatabaseDirectory: `${base}/db`,
			LocalSocket: '/var/run/clamav/nuci-e2e-clamd.sock',
			TCPSocket: '',
			MaxThreads: '2',
			SelfCheck: '0',
			User: 'nobody',
		});
		await edit('freshclam', {
			DatabaseDirectory: `${base}/db`,
			DatabaseOwner: 'nobody',
			DatabaseCustomURL: `file://${base}/source/nuci.ndb`,
			nuci_custom_only: 'yes',
			NotifyClamd: '/etc/clamav/clamd.conf',
			ConnectTimeout: '5',
			ReceiveTimeout: '5',
			Bytecode: 'no',
		});
		await edit('clamav-milter', {
			MilterSocket: 'unix:/var/run/clamav/nuci-e2e-milter.sock',
			ClamdSocket: 'unix:/var/run/clamav/nuci-e2e-clamd.sock',
			OnInfected: 'Reject',
		});
		for (const k of kinds) expect(await rpc.uci.getAll(k)).toEqual(before[k]);
		await apply();
		await page.getByRole('tab', { name: 'Scanner' }).click();
		await page.getByTestId('av-clamav-start').click();
		await expect
			.poll(async () => (await status()).services.find((s) => s.id === 'clamav')?.running, {
				timeout: slow(30000),
			})
			.toBe(true);
		await run('clamav', 'ping');
		expect((await status()).job.log).toContain('PONG');
		await page.getByRole('tab', { name: 'Scan files' }).click();
		await page.getByTestId('av-scan-path').fill(`${base}/alpha.dat`);
		await page.getByTestId('av-scan').click();
		await expect.poll(async () => (await status()).scan_job.running).toBe(false);
		expect((await status()).scan_job.rc).toBe(1);
		await expect(page.getByTestId('av-job-scan')).toContainText(
			'NuCI.Integration.Test.UNOFFICIAL FOUND',
		);
		await expect(page.getByTestId('av-scan-result')).toContainText('Something was found.');
		expect((await scan(`${base}/clean.txt`)).rc).toBe(0);
		expect((await scan(`${base}/beta.dat`)).rc).toBe(0);
		const bad = await rpc.client
			.call('nuci.clamav', 'scan', { path: '/etc/shadow' })
			.catch((e: unknown) => e);
		expect(isRpcError(bad) && bad.code === 2).toBe(true);
		await page.getByRole('tab', { name: 'Signatures' }).click();
		await page.getByTestId('av-update').click();
		await expect
			.poll(async () => (await status()).update_job.running, { timeout: slow(60000) })
			.toBe(false);
		expect((await status()).update_job.rc).toBe(0);
		expect((await status()).update_job.log).toContain('nuci.ndb updated');
		await run('clamav', 'reload-database');
		await expect
			.poll(async () => (await scan(`${base}/beta.dat`)).rc, { timeout: slow(45000) })
			.toBe(1);
		expect((await scan(`${base}/alpha.dat`)).rc).toBe(0);
		await expect(page.getByTestId('av-databases')).toContainText('nuci.ndb');
		const oldPid = (await status()).services.find((s) => s.id === 'clamav')?.pid;
		await edit('clamav', { MaxThreads: '3' });
		await apply();
		await expect
			.poll(
				async () => {
					const s = (await status()).services.find((s) => s.id === 'clamav');
					return !!s?.running && s.pid !== oldPid;
				},
				{ timeout: slow(30000) },
			)
			.toBe(true);
		await run('clamav', 'ping');
		await run('freshclam', 'start');
		await expect
			.poll(
				async () => (await status()).services.find((s) => s.id === 'freshclam')?.running,
				{ timeout: slow(30000) },
			)
			.toBe(true);
		await page.getByRole('tab', { name: 'Signatures' }).click();
		await expect(page.getByTestId('av-update')).toBeDisabled();
		const busy = await rpc.client.call('nuci.clamav', 'update').catch((e: unknown) => e);
		expect(isRpcError(busy) && busy.code === 2).toBe(true);
		await run('freshclam', 'stop');
		await run('clamav-milter', 'start');
		await expect
			.poll(
				async () =>
					(await status()).services.find((s) => s.id === 'clamav-milter')?.running,
				{ timeout: slow(30000) },
			)
			.toBe(true);
		const milter = await rpc.client.call<Report>('nuci.clamav', 'report', {
			service: 'clamav-milter',
			kind: 'config',
		});
		expect(milter.text).toContain('OnInfected  Reject');
		expect(milter.text).toContain('nuci-e2e-milter.sock');
		await page.getByRole('tab', { name: 'Scanner' }).click();
		await page.getByTestId('av-clamav-report-config').click();
		await expect(page.getByTestId('av-report')).toContainText('MaxThreads  3');
		await page.getByTestId('av-report-close').click();
		await page.getByTestId('av-clamav-report-log').click();
		await expect(page.getByTestId('av-report')).toBeVisible();
		for (const k of kinds) {
			await run(k, 'enable');
			expect((await status()).services.find((s) => s.id === k)?.boot).toBe(true);
			await run(k, 'disable');
			expect((await status()).services.find((s) => s.id === k)?.boot).toBe(false);
			await run(k, 'stop');
		}
	} finally {
		for (const k of kinds) await run(k, 'stop');
		for (const k of kinds) await restoreConfig(rpc, k, before[k]!);
		await rpc.uci.apply(false).catch((e: unknown) => {
			if (!isRpcError(e) || e.code !== 5) throw e;
		});
		for (const s of initial.services) {
			await run(s.id, s.boot ? 'enable' : 'disable');
			if (s.running) await run(s.id, 'start');
		}
		await rpc.file.exec('/bin/rm', ['-rf', base]);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'clamav',
	route: 'services/clamav',
	username: 'e2eavview',
	ready: 'av-field-MaxThreads',
	control: {
		object: 'nuci.clamav',
		method: 'service',
		args: { service: 'clamav', action: 'stop' },
	},
	extraDenied: [
		{ object: 'nuci.clamav', method: 'scan', args: { path: '/tmp/test' } },
		{ object: 'nuci.clamav', method: 'update', args: {} },
	],
	config: { name: 'clamav', section: 'clamav', option: 'MaxThreads', value: '8' },
});
