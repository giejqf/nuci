// SPDX-License-Identifier: Apache-2.0
// Phase 15: fixes for problems found while capturing the design-request
// screenshots (docs/design/DesignRequest.md).

import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index.ts';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';
import { slow } from '../lib/timing';

const base = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}`;

async function api() {
	const rpc = createRpc({ endpoint: `${base}/ubus`, storage: null });
	await rpc.session.login('root', rootPassword());
	return rpc;
}

test('overview lists radios whose networks are all disabled', async ({ page }) => {
	const radios = await (await api()).network.wireless();
	test.skip(!Object.keys(radios).length, 'the lab has no radios');
	const idle = Object.entries(radios)
		.filter(([, r]) => !r.interfaces?.length)
		.map(([name]) => name);

	await login(page);
	const card = page.getByTestId('overview-wireless');
	await expect(card).not.toContainText('No wireless devices');
	for (const radio of idle)
		await expect(
			card.getByTestId('overview-radio-idle').filter({ hasText: radio }),
		).toBeVisible();
});

test('on a phone, table row actions stay on screen (wireless, port forwards)', async ({ page }) => {
	await login(page, 'network/wireless'); // desktop layout: login() waits for the sidebar
	await page.setViewportSize({ width: 390, height: 844 });
	const inView = async (name: RegExp) => {
		const box = await page.getByRole('button', { name }).first().boundingBox();
		expect(box).not.toBeNull();
		expect(box!.x).toBeGreaterThanOrEqual(0);
		expect(box!.x + box!.width).toBeLessThanOrEqual(390);
	};

	await expect(page.getByTestId('radio-radio0-ifaces')).toBeVisible();
	await inView(/^Edit /);

	await page.goto('/nuci/#/firewall/forwards');
	await page.getByTestId('forwards-add').click();
	await page.getByTestId('fwd-name').fill('e2e-mobile');
	await page.getByTestId('fwd-src-dport').fill('8023');
	await page.getByTestId('fwd-dest-ip').fill('192.168.1.51');
	await page.getByTestId('forwards-done').click();
	await inView(/^Delete e2e-mobile$/);
	await page.getByRole('button', { name: 'Delete e2e-mobile' }).click();
	await expect(page.getByTestId('apply-bar')).toHaveCount(0);
});

test('an add dialog stages nothing until Done, and Done says what is missing', async ({ page }) => {
	await login(page, 'firewall/forwards');
	await page.getByTestId('forwards-add').click();
	const dialog = page.getByTestId('forwards-editor');
	await expect(dialog).toBeVisible();
	await expect(page.getByTestId('apply-bar')).toHaveCount(0);

	// Done on an empty form: errors appear, the dialog stays open.
	await page.getByTestId('forwards-done').click();
	await expect(dialog.getByRole('alert').first()).toBeVisible();
	await expect(dialog).toBeVisible();
	await expect(page.getByTestId('apply-bar')).toHaveCount(0);

	// Cancel leaves nothing behind.
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByTestId('apply-bar')).toHaveCount(0);

	// Leaving the page with the dialog open does not leave a draft either.
	await page.getByTestId('forwards-add').click();
	await page.getByTestId('fwd-name').fill('e2e-abandoned');
	await page.goto('/nuci/#/firewall/rules');
	await expect(page.getByTestId('apply-bar')).toHaveCount(0);
	await page.goto('/nuci/#/firewall/forwards');
	await expect(page.getByTestId('forwards')).not.toContainText('e2e-abandoned');
});

test('software: without package lists the page says so and search downloads them', async ({
	page,
}) => {
	test.setTimeout(slow(300_000));
	// What a router looks like after a reboot: /var/cache/apk is tmpfs.
	await (await api()).file.exec('/bin/rm', ['-rf', '/var/cache/apk']);

	await login(page, 'system/software');
	await expect(page.getByTestId('pkg-lists-missing')).toBeVisible();
	await page.getByRole('tab', { name: 'Available' }).click();
	await page.getByTestId('pkg-search').fill('tree');
	await page.getByRole('button', { name: 'Search' }).click();
	await expect(page.getByTestId('pkg-results').getByRole('row', { name: /^tree\b/ })).toBeVisible(
		{ timeout: slow(180_000) },
	);
	await expect(page.getByTestId('pkg-lists-missing')).toHaveCount(0);
	expect((await (await api()).nuci.pkg.lists()).count).toBeGreaterThan(0);
});

test('narrow screens keep status, log messages and configuration controls readable', async ({
	page,
}) => {
	await login(page);
	await page.setViewportSize({ width: 320, height: 720 });
	const fits = async (route: string, testId: string) => {
		await page.goto('/nuci/#/' + route);
		await expect(page.getByTestId(testId)).toBeVisible();
		await expect
			.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), {
				message: route,
			})
			.toBe(0);
	};

	await fits('status/overview', 'overview-interfaces');
	await fits('status/realtime', 'chart-load');
	await expect(page.getByTestId('chart-load').getByRole('img')).toBeInViewport({ ratio: 1 });
	await fits('status/syslog', 'syslog');
	const line = page.getByTestId('syslog-line').first();
	await expect(line).toBeVisible();
	// Metadata used to consume nearly all of the row, leaving one letter per line.
	await expect
		.poll(() => line.evaluate((el) => el.lastElementChild!.clientWidth / el.clientWidth))
		.toBeGreaterThan(0.9);
	await fits('system/admin', 'ssh-keys');
	await fits('system/startup', 'init-scripts');
	await fits('network/interfaces', 'iface-lan-edit');

	await fits('network/devices', 'bridge-vlans-add');
	await page.getByTestId('bridge-vlans-add').click();
	await page.getByTestId('bvlan-device').selectOption('br-lan');
	const ports = page.getByTestId('bvlan-ports');
	await expect(ports).toBeVisible();
	// The heading and the controls use the full width of the dialog.
	await expect
		.poll(() =>
			ports.evaluate((el) =>
				Math.min(
					...[...el.querySelectorAll('h3, select')].map(
						(e) => e.clientWidth / el.clientWidth,
					),
				),
			),
		)
		.toBeGreaterThan(0.9);
	await page.keyboard.press('Escape');
});

test('table actions stay within their cards when the sidebar opens', async ({ page }) => {
	test.setTimeout(slow(120_000));
	await login(page);
	for (const width of [320, 768, 1024]) {
		await page.setViewportSize({ width, height: 720 });
		for (const [route, id] of [
			['status/overview', 'overview-interfaces'],
			['status/processes', 'processes'],
			['system/startup', 'init-scripts'],
			['firewall/zones', 'zones'],
			['firewall/nat', 'nat'],
		] as const) {
			await page.goto('/nuci/#/' + route);
			const table = page.getByTestId(id).getByRole('region');
			await expect(table).toBeVisible();
			await expect
				.poll(() => table.evaluate((el) => el.scrollWidth - el.clientWidth), {
					message: route + ' at ' + width,
				})
				.toBe(0);
		}
	}
});

test('a staged change leaves the mobile toolbar and all review actions on screen', async ({
	page,
}) => {
	await login(page, 'system/general');
	await page.setViewportSize({ width: 320, height: 640 });
	await page.getByTestId('hostname').fill('mobile-review');
	await expect(page.getByTestId('apply-review')).toHaveText('1 unsaved change');
	await expect(page.getByTestId('logout')).toBeInViewport({ ratio: 1 });
	await expect(page.getByTestId('apply-apply')).toBeInViewport({ ratio: 1 });
	await page.getByTestId('apply-review').click();
	const review = page.getByTestId('apply-review-modal');
	await expect(review).toBeVisible();
	for (const button of await review.getByRole('button').all()) {
		await expect(button).toBeInViewport({ ratio: 1 });
	}
	await review.getByRole('button', { name: 'Close' }).click();
	await page.getByTestId('apply-save').click();
	const notice = page.getByTestId('toast-success');
	await expect(notice).toBeVisible();
	const bar = page.getByTestId('apply-bar');
	await expect
		.poll(async () => {
			const bottom = await notice.evaluate((el) => el.getBoundingClientRect().bottom);
			return bottom <= (await bar.evaluate((el) => el.getBoundingClientRect().top));
		})
		.toBe(true);
	await page.getByTestId('apply-revert').click();
	await expect(page.getByTestId('apply-bar')).toBeHidden();
});

test('the mobile menu moves keyboard focus and releases it on close or resize', async ({
	page,
}) => {
	await login(page);
	await page.setViewportSize({ width: 360, height: 740 });
	const open = page.getByRole('button', { name: 'Open navigation' });
	const close = page.getByRole('complementary').getByRole('button', { name: 'Close' });
	await open.focus();
	await page.keyboard.press('Enter');
	await expect(close).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(open).toBeFocused();
	await expect(open).toHaveAttribute('aria-expanded', 'false');

	await open.click();
	await close.click();
	await expect(open).toBeFocused();
	await open.click();
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.getByRole('main')).toBeVisible();
	await expect(page.getByTestId('sidebar')).toBeVisible();
});
