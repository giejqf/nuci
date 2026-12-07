// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import type { Status } from '../../apps/nuci-app-frps/src/api';
import { rootPassword } from '../lib/router';
import { restoreConfig } from '../lib/uci';
import { slow } from '../lib/timing';
import { login, loginAs } from '../lib/ui';

const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

test('frps: staged settings apply, a client connects and the forwarded port serves HTTP', async ({
	page,
}) => {
	test.setTimeout(slow(300_000));
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	const before = await rpc.uci.getAll('frps');
	const clientBefore = await rpc.uci.getAll('frpc');
	const state = await rpc.client.call<Status>('nuci.frps', 'status');
	const clientState = await rpc.client.call<{ running: boolean }>('nuci.frpc', 'status');
	const status = () => rpc.client.call<Status>('nuci.frps', 'status');
	async function action(a: string) {
		await rpc.client.call('nuci.frps', 'service', { action: a });
		await expect
			.poll(async () => (await status()).job.running, { timeout: slow(60_000) })
			.toBe(false);
		expect((await status()).job.rc).toBe(0);
	}
	async function clientAction(action: string) {
		await rpc.client.call('nuci.frpc', 'service', { action });
		await expect
			.poll(
				async () =>
					(await rpc.client.call<{ job: { running: boolean } }>('nuci.frpc', 'status'))
						.job.running,
				{ timeout: slow(60_000) },
			)
			.toBe(false);
	}
	try {
		await login(page, 'services/frps');
		await page.getByTestId('frps-address').fill('127.0.0.1');
		await page.getByTestId('frps-port').fill('17000');
		await page.getByTestId('frps-token').fill('nuci-frps-test-token');
		await page.getByTestId('frps-allow-ports').fill('16080');
		// Editing fields only changes the host model.
		expect(await rpc.uci.get('frps', 'common', 'bind_port')).toBe(before.common?.bind_port);
		await page.getByTestId('apply-apply').click();
		await expect(page.getByText('Configuration applied.')).toBeVisible({
			timeout: slow(120_000),
		});
		expect(await rpc.uci.get('frps', 'common', 'bind_port')).toBe('17000');
		await action('restart');
		await expect(page.getByTestId('frps-running')).toHaveText('running', {
			timeout: slow(60_000),
		});

		for (const [name, section] of Object.entries(clientBefore))
			if (section['.type'] === 'conf' && name !== 'common')
				await rpc.uci.delete('frpc', name);
		await rpc.uci.set('frpc', 'common', {
			server_addr: '127.0.0.1',
			server_port: '17000',
			token: 'nuci-frps-test-token',
		});
		await rpc.uci.add(
			'frpc',
			'conf',
			{
				type: 'tcp',
				local_ip: '127.0.0.1',
				local_port: '80',
				remote_port: '16080',
			},
			'nuci_frps_test',
		);
		await rpc.uci.apply(false);
		await clientAction('restart');
		await expect
			.poll(
				async () => {
					const r = await rpc.file.exec('/bin/uclient-fetch', [
						'-q',
						'-T',
						'3',
						'-O',
						'-',
						'http://127.0.0.1:16080/nuci/',
					]);
					return r.stdout ?? '';
				},
				{ timeout: slow(60_000) },
			)
			.toContain('<title>NuCI</title>');

		await expect(
			rpc.client.call('nuci.frps', 'service', { action: 'restart; reboot' }),
		).rejects.toThrow();
		await action(state.enabled ? 'disable' : 'enable');
		expect((await status()).enabled).toBe(!state.enabled);
		await action('stop');
		await expect(page.getByTestId('frps-running')).toHaveText('stopped', {
			timeout: slow(60_000),
		});
	} finally {
		await clientAction('stop');
		await action('stop');
		await restoreConfig(rpc, 'frps', before);
		await restoreConfig(rpc, 'frpc', clientBefore);
		await rpc.uci.apply(false);
		await action(state.enabled ? 'enable' : 'disable');
		if (state.running) await action('start');
		if (clientState.running) await clientAction('start');
		await rpc.session.logout();
	}
});

for (const [locale, title, scheme] of [
	['de', 'frp-Server', 'dark'],
	['zh-CN', 'frp 服务器', 'light'],
] as const) {
	test(`frps: ${locale} translations and ${scheme} accessibility`, async ({ page }) => {
		await page.emulateMedia({ colorScheme: scheme });
		await login(page, 'services/frps');
		await page.getByLabel('Language').selectOption(locale);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
		await expect(page.getByTestId('frps-port')).toBeVisible();
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		const result = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
		).toEqual([]);
		expect(await page.locator('main').innerText()).not.toMatch(/frps\.[a-z_]+/);
	});
}

test('frps: read-only users can inspect settings and cannot control the service', async ({
	page,
}) => {
	const root = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await root.session.login('root', rootPassword());
	const username = 'e2efrpsview';
	const password = 'Frps-viewer-test-1';
	await root.nuci.users.create({
		username,
		password,
		read: ['nuci-base', 'nuci-uci', 'nuci-app-frps'],
		write: [],
	});
	try {
		await loginAs(page, username, password, 'services/frps');
		await expect(page.getByTestId('frps-port')).toHaveAttribute('readonly');
		await expect(
			page.getByText('You have read-only access to the server configuration.'),
		).toBeVisible();
		await expect(page.getByTestId('frps-start')).toHaveCount(0);
		await expect(page.getByTestId('frps-stop')).toHaveCount(0);
		const viewer = createRpc({ endpoint: `${base}/ubus`, storage: null });
		await viewer.session.login(username, password);
		try {
			expect(await viewer.client.call<Status>('nuci.frps', 'status')).toHaveProperty(
				'running',
			);
			await expect(
				viewer.client.call('nuci.frps', 'service', { action: 'stop' }),
			).rejects.toThrow();
			await expect(viewer.uci.set('frps', 'common', { bind_port: '1' })).rejects.toThrow();
		} finally {
			await viewer.session.logout();
		}
	} finally {
		await root.nuci.users.delete(username);
		await root.session.logout();
	}
});
