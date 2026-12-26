// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-ledtrig-rssi/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { stopService } from '../lib/service';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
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
/** A button in the row of one uci section. */
const row = (page: Page, list: string, id: string, action: 'Edit' | 'Delete') =>
	page
		.getByTestId(list)
		.locator(`[data-section="${id}"]`)
		.getByRole('button', { name: new RegExp(`^${action}`) });

test('RSSI LEDs: staged monitor/profile, real native brightness, arithmetic, device changes and stopped apply', async ({
	page,
}) => {
	test.skip(
		!process.env.NUCI_RSSI_LAB,
		'Requires tools/qemu/rssi-lab.sh and its owned simulated devices.',
	);
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.rssi', 'status'),
		initial = await status(),
		home = '/tmp/nuci-e2e-rssi-' + Date.now();
	await stopService(rpc, 'nuci.rssi');
	expect(initial.leds.some((l) => l.name === 'nuci-rssi-led')).toBe(true);
	const brightness = async () =>
		(await status()).leds.find((l) => l.name === 'nuci-rssi-led')?.brightness;
	async function run(action: string) {
		await rpc.client.call('nuci.rssi', 'service', { action });
		await expect.poll(async () => (await status()).job.running).toBe(false);
		if (action === 'stop') await expect.poll(async () => (await status()).running).toBe(false);
	}
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('rssi-running')).toBeVisible();
	}
	async function done(list = 'rssi-leds') {
		await page.getByTestId(`${list}-done`).click();
		await expect(page.getByTestId(`${list}-editor`)).toBeHidden();
	}
	try {
		ssh(
			`set -eu\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/system '${home}/system'\nfor config in network firewall dhcp uhttpd;do sha256sum "/etc/config/$config";done > '${home}/core.sha'\n`,
		);
		const before = await rpc.uci.getAll('system');
		expect(before.nuci_rssi0).toBeUndefined();
		await login(page, 'system/rssi-leds');
		await expect(page.getByTestId('rssi-running')).toBeVisible();
		await expect(page.getByTestId('rssi-start')).toBeDisabled();
		await page.getByTestId('rssi-monitors-add').click();
		await page.getByTestId('rssi-monitors-name').fill('cancelled');
		await page
			.getByTestId('rssi-monitors-editor')
			.getByRole('button', { name: 'Cancel' })
			.click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0);
		expect(await rpc.uci.getAll('system')).toEqual(before);
		await page.getByTestId('rssi-monitors-add').click();
		await page.getByTestId('rssi-monitors-name').fill('nuci_rssi0');
		await page.getByTestId('rssi-field-dev').fill('nuci-rssi-sta');
		await page.getByTestId('rssi-field-refresh').fill('0');
		await page.getByTestId('rssi-monitors-done').click();
		await expect(page.getByTestId('rssi-monitors-editor').getByRole('alert')).toBeVisible();
		await page.getByTestId('rssi-field-refresh').fill('200000');
		await page.getByTestId('rssi-field-threshold').fill('0');
		await done('rssi-monitors');
		await page.getByTestId('rssi-leds-add').click();
		await page.getByTestId('rssi-field-name').fill('NuCI RSSI');
		await page.getByTestId('rssi-field-sysfs').selectOption('nuci-rssi-led');
		await page.getByTestId('rssi-field-iface').selectOption('nuci_rssi0');
		await expect(page.getByTestId('rssi-preview')).toContainText('50%: 50');
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await done();
		expect(await rpc.uci.getAll('system')).toEqual(before);
		await apply();
		expect((await status()).running).toBe(false);
		expect(await brightness()).toBe(0);
		await page.getByTestId('rssi-start').click();
		await expect.poll(async () => (await status()).running).toBe(true);
		await expect.poll(brightness, { timeout: slow(20000) }).toBe(100);
		const monitor = page.getByTestId('rssi-monitors').locator('tr[data-section=nuci_rssi0]');
		await expect(monitor).toContainText('100%');
		const saved = await rpc.uci.getAll('system'),
			profile = Object.values(saved).find(
				(s) => s['.type'] === 'led' && s.name === 'NuCI RSSI',
			)!,
			id = profile['.name'];
		for (const [name, row] of Object.entries(before)) expect(saved[name]).toEqual(row);
		let pid = (await status()).instances[0]!.pid;
		await row(page, 'rssi-leds', id, 'Edit').click();
		await page.getByTestId('rssi-field-factor').fill('2147483647');
		await page.getByTestId('rssi-leds-done').click();
		await expect(page.getByTestId('rssi-leds-editor').getByRole('alert')).toBeVisible();
		await page.getByTestId('rssi-field-factor').fill('2');
		await page.getByTestId('rssi-field-offset').fill('-10');
		await expect(page.getByTestId('rssi-preview')).toContainText('50%: 80');
		await done();
		expect(await brightness()).toBe(100);
		await apply();
		await expect.poll(brightness, { timeout: slow(15000) }).toBe(180);
		await expect.poll(async () => (await status()).instances[0]?.pid).not.toBe(pid);
		await row(page, 'rssi-leds', id, 'Edit').click();
		await page.getByTestId('rssi-field-maxq').fill('50');
		await done();
		await apply();
		await expect.poll(brightness).toBe(0);
		await row(page, 'rssi-leds', id, 'Edit').click();
		await page.getByTestId('rssi-field-maxq').fill('100');
		await page.getByTestId('rssi-field-offset').fill('0');
		await page.getByTestId('rssi-field-factor').fill('3');
		await done();
		await apply();
		await expect.poll(brightness).toBe(255);
		// Changing a monitor's physical device must terminate the old instance.
		pid = (await status()).instances[0]!.pid;
		await row(page, 'rssi-monitors', 'nuci_rssi0', 'Edit').click();
		await page.getByTestId('rssi-field-dev').fill('nuci-rssi-ap');
		await done('rssi-monitors');
		await apply();
		await expect.poll(async () => (await status()).instances[0]?.dev).toBe('nuci-rssi-ap');
		await expect.poll(async () => (await status()).instances[0]?.pid).not.toBe(pid);
		ssh(`test ! -e /proc/${pid}\n`);
		await row(page, 'rssi-monitors', 'nuci_rssi0', 'Delete').click();
		await expect(
			page.getByText('An LED uses this interface. Change that LED first.', { exact: true }),
		).toBeVisible();
		await expect(monitor).toBeVisible();
		for (const boot of [!initial.boot, initial.boot]) {
			await page.getByTestId(boot ? 'rssi-enable' : 'rssi-disable').click();
			await expect.poll(async () => (await status()).boot).toBe(boot);
		}
		await run('stop');
		await expect.poll(brightness).toBe(0);
		await row(page, 'rssi-monitors', 'nuci_rssi0', 'Edit').click();
		await page.getByTestId('rssi-field-refresh').fill('300000');
		await done('rssi-monitors');
		await apply();
		expect((await status()).running).toBe(false);
		expect(await brightness()).toBe(0);
		// A kernel trigger that takes ownership must survive RSSI stop.
		await run('start');
		// The daemon resets the trigger once, while it starts; it then keeps the LED open.
		pid = (await status()).instances[0]!.pid;
		await expect
			.poll(() => ssh(`ls -l /proc/${pid}/fd\n`), { timeout: slow(15000) })
			.toContain('nuci-rssi-led/brightness');
		ssh('sleep 1\necho timer > /sys/class/leds/nuci-rssi-led/trigger\n');
		await run('stop');
		expect(ssh('cat /sys/class/leds/nuci-rssi-led/trigger\n')).toContain('[timer]');
		ssh(
			'echo none > /sys/class/leds/nuci-rssi-led/trigger\necho 0 > /sys/class/leds/nuci-rssi-led/brightness\n',
		);
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		await run('stop').catch(() => {});
		await run(initial.boot ? 'enable' : 'disable').catch(() => {});
		ssh(
			`set -e\nif test -f '${home}/system';then cp -p '${home}/system' /etc/config/system;fi\n/usr/libexec/nuci/rssi-controller prepare\nrm -rf '${home}'\n`,
		);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'ledtrig-rssi',
	route: 'system/rssi-leds',
	username: 'nucivrssi',
	ready: 'rssi-running',
	readonlyControls: [
		'rssi-start',
		'rssi-stop',
		'rssi-restart',
		'rssi-enable',
		'rssi-disable',
		'rssi-monitors-add',
		'rssi-leds-add',
		'rssi-use-nuci-rssi-led',
	],
	control: { object: 'nuci.rssi', method: 'service', args: { action: 'restart' } },
	// The write ACL must reject this before any section lookup.
	config: { name: 'system', section: 'nuci_rssi_missing', option: 'dev', value: 'denied' },
});
