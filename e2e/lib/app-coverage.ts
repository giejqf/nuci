// SPDX-License-Identifier: Apache-2.0
// Shared browser checks for first-party app catalogs, accessibility and rpcd ACLs.
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { createRpc, isRpcError } from '../../packages/rpc/src/index.ts';
import { settled } from './a11y';
import { eachTab } from './layout';
import { rootPassword } from './router';
import { slow } from './timing';
import { login, loginAs } from './ui';

interface AppChecks {
	id: string;
	route: string;
	/** A unique, disposable system user (lowercase letters/digits). */
	username: string;
	/** A field or status element that proves the app has loaded. */
	ready: string;
	readonlyDialog?: { open: string; field: string };
	readonlyControls?: string[];
	control: { object: string; method: string; args: Record<string, unknown> };
	extraDenied?: { object: string; method: string; args: Record<string, unknown> }[];
	config?: { name: string; section: string; option: string; value: string };
}
const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;

export function appChecks(app: AppChecks): void {
	const keys = new Set(
		Object.keys(
			JSON.parse(
				readFileSync(
					new URL(`../../apps/nuci-app-${app.id}/src/en.json`, import.meta.url),
					'utf8',
				),
			) as Record<string, string>,
		),
	);
	/** A scan of every tab takes longer on pages with many of them. */
	const allowForTabs = async (page: Page) =>
		test.setTimeout(slow(60_000 + 30_000 * (await page.locator('main [role=tab]').count())));

	/** No untranslated keys and no serious accessibility problem in what is shown now. */
	async function checkPage(page: Page, where: string) {
		const text = await page.evaluate(() => {
			const values: string[] = [];
			const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			for (let n = walker.nextNode(); n; n = walker.nextNode())
				if (n.textContent?.trim()) values.push(n.textContent.trim());
			for (const el of document.querySelectorAll('[aria-label],[placeholder]'))
				for (const a of ['aria-label', 'placeholder']) {
					const v = el.getAttribute(a);
					if (v) values.push(v.trim());
				}
			return values;
		});
		expect(
			text.filter((value) => keys.has(value)),
			where,
		).toEqual([]);
		await settled(page);
		const result = await new AxeBuilder({ page })
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		expect(
			result.violations
				.filter((v) => v.impact === 'serious' || v.impact === 'critical')
				.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.html) })),
			where,
		).toEqual([]);
	}

	for (const [locale, scheme] of [
		['de', 'dark'],
		['zh-CN', 'light'],
	] as const) {
		test(`${app.id}: ${locale} catalog and ${scheme} accessibility`, async ({ page }) => {
			await page.emulateMedia({ colorScheme: scheme });
			await login(page, app.route);
			await page.getByLabel('Language').selectOption(locale);
			await expect(page.locator('html')).toHaveAttribute('lang', locale);
			await expect(page.getByTestId(app.ready)).toBeVisible();
			await allowForTabs(page);
			await eachTab(page, (tab) => checkPage(page, tab));
			if (app.readonlyDialog) {
				await page.getByTestId(app.readonlyDialog.open).click();
				await expect(page.getByRole('dialog')).toBeVisible();
				await checkPage(page, 'dialog');
			}
		});
	}
	test(`${app.id}: read-only settings and denied service writes`, async ({ page }) => {
		const root = createRpc({ endpoint, storage: null });
		await root.session.login('root', rootPassword());
		const password = 'NuCI-app-viewer-test-1';
		await root.nuci.users.create({
			username: app.username,
			password,
			read: ['nuci-base', 'nuci-uci', `nuci-app-${app.id}`],
			write: [],
		});
		try {
			await loginAs(page, app.username, password, app.route);
			await expect(page.getByTestId(app.ready)).toBeVisible();
			// Not offered at all, or visibly disabled.
			for (const id of app.readonlyControls ?? []) {
				const control = page.getByTestId(id);
				if (await control.count()) await expect(control).toBeDisabled();
			}
			await allowForTabs(page);
			await eachTab(page, async (tab) => {
				for (const field of await page.locator('main [data-uci]:visible').all())
					expect(await field.isEditable(), tab).toBe(false);
			});
			if (app.readonlyDialog) {
				await page.getByTestId(app.readonlyDialog.open).click();
				expect(await page.getByTestId(app.readonlyDialog.field).isEditable()).toBe(false);
			}
			const viewer = createRpc({ endpoint, storage: null });
			await viewer.session.login(app.username, password);
			const denied = async (promise: Promise<unknown>) => {
				const error = await promise.catch((e: unknown) => e);
				expect(isRpcError(error) && error.isPermissionDenied).toBe(true);
			};
			try {
				for (const call of [app.control, ...(app.extraDenied ?? [])])
					await denied(viewer.client.call(call.object, call.method, call.args));
				if (app.config)
					await denied(
						viewer.uci.set(app.config.name, app.config.section, {
							[app.config.option]: app.config.value,
						}),
					);
			} finally {
				await viewer.session.logout();
			}
		} finally {
			await root.nuci.users.delete(app.username);
			await root.session.logout();
		}
	});
}
