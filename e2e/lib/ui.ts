// SPDX-License-Identifier: Apache-2.0
import { expect, type Page } from '@playwright/test';
import { rootPassword } from './router';
import { slow } from './timing';

/** Log in through the NuCI login form and wait for the shell. */
export async function login(page: Page, path = 'status/overview'): Promise<void> {
	await page.goto(`/nuci/#/${path}`);
	await page.getByLabel('Password').fill(rootPassword());
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page.getByTestId('sidebar')).toBeVisible();
}

/** Log in as another user (rpcd login) and wait for the shell. */
export async function loginAs(
	page: Page,
	username: string,
	password: string,
	path = 'status/overview',
): Promise<void> {
	await page.goto(`/nuci/#/${path}`);
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Log in' }).click();
	await expect(page.getByTestId('sidebar')).toBeVisible();
}

/**
 * Save & Apply, then wait until the router has confirmed the change. The bar goes
 * at that moment; the success toast of an earlier apply may still be on screen.
 * Leaving the page before makes the router roll back into whatever comes next.
 */
export async function saveAndApply(page: Page, opts: { countdown?: boolean } = {}): Promise<void> {
	await page.getByTestId('apply-apply').click();
	if (opts.countdown)
		await expect(page.getByTestId('apply-status')).toContainText('roll back in', {
			timeout: slow(30_000),
		});
	await expect(page.getByTestId('apply-bar')).toBeHidden({ timeout: slow(120_000) });
	await expect(page.getByText('Configuration applied.').last()).toBeVisible();
}
