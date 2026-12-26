// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-hd-idle/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { stopService } from '../lib/service';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`,
	trace = process.env.NUCI_STORAGE_TRACE;
function ssh(script: string) {
	const port = Number(process.env.NUCI_SSH_PORT ?? '2222');
	return execFileSync(
		'bash',
		['-c', `. tools/qemu/common.sh\nNUCI_SSH_PORT=${port}\nlab_ssh 'sh -s'`],
		{
			cwd: fileURLToPath(new URL('../..', import.meta.url)),
			input: script,
			encoding: 'utf8',
			timeout: 30000,
		},
	);
}
function stops() {
	if (!trace) throw Error('Storage trace required');
	return readFileSync(trace, 'utf8')
		.split('\n')
		.filter((l) => l.includes('data= 0x1b 0x00 0x00 0x00 0x00 0x00')).length;
}
async function quiet(milliseconds: number) {
	const before = stops(),
		end = Date.now() + milliseconds;
	while (Date.now() < end) {
		expect(stops()).toBe(before);
		await new Promise((r) => setTimeout(r, 200));
	}
}
test('hd-idle: real SCSI idle commands, I/O resets, native argv changes, zero delay and ordering', async ({
	page,
}, testInfo) => {
	test.skip(!trace, 'Requires the isolated storage lab and NUCI_STORAGE_TRACE.');
	test.setTimeout(slow(240000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.hd-idle', 'status'),
		initial = await status(),
		home = '/tmp/nuci-e2e-hdidle-' + Date.now();
	await stopService(rpc, 'nuci.hd-idle');
	// Only the dedicated 16 MiB QEMU fixture may receive test stop commands.
	ssh(
		`set -e\ntest "$(cat /sys/block/sda/size)" = 32768\ncase "$(cat /sys/block/sda/device/model)" in 'QEMU HARDDISK'*) ;; *) exit 1 ;; esac\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/hd-idle '${home}/original-config'\nfor config in system network firewall uhttpd; do test ! -f "/etc/config/$config" || sha256sum "/etc/config/$config"; done > '${home}/core.sha'\n`,
	);
	async function run(action: string) {
		await rpc.client.call('nuci.hd-idle', 'service', { action });
		await expect.poll(async () => (await status()).job.running).toBe(false);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('hdidle-running')).toBeVisible();
	}
	const row = (index = 0) => page.getByTestId('hdidle-profiles').locator('tbody tr').nth(index);
	async function edit(index = 0) {
		await row(index).getByRole('button', { name: 'Edit sda', exact: true }).click();
		await expect(page.getByTestId('hdidle-interval')).toBeVisible();
	}
	async function done() {
		await page.getByTestId('hdidle-profiles-done').click();
		await expect(page.getByRole('dialog')).toBeHidden();
	}
	try {
		// Enabled at boot, the service holds a reload trigger that starts it at an apply.
		await run('stop');
		await run('disable');
		const before = await rpc.uci.getAll('hd-idle');
		await login(page, 'services/hd-idle');
		await expect(page.getByTestId('hdidle-running')).toBeVisible();
		await expect(page.getByTestId('hdidle-device-sda')).toContainText('QEMU');
		await expect(page.getByTestId('hdidle-devices')).not.toContainText('loop0');
		await expect(page.getByTestId('hdidle-device-vda')).toContainText(
			'Not supported by hd-idle',
		);
		await page.getByTestId('hdidle-profiles-add').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		await edit();
		await page.getByTestId('hdidle-enabled').check();
		await page.getByTestId('hdidle-disk').selectOption('sda');
		await page.getByTestId('hdidle-unit').selectOption('seconds');
		await page.getByTestId('hdidle-interval').fill('2147483648');
		await page.getByTestId('hdidle-profiles-done').click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.getByTestId('hdidle-interval').fill('2');
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await done();
		expect(await rpc.uci.getAll('hd-idle')).toEqual(before);
		await apply();
		expect((await status()).running).toBe(false);
		const baseline = stops();
		await page.getByTestId('hdidle-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect.poll(stops, { timeout: slow(12000) }).toBeGreaterThan(baseline);
		await quiet(2500);
		const oldRead = BigInt((await status()).disks.find((d) => d.name === 'sda')!.read_sectors),
			beforeRead = stops();
		ssh('dd if=/dev/sda of=/dev/null bs=4096 skip=1024 count=1 2>/dev/null\n');
		await expect
			.poll(async () =>
				BigInt((await status()).disks.find((d) => d.name === 'sda')!.read_sectors),
			)
			.toBeGreaterThan(oldRead);
		await expect.poll(stops, { timeout: slow(12000) }).toBeGreaterThan(beforeRead);
		// A later entry overrides the short timer; moving it upward restores it.
		await page.getByTestId('hdidle-profiles-add').click();
		await page.getByTestId('hdidle-enabled').check();
		await page.getByTestId('hdidle-interval').fill('1');
		await page.getByTestId('hdidle-unit').selectOption('days');
		await done();
		await apply();
		expect((await status()).profiles.filter((p) => p.effective)).toHaveLength(1);
		expect((await status()).profiles.find((p) => p.effective)?.seconds).toBe(86400);
		await quiet(3500);
		await row(0).getByRole('button', { name: 'Move sda down', exact: true }).click();
		await apply();
		expect((await status()).profiles.find((p) => p.effective)?.seconds).toBe(2);
		const reordered = stops();
		ssh('dd if=/dev/sda of=/dev/null bs=4096 skip=2048 count=1 2>/dev/null\n');
		await expect.poll(stops, { timeout: slow(12000) }).toBeGreaterThan(reordered);
		await edit(1);
		await page.getByTestId('hdidle-interval').fill('0');
		await done();
		await apply();
		expect((await status()).profiles.find((p) => p.effective)?.seconds).toBe(0);
		await quiet(3500);
		await page.getByTestId('hdidle-enable').click();
		await expect.poll(async () => (await status()).boot).toBe(true);
		await page.getByTestId('hdidle-disable').click();
		await expect.poll(async () => (await status()).boot).toBe(false);
		await run('stop');
		await expect.poll(async () => (await status()).running).toBe(false);
		await edit(1);
		await page.getByTestId('hdidle-interval').fill('5');
		await done();
		await apply();
		expect((await status()).running).toBe(false);
		ssh(`sha256sum -c '${home}/core.sha'\n`);
		writeFileSync(
			testInfo.outputPath('scsi-stop-commands.log'),
			readFileSync(trace!, 'utf8')
				.split('\n')
				.filter((l) => l.includes('data= 0x1b'))
				.join('\n') + '\n',
		);
	} finally {
		await run('stop').catch(() => {});
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		ssh(`set -e\ncp -p '${home}/original-config' /etc/config/hd-idle\nrm -rf '${home}'\n`);
		await rpc.session.logout();
	}
});
test('hd-idle: a timer without its disk, validation and a service without work', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	try {
		await expect(
			rpc.client.call('nuci.hd-idle', 'service', { action: 'stop\n' }),
		).rejects.toThrow();
		await login(page, 'services/hd-idle');
		await expect(page.getByTestId('hdidle-none')).toBeVisible();
		await expect(page.getByTestId('hdidle-start')).toBeDisabled();
		await expect(page.getByTestId('hdidle-devices')).not.toContainText('loop0');
		const timers = page.getByTestId('hdidle-profiles');
		await timers.getByRole('button', { name: 'Edit sda', exact: true }).click();
		await page.getByTestId('hdidle-enabled').check();
		await page.getByTestId('hdidle-unit').selectOption('days');
		await page.getByTestId('hdidle-interval').fill('24856');
		await page.getByTestId('hdidle-profiles-done').click();
		await expect(page.getByRole('dialog')).toContainText('at most 68 years');
		await page.getByTestId('hdidle-interval').fill('2');
		await page.getByTestId('hdidle-profiles-done').click();
		await expect(page.getByRole('dialog')).toBeHidden();
		await expect(timers).toContainText('2 days');
		await expect(page.getByTestId('apply-apply')).toBeVisible();
	} finally {
		await rpc.session.logout();
	}
});
appChecks({
	id: 'hd-idle',
	route: 'services/hd-idle',
	username: 'nucivhdidle',
	ready: 'hdidle-running',
	readonlyControls: ['hdidle-start', 'hdidle-stop', 'hdidle-enable', 'hdidle-disable'],
	control: { object: 'nuci.hd-idle', method: 'service', args: { action: 'restart' } },
	config: { name: 'hd-idle', section: 'test', option: 'enabled', value: '1' },
});
