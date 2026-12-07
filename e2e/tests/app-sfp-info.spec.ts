// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index';
import type { SfpListResponse } from '../../apps/nuci-app-sfp-info/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;

test('SFP Diagnostics: scans physical NICs via ethtool-full and renders graceful empty state on QEMU', async ({
	page,
}) => {
	const rpc = createRpc({ endpoint, storage: null });
	await rpc.session.login('root', rootPassword());
	try {
		const res = await rpc.client.call<SfpListResponse>('nuci.sfp-info', 'list');
		expect(res.installed).toBe(true);
		expect(Array.isArray(res.interfaces_scanned)).toBe(true);
		expect(res.interfaces_scanned.length).toBeGreaterThan(0);
		expect(Array.isArray(res.modules)).toBe(true);

		await login(page, 'status/sfp-info');
		await expect(page.getByTestId('sfp-scanned')).toContainText(
			String(res.interfaces_scanned.length),
		);
		await expect(page.getByTestId('sfp-empty')).toBeVisible();
		await page.getByTestId('sfp-refresh').click();
		await expect(page.getByTestId('sfp-empty')).toBeVisible();
	} finally {
		await rpc.session.logout();
	}
});

appChecks({
	id: 'sfp-info',
	route: 'status/sfp-info',
	username: 'nucisfpview',
	ready: 'sfp-refresh',
	control: {
		object: 'uci',
		method: 'set',
		args: { config: 'system', section: '@system[0]', values: { hostname: 'denied' } },
	},
});
