// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-ledtrig-switch/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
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

test('switch LEDs: staged conversion, native mask bounds, preserved options and unsupported hardware', async ({
	page,
}) => {
	test.skip(!process.env.NUCI_LED_LAB, 'Requires the owned nuci-rssi-led userspace LED fixture.');
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const home = '/tmp/nuci-e2e-switchled-' + Date.now();
	const status = () => rpc.client.call<Status>('nuci.switch-leds', 'status');
	try {
		ssh(
			`set -eu\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/system '${home}/system'\nfor config in network wireless firewall dhcp uhttpd;do sha256sum "/etc/config/$config";done > '${home}/core.sha'\nuci set system.nuci_switch_fixture=led\nuci set system.nuci_switch_fixture.name=NuCI_Existing_LED\nuci set system.nuci_switch_fixture.sysfs=nuci-rssi-led\nuci set system.nuci_switch_fixture.trigger=none\nuci set system.nuci_switch_fixture.default=0\nuci set system.nuci_switch_fixture.nuci_preserved=yes\nuci commit system\n`,
		);
		await login(page, 'system/switch-leds');
		await expect(page.getByTestId('switchled-ready')).toBeVisible();
		expect((await status()).leds.find((l) => l.name === 'nuci-rssi-led')?.triggers).toEqual([]);
		await expect(page.getByTestId('switchled-apply')).toBeDisabled();
		// The LED has another use: only taking it over offers its settings.
		await expect(page.getByTestId('switchled-leds')).not.toContainText('nuci-rssi-led');
		await page.getByTestId('switchled-use-nuci-rssi-led').click();
		const edit = row(page, 'switchled-leds', 'nuci_switch_fixture', 'Edit');
		const editor = page.getByTestId('switchled-leds-editor');
		await edit.click();
		await page.getByTestId('switchled-field-name').fill('Cancelled');
		await editor.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('switchled-leds')).toContainText('NuCI_Existing_LED');
		await edit.click();
		await page.getByTestId('switchled-field-trigger').selectOption('switch1');
		await page.getByTestId('switchled-leds-done').click();
		await expect(editor.getByRole('alert')).toHaveText('Choose at least one port.');
		const ports = page.getByTestId('switchled-field-ports');
		for (const port of ['0', '31']) await ports.getByLabel(port, { exact: true }).check();
		const speeds = page.getByTestId('switchled-field-speeds');
		for (const speed of ['10 Mbit/s', 'Unknown'])
			await speeds.getByLabel(speed, { exact: true }).uncheck();
		await page.getByTestId('switchled-leds-done').click();
		await expect(editor).toBeHidden();
		await expect(page.getByTestId('switchled-leds')).toContainText('0, 31');
		expect((await rpc.uci.getAll('system')).nuci_switch_fixture?.trigger).toBe('none');
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('switchled-ready')).toBeVisible();
		const saved = (await rpc.uci.getAll('system')).nuci_switch_fixture!;
		expect(saved).toMatchObject({
			trigger: 'switch1',
			port_mask: '0x80000001',
			speed_mask: '0xc',
			default: '0',
			nuci_preserved: 'yes',
		});
		ssh(
			'echo none > /sys/class/leds/nuci-rssi-led/trigger\necho 77 > /sys/class/leds/nuci-rssi-led/brightness\n',
		);
		await rpc.client.call('nuci.switch-leds', 'apply');
		await expect.poll(async () => (await status()).job.running).toBe(false);
		expect((await status()).job.rc).toBe(0);
		expect(
			(await status()).profiles.find((p) => p.id === 'nuci_switch_fixture')?.available,
		).toBe(false);
		expect(ssh('cat /sys/class/leds/nuci-rssi-led/brightness\n').trim()).toBe('77');
		expect(ssh('cat /sys/class/leds/nuci-rssi-led/trigger\n')).toContain('[none]');
		await row(page, 'switchled-leds', 'nuci_switch_fixture', 'Delete').click();
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect((await rpc.uci.getAll('system')).nuci_switch_fixture).toBeUndefined();
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		ssh(
			`set -e\nif test -f '${home}/system';then cp -p '${home}/system' /etc/config/system;fi\n/usr/libexec/nuci/switch-leds\necho none > /sys/class/leds/nuci-rssi-led/trigger\necho 0 > /sys/class/leds/nuci-rssi-led/brightness\nrm -rf '${home}'\n`,
		);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'ledtrig-switch',
	route: 'system/switch-leds',
	username: 'nucivswitch',
	ready: 'switchled-ready',
	readonlyControls: ['switchled-leds-add', 'switchled-apply', 'switchled-use-nuci-rssi-led'],
	control: { object: 'nuci.switch-leds', method: 'apply', args: {} },
	config: { name: 'system', section: 'nuci_switch_missing', option: 'trigger', value: 'denied' },
});
