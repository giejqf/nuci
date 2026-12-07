// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRpc } from '../../packages/rpc/src/index';
import type { Status } from '../../apps/nuci-app-ledtrig-usbport/src/api';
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
function usb(action: string) {
	execFileSync(
		'python3',
		[
			'-c',
			`import socket,sys,os
commands={
 'attach':'device_add usb-mouse,id=nuci-usb-test,bus=nuci-usb-controller.0,port=1',
 'detach':'device_del nuci-usb-test',
 'other':'device_add usb-mouse,id=nuci-usb-other,bus=nuci-usb-controller.0,port=2',
 'remove-other':'device_del nuci-usb-other',
 'hub':'device_add usb-hub,id=nuci-usb-hub,bus=nuci-usb-controller.0,port=3',
 'remove-hub':'device_del nuci-usb-hub',
 'child':'device_add usb-mouse,id=nuci-usb-child,bus=nuci-usb-controller.0,port=3.1',
 'remove-child':'device_del nuci-usb-child'}
with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
 s.settimeout(5);s.connect(os.environ.get('NUCI_USB_MONITOR','/tmp/nuci-usb-lab/monitor'))
 def read():
  data=b''
  while not data.endswith(b'(qemu) '):
   chunk=s.recv(65536)
   if not chunk:raise RuntimeError('Monitor disconnected')
   data+=chunk
  return data.decode(errors='replace')
 read();s.sendall((commands[sys.argv[1]]+'\\n').encode());reply=read()
 if 'Error:' in reply:raise RuntimeError('Monitor rejected virtual USB change')
`,
			action,
		],
		{ encoding: 'utf8', timeout: 10000, stdio: 'pipe' },
	);
}
test('USB LEDs: staged conversion, real kernel presence, port selection and nested hub refresh', async ({
	page,
}) => {
	test.skip(
		!process.env.NUCI_USB_LAB,
		'Requires isolated storage-lab.py --usb and owned nuci-usb-led fixture.',
	);
	test.setTimeout(slow(300000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const status = () => rpc.client.call<Status>('nuci.usb-leds', 'status'),
		home = '/tmp/nuci-e2e-usbled-' + Date.now();
	const output = async () => (await status()).leds.find((l) => l.name === 'nuci-usb-led');
	async function apply() {
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		await expect(page.getByTestId('usbled-ready')).toBeVisible();
	}
	async function ports(value: string) {
		await page.getByTestId('usbled-edit-nuci_usb_fixture').click();
		await page.getByTestId('usbled-field-port').fill(value);
		await page.getByTestId('usbled-done').click();
		await expect(page.getByTestId('usbled-editor')).toBeHidden();
		await apply();
	}
	try {
		ssh(
			`set -eu\numask 077\nmkdir -m 700 '${home}'\ncp -p /etc/config/system '${home}/system'\nfor config in network wireless firewall dhcp uhttpd;do sha256sum "/etc/config/$config";done > '${home}/core.sha'\nuci set system.nuci_usb_fixture=led\nuci set system.nuci_usb_fixture.name=NuCI_USB\nuci set system.nuci_usb_fixture.sysfs=nuci-usb-led\nuci set system.nuci_usb_fixture.trigger=none\nuci set system.nuci_usb_fixture.nuci_preserved=yes\nuci commit system\necho none > /sys/class/leds/nuci-usb-led/trigger\necho 0 > /sys/class/leds/nuci-usb-led/brightness\n`,
		);
		try {
			usb('detach');
		} catch {
			/* The fixture may start without an attached device. */
		}
		usb('attach');
		await login(page, 'system/usb-leds');
		await expect(page.getByTestId('usbled-ready')).toBeVisible();
		expect((await status()).ports.find((p) => p.name === 'usb1-port1')?.connected).toBe(true);
		await page.getByTestId('usbled-edit-nuci_usb_fixture').click();
		await page.getByTestId('usbled-field-name').fill('Cancelled');
		await page.getByTestId('usbled-cancel').click();
		expect((await rpc.uci.getAll('system')).nuci_usb_fixture?.name).toBe('NuCI_USB');
		await page.getByTestId('usbled-edit-nuci_usb_fixture').click();
		await page.getByTestId('usbled-field-port').fill('../invalid');
		await page.getByTestId('usbled-done').click();
		await expect(page.getByRole('alert').filter({ hasText: 'USB ports' })).toBeVisible();
		await page.getByTestId('usbled-field-port').fill('1-1');
		await expect(page.getByTestId('usbled-preview')).toContainText('usb1-port1');
		await expect(page.getByTestId('usbled-port-usb1-port1')).toBeChecked();
		const axe = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		await page.getByTestId('usbled-done').click();
		expect((await rpc.uci.getAll('system')).nuci_usb_fixture?.trigger).toBe('none');
		await apply();
		expect((await rpc.uci.getAll('system')).nuci_usb_fixture).toMatchObject({
			trigger: 'usbport',
			port: ['usb1-port1'],
			nuci_preserved: 'yes',
		});
		await expect.poll(async () => (await output())?.brightness).toBe(255);
		expect((await output())?.ports['usb1-port1']).toBe('1');
		usb('detach');
		await expect.poll(async () => (await output())?.brightness).toBe(0);
		usb('other');
		await expect
			.poll(
				async () => (await status()).ports.find((p) => p.name === 'usb1-port2')?.connected,
			)
			.toBe(true);
		expect((await output())?.brightness).toBe(0);
		usb('attach');
		await expect.poll(async () => (await output())?.brightness).toBe(255);
		await ports('usb1-port2');
		await expect.poll(async () => (await output())?.brightness).toBe(255);
		expect((await output())?.ports['usb1-port1']).toBe('0');
		usb('remove-other');
		await expect.poll(async () => (await output())?.brightness).toBe(0);
		await ports('');
		await expect.poll(async () => (await output())?.brightness).toBe(0);
		expect(Object.values((await output())?.ports ?? {}).every((v) => v === '0')).toBe(true);
		await ports('1-3-port1 usb9-port1');
		await expect
			.poll(
				async () =>
					(await status()).profiles.find((p) => p.id === 'nuci_usb_fixture')?.missing,
			)
			.toEqual(['1-3-port1', 'usb9-port1']);
		usb('hub');
		await expect
			.poll(async () => (await status()).ports.some((p) => p.name === '1-3-port1'))
			.toBe(true);
		usb('child');
		await expect
			.poll(async () => (await status()).ports.find((p) => p.name === '1-3-port1')?.connected)
			.toBe(true);
		expect((await output())?.brightness).toBe(0);
		await page.getByTestId('usbled-apply').click();
		await expect.poll(async () => (await output())?.brightness).toBe(255);
		usb('remove-child');
		await expect.poll(async () => (await output())?.brightness).toBe(0);
		usb('child');
		await expect.poll(async () => (await output())?.brightness).toBe(255);
		await page.getByTestId('usbled-remove-nuci_usb_fixture').click();
		await apply();
		await expect.poll(async () => (await output())?.active).toBe('none');
		await expect.poll(async () => (await output())?.brightness).toBe(0);
		ssh(`sha256sum -c '${home}/core.sha'\n`);
	} finally {
		for (const action of ['remove-child', 'remove-hub', 'remove-other', 'detach'])
			try {
				usb(action);
			} catch {
				/* Only owned virtual device IDs are removed. */
			}
		ssh(
			`set -e\nif test -f '${home}/system';then cp -p '${home}/system' /etc/config/system;fi\n/usr/libexec/nuci/usb-leds\necho none > /sys/class/leds/nuci-usb-led/trigger\necho 0 > /sys/class/leds/nuci-usb-led/brightness\nrm -rf '${home}'\n`,
		);
		await rpc.session.logout();
	}
});
appChecks({
	id: 'ledtrig-usbport',
	route: 'system/usb-leds',
	username: 'nucivusbled',
	ready: 'usbled-ready',
	readonlyControls: ['usbled-add', 'usbled-apply'],
	control: { object: 'nuci.usb-leds', method: 'apply', args: {} },
	config: { name: 'system', section: 'nuci_usb_missing', option: 'trigger', value: 'denied' },
});
