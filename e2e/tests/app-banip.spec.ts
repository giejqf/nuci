// SPDX-License-Identifier: Apache-2.0
// nuci-app-banip on the lab router with the real banIP: own lists only (no
// feed downloads), so the test does not need the internet.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createRpc, isRpcError } from '../../packages/rpc/src/index.ts';
import { rootPassword } from '../lib/router';
import { slow } from '../lib/timing';
import { restoreConfig } from '../lib/uci';
import { saveAndApply, login, loginAs } from '../lib/ui';

const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;
const BLOCKED = '203.0.113.7';
const NET = '198.51.100.0/24';

async function api() {
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	return rpc;
}
type Rpc = Awaited<ReturnType<typeof api>>;

/** Elements of a banIP set as nft prints them; '' while the table or set is missing. */
async function setContent(rpc: Rpc, set: string): Promise<string> {
	const r = await rpc.file.exec('/usr/sbin/nft', ['list', 'set', 'inet', 'banIP', set]);
	return r.code ? '' : (r.stdout ?? '');
}

const call = <T>(rpc: Rpc, method: string, args: Record<string, unknown> = {}) =>
	rpc.client.call<T>('nuci.banip', method, args);

/** The lists are loaded: running, and no longer updating. */
async function expectActive(page: Page) {
	await expect(page.getByTestId('banip-running')).toHaveText('Running', {
		timeout: slow(180_000),
	});
	await expect(page.getByTestId('banip-state')).toHaveCount(0, { timeout: slow(180_000) });
}

test.describe.configure({ mode: 'serial' });

test('banip: own lists are loaded into nft sets, changes apply with rollback, removal unblocks', async ({
	page,
}) => {
	test.setTimeout(slow(600_000));
	const rpc = await api();
	const uciBefore = await rpc.uci.getAll('banip');
	const listsBefore = await call<{ allow: string[]; block: string[] }>(rpc, 'lists');

	try {
		// Start from a quiet banIP: off, no feeds, empty own lists.
		await call(rpc, 'run', { action: 'stop' }).catch(() => {});
		await call(rpc, 'set_list', { list: 'block', lines: [] });
		await call(rpc, 'set_list', { list: 'allow', lines: [] });

		await login(page, 'services/banip');
		await expect(page.getByRole('heading', { level: 1, name: 'banIP' })).toBeVisible();
		await expect(page.getByTestId('banip-running')).toHaveText('Stopped');
		await expect(page.getByTestId('banip-start')).toBeDisabled();

		// The feed catalogue comes from the router; nothing is selected, so nothing is downloaded.
		await page.getByRole('tab', { name: 'Feeds' }).click();
		const feeds = page.getByTestId('banip-ban_feed');
		await expect
			.poll(() => feeds.getByRole('checkbox').count(), { timeout: slow(30_000) })
			.toBeGreaterThanOrEqual(40);
		await expect(feeds.getByRole('checkbox', { checked: true })).toHaveCount(0);

		// The router refuses a line banIP would not read as an entry (or run as a command).
		await expect(
			call(rpc, 'set_list', { list: 'block', lines: ['203.0.113.7; reboot'] }),
		).rejects.toThrow();

		// Own blocklist, edited in the browser: the form checks it too.
		await page.getByRole('tab', { name: 'Own lists' }).click();
		const block = page.getByTestId('banip-list-block');
		await block.fill(`${BLOCKED}\n${NET} # e2e network\nnot an address`);
		await expect(page.getByText('Not an entry: “not an address”')).toBeVisible();
		await expect(page.getByTestId('banip-save-block')).toBeDisabled();
		await block.fill(`${BLOCKED}\n${NET} # e2e network`);
		await page.getByTestId('banip-save-block').click();
		await expect(page.getByTestId('banip-save-block')).toBeDisabled();
		await expect(page.getByText('Saved; banIP uses the list when it starts.')).toBeVisible();

		// Settings: packet counters and a limit, staged with the enable switch.
		await page.getByRole('tab', { name: 'Settings' }).click();
		await page.getByTestId('banip-ban_nftcount').check();
		await page.getByLabel('SYN limit').fill('12');
		await page.getByTestId('banip-enabled').check();
		await saveAndApply(page, { countdown: true });

		// The nuci-banip service reloads banIP after the apply.
		await expectActive(page);
		const cfg = (await rpc.uci.getAll('banip')).global!;
		expect(cfg.ban_enabled).toBe('1');
		expect(cfg.ban_nftcount).toBe('1');
		expect(cfg.ban_synlimit).toBe('12');
		const set = await setContent(rpc, 'blocklist.v4');
		expect(set).toContain(BLOCKED);
		expect(set).toContain('198.51.100.0/24');
		await page.getByRole('tab', { name: 'Overview' }).click();
		await expect(page.getByTestId('banip-sets')).not.toHaveText('—');

		// Look the address up in the sets, and an address inside the blocked network.
		await page.getByRole('tab', { name: 'Report and lookup' }).click();
		await page.getByTestId('banip-lookup').fill('198.51.100.77');
		await page.getByTestId('banip-lookup-go').click();
		await expect(page.getByTestId('banip-lookup-result')).toContainText(
			"IP found in Set 'blocklist.v4'",
			{ timeout: slow(60_000) },
		);
		await page.getByTestId('banip-lookup').fill('192.0.2.200');
		await page.getByTestId('banip-lookup-go').click();
		await expect(page.getByTestId('banip-lookup-result')).toContainText('IP not found', {
			timeout: slow(60_000),
		});

		// The entries of one set, chosen from the loaded ones.
		await page.getByTestId('banip-content').selectOption('blocklist.v4');
		await page.getByTestId('banip-content-go').click();
		await expect(page.getByTestId('banip-content-result')).toContainText(BLOCKED, {
			timeout: slow(60_000),
		});

		// The set report is a job; the table then lists the blocklist with its entries.
		await page.getByTestId('banip-report-run').click();
		const row = page
			.getByTestId('banip-sets-table')
			.getByRole('row', { name: /blocklist\.v4 / });
		await expect(row).toBeVisible({ timeout: slow(120_000) });
		await expect(row.getByRole('cell').nth(1)).toHaveText('2');

		// Removing the address in the browser takes it out of the set (a reload follows the save).
		await page.getByRole('tab', { name: 'Own lists' }).click();
		await expect(page.getByTestId('banip-list-block')).toHaveValue(
			`${BLOCKED}\n${NET} # e2e network`,
		);
		await page.getByTestId('banip-list-block').fill(`${NET} # e2e network`);
		await page.getByTestId('banip-save-block').click();
		await expect(page.getByText('Saved; banIP is updating.')).toBeVisible();
		await expect
			.poll(async () => await setContent(rpc, 'blocklist.v4'), {
				timeout: slow(120_000),
				intervals: [2_000],
			})
			.not.toContain(BLOCKED);
		expect(await setContent(rpc, 'blocklist.v4')).toContain('198.51.100.0/24');

		// Turn it off again: the apply reloads banIP, which removes its table.
		await page.getByTestId('banip-enabled').uncheck();
		await saveAndApply(page, { countdown: true });
		await expect(page.getByTestId('banip-state')).toHaveText('Switched off', {
			timeout: slow(120_000),
		});
		await expect.poll(async () => await setContent(rpc, 'blocklist.v4')).toBe('');
	} finally {
		await restoreConfig(rpc, 'banip', uciBefore);
		await rpc.uci.apply(false);
		await call(rpc, 'run', { action: 'stop' }).catch(() => {});
		await call(rpc, 'set_list', { list: 'block', lines: listsBefore.block }).catch(() => {});
		await call(rpc, 'set_list', { list: 'allow', lines: listsBefore.allow }).catch(() => {});
	}
});

test('banip: start, stop and reload from the page', async ({ page }) => {
	test.setTimeout(slow(300_000));
	const rpc = await api();
	const uciBefore = await rpc.uci.getAll('banip');
	// banIP only starts with ban_enabled=1: set it directly (this test is about the buttons).
	await rpc.uci.set('banip', 'global', { ban_enabled: '1' });
	await rpc.uci.apply(false);

	try {
		await login(page, 'services/banip');
		await expectActive(page);
		await page.getByTestId('banip-stop').click();
		await expect(page.getByTestId('banip-running')).toHaveText('Stopped', {
			timeout: slow(60_000),
		});
		expect(await setContent(rpc, 'blocklist.v4')).toBe('');
		await page.getByTestId('banip-start').click();
		await expectActive(page);
		expect(await setContent(rpc, 'blocklist.v4')).toContain('set blocklist.v4');
		await page.getByTestId('banip-reload').click();
		await expect(page.getByText('Updating banIP.')).toBeVisible();
		await expectActive(page);

		// Start at boot, off and on again.
		await page.getByTestId('banip-disable').click();
		await expect(page.getByTestId('banip-boot')).toHaveText('Does not start at boot', {
			timeout: slow(30_000),
		});
		await page.getByTestId('banip-enable').click();
		await expect(page.getByTestId('banip-boot')).toHaveText('Starts at boot', {
			timeout: slow(30_000),
		});
	} finally {
		await restoreConfig(rpc, 'banip', uciBefore);
		await rpc.uci.apply(false);
		await call(rpc, 'run', { action: 'stop' }).catch(() => {});
	}
});

const TABS = 5;

for (const scheme of ['light', 'dark'] as const) {
	test(`banip: no serious accessibility violations on any tab (${scheme})`, async ({ page }) => {
		test.setTimeout(slow(300_000));
		await page.emulateMedia({ colorScheme: scheme });
		await login(page, 'services/banip');
		await expect(page.getByTestId('banip-running')).toBeVisible();
		const problems: string[] = [];
		for (let i = 0; i < TABS; i++) {
			await page.getByRole('tab').nth(i).click();
			await page.waitForLoadState('networkidle').catch(() => {});
			await expect(page.getByRole('tabpanel')).toBeVisible();
			// The feed catalogue arrives asynchronously.
			if (i === 1) await expect(page.getByTestId('banip-ban_feed')).toBeVisible();
			const result = await new AxeBuilder({ page })
				.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
				.analyze();
			for (const v of result.violations)
				if (v.impact === 'serious' || v.impact === 'critical')
					problems.push(
						`tab ${i}: ${v.id} (${v.impact}) ${v.nodes
							.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 120)}`)
							.slice(0, 3)
							.join(' | ')}`,
					);
		}
		expect(problems, problems.join('\n')).toEqual([]);
	});
}

test('banip: a read-only user sees no controls and cannot act', async ({ page }) => {
	const root = await api();
	const [username, password] = ['e2ebanview', 'NuCI-app-viewer-test-1'];
	await root.nuci.users.create({
		username,
		password,
		read: ['nuci-base', 'nuci-uci', 'nuci-app-banip'],
		write: [],
	});
	try {
		await loginAs(page, username, password, 'services/banip');
		await expect(page.getByTestId('banip-running')).toBeVisible();
		await expect(page.getByTestId('banip-start')).toHaveCount(0);
		await expect(page.getByTestId('banip-enabled')).toBeDisabled();
		await page.getByRole('tab', { name: 'Own lists' }).click();
		await expect(page.getByTestId('banip-list-block')).not.toBeEditable();
		await expect(page.getByTestId('banip-save-block')).toHaveCount(0);
		const viewer = createRpc({ endpoint: `${base}/ubus`, storage: null });
		await viewer.session.login(username, password);
		for (const [method, args] of [
			['run', { action: 'stop' }],
			['set_list', { list: 'block', lines: [] }],
			['search', { ip: BLOCKED }],
		] as const) {
			const e = await call(viewer, method, args).catch((x: unknown) => x);
			expect(isRpcError(e) && e.isPermissionDenied, method).toBe(true);
		}
		await viewer.session.logout();
	} finally {
		await root.nuci.users.delete(username);
		await root.session.logout();
	}
});

const KEYS = new Set(
	Object.keys(
		JSON.parse(
			readFileSync(
				join(import.meta.dirname, '../../apps/nuci-app-banip/src/en.json'),
				'utf8',
			),
		) as Record<string, string>,
	),
);

for (const [locale, tab] of [
	['de', 'Einstellungen'],
	['zh-CN', '设置'],
] as const) {
	test(`banip: every tab is translated (${locale})`, async ({ page }) => {
		test.setTimeout(slow(300_000));
		await page.addInitScript((l) => localStorage.setItem('nuci.locale', l), locale);
		await page.goto('/nuci/#/services/banip');
		await page.locator('#login-pass').fill(rootPassword());
		await page.locator('form[data-testid="login-form"] button[type="submit"]').click();
		await expect(page.getByTestId('banip-running')).toBeVisible();
		await expect(page.getByRole('tab', { name: tab })).toBeVisible();
		const problems: string[] = [];
		for (let i = 0; i < TABS; i++) {
			await page.getByRole('tab').nth(i).click();
			await page.waitForLoadState('networkidle').catch(() => {});
			if (i === 1) await expect(page.getByTestId('banip-ban_feed')).toBeVisible();
			const texts = await page.evaluate(() => {
				const out: string[] = [];
				const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
				for (let n = walker.nextNode(); n; n = walker.nextNode()) {
					const s = n.textContent?.trim();
					if (s) out.push(s);
				}
				for (const el of document.querySelectorAll('[aria-label],[title],[placeholder]'))
					for (const a of ['aria-label', 'title', 'placeholder']) {
						const v = el.getAttribute(a);
						if (v) out.push(v.trim());
					}
				return out;
			});
			for (const s of new Set(texts)) if (KEYS.has(s)) problems.push(`tab ${i}: ${s}`);
		}
		expect(problems, problems.join('\n')).toEqual([]);
	});
}
