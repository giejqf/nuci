// SPDX-License-Identifier: Apache-2.0
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index';
import type { Device } from '../../apps/nuci-app-example/src/api';
import { settled } from '../lib/a11y';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;

test('example: staged settings, a list of sections, own ubus object, literal text and refused input', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('nuci_example');
	const devices = async () =>
		(await rpc.client.call<{ devices: Device[] }>('nuci.example', 'devices')).devices;
	const literal = '<b data-nuci-example="demo">Literal text</b>';
	const password = 'Synthetic-example-password-1';
	async function accessible() {
		await settled(page);
		const result = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
	}
	try {
		await login(page, 'services/example');
		await page.getByTestId('example-name').fill('Changed name');
		await page.getByTestId('example-enabled').uncheck();
		await page.getByTestId('example-colour').selectOption('green');
		await page.getByTestId('example-password').fill(password);
		const tags = page.getByTestId('example-tags');
		const entry = tags.getByRole('textbox', { name: 'New entry for Tags', exact: true });
		await entry.fill('Not a tag');
		await entry.press('Enter');
		await expect(tags.getByText('Use up to 32 lower-case letters')).toBeVisible();
		await entry.fill('floor-2');
		await entry.press('Enter');
		await expect(tags.getByText('Use up to 32 lower-case letters')).toHaveCount(0);
		await page.getByTestId('example-notes-file').setInputFiles({
			name: 'notes.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from('First line\nSecond line'),
		});
		await expect(page.getByTestId('example-notes')).toHaveValue('First line\nSecond line');
		await accessible();

		// The list: refused input, a new entry, and Cancel.
		await page.getByRole('tab', { name: 'Devices', exact: true }).click();
		const list = page.getByTestId('example-devices');
		await page.getByTestId('example-devices-add').click();
		await page.getByTestId('example-device-name').fill(literal);
		await page.getByTestId('example-device-address').fill('192.168.1');
		await page.getByTestId('example-devices-done').click();
		await expect(page.getByTestId('example-devices-editor').getByRole('alert')).toBeVisible();
		await accessible();
		await page.getByTestId('example-device-address').fill('192.168.1.77');
		await page.getByTestId('example-devices-done').click();
		await expect(list).toContainText(literal);
		await expect(page.locator('main b[data-nuci-example]')).toHaveCount(0);
		await page.getByTestId('example-devices-add').click();
		await page.getByTestId('example-device-name').fill('Not kept');
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		await expect(list).not.toContainText('Not kept');
		await accessible();

		// Nothing has reached the router yet.
		expect(await rpc.uci.get('nuci_example', 'settings', 'name')).toBe(before.settings?.name);
		expect((await devices()).map((d) => d.name)).not.toContain(literal);
		await page.getByRole('tab', { name: 'From the router', exact: true }).click();
		await expect(page.getByTestId('example-table')).not.toContainText(literal);

		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		const settings = (await rpc.uci.getAll('nuci_example')).settings;
		expect(settings).toMatchObject({
			name: 'Changed name',
			enabled: '0',
			colour: 'green',
			password,
			notes: 'First line\nSecond line',
		});
		expect(settings?.tags).toContain('floor-2');
		expect(await devices()).toContainEqual(
			expect.objectContaining({ name: literal, kind: 'computer', address: '192.168.1.77' }),
		);
		expect(JSON.stringify(await devices())).not.toContain(password);

		// The page polls, so the applied entry appears by itself.
		await expect(page.getByTestId('example-table')).toContainText(literal);
		await expect(page.locator('main b[data-nuci-example]')).toHaveCount(0);
		const echo = '<img src=x onerror="window.nuciExampleExecuted=true">';
		await page.getByTestId('example-echo-input').fill(echo);
		await page.getByTestId('example-echo').click();
		await expect(page.getByTestId('example-echo-result')).toHaveText(echo);
		await expect(page.locator('main img')).toHaveCount(0);
		expect(
			await page.evaluate(() => Reflect.get(window, 'nuciExampleExecuted')),
		).toBeUndefined();
		await page.getByTestId('example-echo-input').fill('x'.repeat(161));
		await page.getByTestId('example-echo').click();
		await expect(page.getByTestId('example-echo-error')).toBeVisible();
		await accessible();

		// A question before all devices go, still only staged.
		await page.getByRole('tab', { name: 'Devices', exact: true }).click();
		await page.getByTestId('example-remove-all').click();
		await page.getByTestId('example-remove-all-confirm').click();
		await expect(list).toContainText('No devices yet.');
		expect((await devices()).length).toBeGreaterThan(0);
	} finally {
		await restoreConfig(rpc, 'nuci_example', before);
		if (Object.keys(await rpc.uci.changes()).length) await rpc.uci.apply(false);
		await rpc.session.logout();
	}
});

appChecks({
	id: 'example',
	route: 'services/example',
	username: 'nucivexample',
	ready: 'example-name',
	control: {
		object: 'uci',
		method: 'set',
		args: { config: 'nuci_example', section: 'settings', values: { enabled: '0' } },
	},
	config: { name: 'nuci_example', section: 'settings', option: 'name', value: 'denied' },
});
