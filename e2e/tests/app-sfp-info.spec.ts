// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { createRpc } from '../../packages/rpc/src/index';
import type { SfpListResponse, SfpModule } from '../../apps/nuci-app-sfp-info/src/api';
import { appChecks } from '../lib/app-coverage';
import { rootPassword } from '../lib/router';
import { login } from '../lib/ui';

const endpoint = `http://127.0.0.1:${process.env.NUCI_HTTP_PORT ?? '8080'}/ubus`;

test('SFP diagnostics: scans physical NICs via ethtool-full and renders graceful empty state on QEMU', async ({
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
		await expect(page.getByTestId('sfp-empty')).toContainText(
			String(res.interfaces_scanned.length),
		);
	} finally {
		await rpc.session.logout();
	}
});

// The lab has no SFP cage: the router's answer is replaced, the page is real.
test('SFP diagnostics: a QSFP module with four lanes, an alarm and a cable without readings', async ({
	page,
}) => {
	const lane = (channel: number) => ({
		channel,
		bias_current_ma: 30 + channel,
		tx_power_mw: 1,
		tx_power_dbm: 0,
		rx_power_mw: 0.1,
		rx_power_dbm: -10,
	});
	const none = {
		temperature_c: null,
		voltage_v: null,
		bias_current_ma: null,
		tx_power_mw: null,
		tx_power_dbm: null,
		rx_power_mw: null,
		rx_power_dbm: null,
	};
	const qsfp: SfpModule = {
		iface: 'sfp-wan',
		present: true,
		identifier: 'QSFP28',
		connector: 'LC',
		wavelength: 1310,
		vendor_name: 'Example Optics',
		vendor_oui: '00:1b:21',
		vendor_pn: 'QSFP28-100G-LR4',
		vendor_rev: 'A1',
		vendor_sn: 'EX0000001',
		date_code: '250115',
		transceiver_type: ['100G Base-LR4'],
		diagnostics: { ...none, temperature_c: 81.2, voltage_v: 3.31 },
		channels: [1, 2, 3, 4].map(lane),
		alarms: { temp_high: true },
		warnings: { temp_high: true, rx_power_low: true },
		thresholds: { temp_low_c: -5, temp_high_c: 75 },
	};
	const cable: SfpModule = {
		...qsfp,
		iface: 'sfp-lan',
		identifier: 'SFP',
		connector: 'Copper pigtail',
		wavelength: null,
		diagnostics: none,
		channels: [],
		alarms: {},
		warnings: {},
		thresholds: {},
	};
	await page.route('**/ubus', async (route) => {
		const body = route.request().postDataJSON() as
			{ params?: unknown[] } | { params?: unknown[] }[];
		const response = await route.fetch();
		const calls = Array.isArray(body) ? body : [body];
		const at = calls.findIndex((c) => c.params?.[1] === 'nuci.sfp-info');
		if (at < 0) return route.fulfill({ response });
		const answer = (await response.json()) as { result: unknown } | { result: unknown }[];
		const result = [0, { installed: true, interfaces_scanned: [], modules: [qsfp, cable] }];
		if (Array.isArray(answer)) answer[at]!.result = result;
		else answer.result = result;
		return route.fulfill({ response, json: answer });
	});
	await login(page, 'status/sfp-info');
	const wan = page.getByTestId('sfp-sfp-wan');
	await expect(wan).toContainText('Alarm: temperature high');
	await expect(wan).toContainText('Warning: receive power low');
	await expect(wan).not.toContainText('Warning: temperature high');
	const table = page.getByTestId('sfp-sfp-wan-readings');
	await expect(table.locator('tr', { hasText: 'Temperature' })).toContainText('-5.0 – 75.0');
	for (const n of [1, 2, 3, 4])
		await expect(table.locator('tr', { hasText: `Laser current, lane ${n}` })).toContainText(
			`3${n}.0`,
		);
	await expect(page.getByTestId('sfp-sfp-lan')).toContainText('No readings');
	await expect(page.getByTestId('sfp-sfp-lan-readings')).toHaveCount(0);
});

appChecks({
	id: 'sfp-info',
	route: 'status/sfp-info',
	username: 'nucisfpview',
	ready: 'sfp-empty',
	control: {
		object: 'uci',
		method: 'set',
		args: { config: 'system', section: '@system[0]', values: { hostname: 'denied' } },
	},
});
