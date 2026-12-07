// SPDX-License-Identifier: Apache-2.0
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index';
import type { Sample } from '../../apps/nuci-app-example/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;
test('example: all five views, staged forms, typed RPC, literal echo and handled errors', async ({
	page,
}) => {
	test.setTimeout(slow(180000));
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('nuci_example');
	const sample = () => rpc.client.call<Sample>('nuci.example', 'sample');
	const literal = '<b data-nuci-example="demo">Literal text</b>',
		password = 'Synthetic-example-password-1';
	async function accessible() {
		const result = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
	}
	try {
		await login(page, 'services/example');
		await expect(page.getByTestId('example-ready')).toBeVisible();
		await page.getByTestId('example-first').fill(literal);
		await page.locator('[data-uci="nuci_example.second.flag"]').uncheck();
		await page.getByLabel('Selected value', { exact: true }).selectOption('key2');
		await page.getByTestId('example-select-custom').fill('custom-demo');
		await page.getByTestId('example-password').fill(password);
		await page.getByTestId('example-cats').fill('37');
		await page.getByTestId('example-dogs').fill('0');
		const list = page.getByTestId('example-list');
		await list
			.getByRole('textbox', { name: 'New entry for String list', exact: true })
			.fill('custom-entry');
		await list.getByRole('button', { name: 'Add entry', exact: true }).click();
		expect(await rpc.uci.get('nuci_example', 'first', 'first_option')).toBe(
			before.first?.first_option,
		);
		expect((await sample()).counts.cats).not.toBe(37);
		await accessible();
		await page.getByRole('tab', { name: 'Read-only view', exact: true }).click();
		await expect(page.getByTestId('example-view')).not.toContainText(literal);
		await page.getByRole('tab', { name: 'Form', exact: true }).click();
		await expect(page.getByTestId('example-first')).toHaveValue(literal);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByTestId('apply-apply')).toHaveCount(0, { timeout: slow(120000) });
		expect(await rpc.uci.get('nuci_example', 'first', 'first_option')).toBe(literal);
		expect(await rpc.uci.get('nuci_example', 'second', 'select')).toBe('custom-demo');
		expect(await rpc.uci.get('nuci_example', 'third', 'list_option')).toContain('custom-entry');
		expect((await sample()).counts).toEqual({ cats: 37, dogs: 0, parakeets: 4 });
		expect(JSON.stringify(await sample())).not.toContain(password);
		await page.getByRole('tab', { name: 'Read-only view', exact: true }).click();
		await expect(page.getByTestId('example-view')).toContainText(literal);
		await expect(page.locator('main b[data-nuci-example]')).toHaveCount(0);
		await expect(page.getByTestId('example-view')).not.toContainText(password);
		await accessible();
		await page.getByRole('tab', { name: 'RPC', exact: true }).click();
		await page.getByRole('button', { name: 'Refresh data', exact: true }).click();
		await expect(page.getByTestId('example-rpc-cats')).toHaveText('37');
		await expect(page.getByTestId('example-rpc-dogs')).toHaveText('0');
		const echo = '<img src=x onerror="window.nuciExampleExecuted=true">';
		await page.getByTestId('example-echo-input').fill(echo);
		await page.getByRole('button', { name: 'Call echo', exact: true }).click();
		await expect(page.getByTestId('example-echo-result')).toHaveText(echo);
		await expect(page.locator('main img')).toHaveCount(0);
		expect(
			await page.evaluate(() => Reflect.get(window, 'nuciExampleExecuted')),
		).toBeUndefined();
		await page
			.getByRole('button', { name: 'Demonstrate invalid-argument handling', exact: true })
			.click();
		await expect(page.getByTestId('example-echo-error')).toContainText('nuci.example.echo');
		await accessible();
		await page.getByRole('tab', { name: 'RPC table', exact: true }).click();
		await expect(page.getByTestId('example-table').getByRole('row')).toHaveCount(3);
		await expect(page.getByTestId('example-table')).toContainText('1, 2, 3');
		await accessible();
		await page.getByRole('tab', { name: 'RPC sections', exact: true }).click();
		await expect(
			page.getByRole('group', { name: 'Numeric values', exact: true }),
		).toContainText('42');
		await accessible();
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
	ready: 'example-ready',
	control: {
		object: 'uci',
		method: 'set',
		args: { config: 'nuci_example', section: 'second', values: { flag: '0' } },
	},
	config: { name: 'nuci_example', section: 'first', option: 'first_option', value: 'denied' },
});
