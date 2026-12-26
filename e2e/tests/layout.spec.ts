// SPDX-License-Identifier: Apache-2.0
// Every page in the menu, on a phone, a tablet and a desktop (ADR-0018). The
// routes come from the sidebar, so installed apps and new pages are included.

import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import { checkLayout, WIDTHS } from '../lib/layout';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { login } from '../lib/ui';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;

// German has the longest words, so it gets a phone pass of its own.
for (const [width, locale] of [...WIDTHS.map((w) => [w, 'en'] as const), [390, 'de'] as const])
	test(`pages fit and line up at ${width}px in ${locale}`, async ({ page }) => {
		test.setTimeout(slow(240_000));
		await login(page, 'status/overview');
		await page.getByLabel('Language').selectOption(locale);
		await expect(page.locator('html')).toHaveAttribute('lang', locale);
		// Apps register one after another; the menu says when all of them are in.
		await expect(page.locator('#nuci-navigation nav')).toHaveAttribute('aria-busy', 'false', {
			timeout: slow(60_000),
		});
		const routes = await page
			.locator('nav a[href^="#/"]')
			.evaluateAll((links) => links.map((a) => a.getAttribute('href')!.slice(2)));
		const rpc = createRpc({ endpoint, storage: null });
		await rpc.session.login('root', rootPassword());
		const apps = await rpc.nuci.apps.list();
		await rpc.session.logout();
		// About 20 core pages, and at least one for every installed app.
		expect(routes.length).toBeGreaterThanOrEqual(20 + apps.length);
		await page.setViewportSize({ width, height: 900 });
		const found: Record<string, string[]> = {};
		for (const route of new Set(routes)) {
			await page.goto(`/nuci/#/${route}`);
			Object.assign(found, await checkLayout(page, route));
		}
		expect(found).toEqual({});
	});

test('every button of the phone header and of the login page shows its icon', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const icons = (root: string) =>
		page
			.locator(`${root} svg`)
			.evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().width)));
	await page.goto('/nuci/');
	await expect(page.getByTestId('login-model')).toBeVisible();
	// Language and theme, then the logo and the log-in button.
	const start = await icons('body');
	expect(start.length).toBeGreaterThanOrEqual(4);
	expect(Math.min(...start)).toBeGreaterThanOrEqual(16);
	// The login helper waits for the menu, which a phone hides.
	await page.setViewportSize({ width: 1440, height: 844 });
	await login(page, 'system/general');
	await page.setViewportSize({ width: 390, height: 844 });
	const header = await icons('header');
	expect(header.length).toBeGreaterThanOrEqual(4);
	expect(Math.min(...header)).toBeGreaterThanOrEqual(16);
});

test('the shell fills the window: no bands beside the menu or an open dialog', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 900 });
	await login(page, 'system/general');
	const box = (selector: string) =>
		page
			.locator(selector)
			.first()
			.evaluate((el) => {
				const r = el.getBoundingClientRect();
				return { left: r.left, top: r.top, bottom: r.bottom, right: r.right };
			});
	const menu = await box('#nuci-navigation aside');
	expect([menu.left, menu.top]).toEqual([0, 0]);
	expect(menu.bottom).toBeGreaterThanOrEqual(900);
	expect((await box('header')).top).toBe(0);

	// The space of the hidden scrollbar is dimmed like the page (same colour under it).
	const colour = () =>
		page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
	const plain = await colour();
	await page.getByLabel('Hostname').fill('layout-e2e');
	await page.getByTestId('apply-review').click();
	await expect(page.getByTestId('change-list')).toBeVisible();
	await expect.poll(colour).not.toBe(plain);
});
