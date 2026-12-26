// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { accountBadge, adapterName, deviceName, formatMac } from './softether';

describe('softether helpers', () => {
	it('accepts adapter names whose network device is unique', () => {
		const check = adapterName(['vpn0']);
		for (const ok of ['', 'vpn1', 'corp_nic-1']) expect(check(ok)).toBeNull();
		for (const bad of ['bad/name', 'bad name', 'twelve-chars'])
			expect(check(bad)).toBe('app.softether.nicInvalidError');
		expect(check('VPN0')).toBe('app.softether.nicTaken');
		expect(deviceName('VPN0')).toBe('vpn_vpn0');
		expect(deviceName('averylongadaptername')).toBe('vpn_averylongad');
	});

	it('formats MAC addresses and states', () => {
		expect(formatMac('5EB7A79BC828')).toBe('5E:B7:A7:9B:C8:28');
		expect(formatMac('already-custom')).toBe('already-custom');
		expect(accountBadge('Connected')).toBe('success');
		expect(accountBadge('Connecting')).toBe('warning');
		expect(accountBadge('Offline')).toBe('neutral');
	});
});
