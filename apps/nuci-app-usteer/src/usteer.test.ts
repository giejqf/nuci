// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { buildApRows, buildHearingRows, flagOpt, listArr, splitWlanKey, strOpt } from './usteer';

describe('usteer helpers', () => {
	it('reads usteer UCI option helpers', () => {
		const sec = {
			'.name': 'cfg01',
			'.type': 'usteer',
			'.anonymous': true,
			network: 'lan',
			syslog: '1',
			debug_level: '3',
			event_log_types: ['signal_kick', 'probe_req_deny'],
		};
		expect(strOpt(sec, 'network', 'lan')).toBe('lan');
		expect(flagOpt(sec, 'syslog', false)).toBe(true);
		expect(listArr(sec, 'event_log_types')).toEqual(['signal_kick', 'probe_req_deny']);
	});

	it('splits local and remote wlan identifiers', () => {
		expect(splitWlanKey('hostapd.phy0-ap0', 'This AP')).toEqual([
			'This AP',
			'hostapd.phy0-ap0',
		]);
		expect(splitWlanKey('192.168.1.2#hostapd.phy1-ap0', 'This AP')).toEqual([
			'192.168.1.2',
			'hostapd.phy1-ap0',
		]);
	});

	it('builds AP overview and hearing map rows', () => {
		const local = {
			'hostapd.phy0-ap0': {
				bssid: '00:11:22:33:44:55',
				ssid: 'Lab',
				freq: 5180,
				n_assoc: 1,
				noise: -90,
				load: 15,
				max_assoc: 32,
				roam_events: { source: 2, target: 3 },
			},
		};
		const aps = buildApRows(local, {}, 'This AP');
		expect(aps).toHaveLength(1);
		expect(aps[0]).toMatchObject({ ap: 'This AP', ssid: 'Lab', roam_src: 2, roam_tgt: 3 });

		const hearing = buildHearingRows(
			{ 'aa:bb:cc:dd:ee:ff': { 'hostapd.phy0-ap0': { connected: true, signal: -52 } } },
			local,
			{},
			'This AP',
		);
		expect(hearing).toHaveLength(1);
		expect(hearing[0]).toMatchObject({
			mac: 'aa:bb:cc:dd:ee:ff',
			ssid: 'Lab',
			connected: true,
			signal: -52,
		});
	});
});
