// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { filterStations, formatTimestamp } from './wifihistory';

describe('wifihistory helpers', () => {
	const sample = [
		{
			mac: 'AA:BB:CC:DD:EE:01',
			hostname: 'laptop',
			ipv4: '192.168.1.50',
			network: 'HomeWiFi',
			ifname: 'phy0-ap0',
			connected: true,
			signal: -55,
			noise: -92,
			first_seen: 1700000000,
			last_seen: 1700000500,
		},
		{
			mac: 'AA:BB:CC:DD:EE:02',
			hostname: 'phone',
			ipv4: '192.168.1.51',
			network: 'GuestWiFi',
			ifname: 'phy1-ap0',
			connected: false,
			signal: -70,
			noise: -92,
			first_seen: 1700000000,
			last_seen: 1700000200,
		},
	];

	it('filters by connection state and search query', () => {
		expect(filterStations(sample, 'connected', '')).toHaveLength(1);
		expect(filterStations(sample, 'disconnected', '')).toHaveLength(1);
		expect(filterStations(sample, 'all', 'guest')).toHaveLength(1);
		expect(filterStations(sample, 'all', 'EE:01')).toHaveLength(1);
	});

	it('formats timestamps and handles zero epochs', () => {
		expect(formatTimestamp(0)).toBe('-');
		expect(formatTimestamp(1700000000).length).toBeGreaterThan(4);
	});
});
