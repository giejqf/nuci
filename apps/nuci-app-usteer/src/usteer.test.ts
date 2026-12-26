// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await vi.importActual('../../../packages/ui/src/validators.ts'),
}));
import en from './en.json';
import {
	apRows,
	channelOf,
	clientRows,
	inRange,
	macLevel,
	networkName,
	NUMBERS,
	scriptPath,
	splitNode,
	ssid,
} from './usteer';

describe('usteer status', () => {
	const local = {
		'hostapd.phy0-ap0': {
			bssid: '02:00:00:00:00:00',
			ssid: 'Home',
			freq: 2437,
			n_assoc: 1,
			noise: 0,
			load: 12,
		},
	};
	const remote = {
		'192.168.1.2#hostapd.phy1-ap0': {
			ssid: 'Home',
			freq: 5180,
			noise: -91,
			roam_events: { source: 2, target: 3 },
		},
		'fe80::1%br-lan#hostapd.wlan0': {},
	};

	it('splits node names of this and other access points', () => {
		expect(splitNode('hostapd.phy0-ap0')).toEqual({ host: null, iface: 'phy0-ap0' });
		expect(splitNode('192.168.1.2#hostapd.phy1-ap0')).toEqual({
			host: '192.168.1.2',
			iface: 'phy1-ap0',
		});
	});

	it('lists local and remote access points', () => {
		const rows = apRows(local, remote);
		expect(rows.map((r) => r.host)).toEqual([null, '192.168.1.2', 'fe80::1%br-lan']);
		expect(rows[0]).toMatchObject({ clients: 1, noise: null, load: 12, roamedOut: 0 });
		expect(rows[1]).toMatchObject({ noise: -91, clients: null, roamedOut: 2, roamedIn: 3 });
	});

	it('joins clients with the access points that hear them', () => {
		const rows = clientRows(
			{
				'02:00:00:00:01:00': {
					'hostapd.phy0-ap0': { connected: true, signal: -58 },
					'192.168.1.2#hostapd.gone': { connected: false, signal: -80 },
				},
			},
			apRows(local, remote),
		);
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatchObject({ ssid: 'Home', freq: 2437, connected: true, signal: -58 });
		expect(rows[1]).toMatchObject({ ssid: '', freq: null, connected: false });
		expect(new Set(rows.map((r) => r.key)).size).toBe(2);
	});

	it('knows channels of all three bands', () => {
		expect(channelOf(2437)).toEqual({ channel: 6, band: '2.4' });
		expect(channelOf(2484)).toEqual({ channel: 14, band: '2.4' });
		expect(channelOf(5180)).toEqual({ channel: 36, band: '5' });
		expect(channelOf(5955)).toEqual({ channel: 1, band: '6' });
		expect(channelOf(60480)).toBeNull();
		expect(channelOf(null)).toBeNull();
	});
});

describe('usteer settings', () => {
	const all = Object.values(NUMBERS).flat();

	it('has a label, a valid default and a hint where one is announced', () => {
		const messages: Record<string, string> = en;
		expect(new Set(all.map((o) => o.key)).size).toBe(all.length);
		for (const o of all) {
			expect(inRange(o)(o.default), o.key).toBeNull();
			expect(messages[`app.usteer.${o.key}`], o.key).toBeTruthy();
			expect(!!messages[`app.usteer.${o.key}_help`], o.key).toBe('help' in o && !!o.help);
		}
	});

	it('accepts signal levels and ratios, no text', () => {
		const rule = inRange(all.find((o) => o.key === 'min_snr')!);
		expect(rule('-72')).toBeNull();
		expect(rule('25')).toBeNull();
		expect(rule('-172')).not.toBeNull();
		expect(rule('strong')).not.toBeNull();
	});

	it('checks names, paths and per-client levels', () => {
		expect(networkName('lan')).toBeNull();
		expect(networkName('lan;reboot')).not.toBeNull();
		expect(scriptPath('/etc/usteer/node-up.sh')).toBeNull();
		expect(scriptPath('node-up.sh')).not.toBeNull();
		expect(macLevel('02:00:00:00:01:00,2')).toBeNull();
		expect(macLevel('02:00:00:00:0A:00,2')).not.toBeNull();
		expect(macLevel('02:00:00:00:01:00')).not.toBeNull();
		expect(ssid('x'.repeat(32))).toBeNull();
		expect(ssid('ü'.repeat(17))).not.toBeNull();
	});
});
