// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', () => ({
	asString: (v: unknown) => (Array.isArray(v) ? v.join(' ') : ((v as string) ?? '')),
	asList: (v: unknown) =>
		Array.isArray(v) ? v : v ? (v as string).split(/\s+/).filter(Boolean) : [],
}));
import * as x from './travelmate';

type Value = string | string[];
interface Section {
	'.name': string;
	'.type': string;
	[option: string]: Value;
}

/** A minimal staging model over plain objects. */
function model(configs: Record<string, Section[]>) {
	let added = 0;
	const find = (config: string, name: string) =>
		configs[config]?.find((s) => s['.name'] === name);
	return {
		configs,
		sections: (config: string, type?: string) =>
			(configs[config] ?? []).filter((s) => !type || s['.type'] === type),
		getSection: find,
		get: (config: string, name: string, option: string) => find(config, name)?.[option],
		set(config: string, name: string, option: string, value: Value | null | undefined) {
			const section = find(config, name)!;
			if (value == null) delete section[option];
			else section[option] = value;
		},
		add(config: string, type: string, name = `new${++added}`, values = {}) {
			(configs[config] ??= []).push({ '.name': name, '.type': type, ...values });
			return name;
		},
		remove(config: string, name: string) {
			configs[config] = configs[config]!.filter((s) => s['.name'] !== name);
		},
	};
}
const store = (configs: Record<string, Section[]> = {}) => {
	const m = model({
		travelmate: [{ '.name': 'global', '.type': 'travelmate', trm_iface: 'trm_wwan' }],
		wireless: [{ '.name': 'radio0', '.type': 'wifi-device', band: '2g' }],
		...configs,
	});
	return m as typeof m & Parameters<typeof x.saveUplink>[0];
};
const hotel = { ...x.newUplink('radio0'), ssid: 'Hotel', key: 'secret-key' };

describe('uplinks', () => {
	it('stages the wireless client entry travelmate connects, not only its own section', () => {
		const uci = store();
		x.saveUplink(uci, null, { ...hotel, bssid: 'aa:bb:cc:00:11:22' });
		expect(uci.sections('wireless', 'wifi-iface')).toEqual([
			{
				'.name': 'trm_uplink1',
				'.type': 'wifi-iface',
				mode: 'sta',
				disabled: '1',
				network: 'trm_wwan',
				device: 'radio0',
				ssid: 'Hotel',
				bssid: 'AA:BB:CC:00:11:22',
				encryption: 'psk2',
				key: 'secret-key',
			},
		]);
		expect(uci.sections('travelmate', 'uplink')).toEqual([
			{
				'.name': 'new1',
				'.type': 'uplink',
				device: 'radio0',
				ssid: 'Hotel',
				bssid: 'AA:BB:CC:00:11:22',
				enabled: '1',
			},
		]);
		expect(x.isDuplicate(uci, null, { ...hotel, bssid: 'aa:bb:cc:00:11:22' })).toBe(true);
		expect(x.isDuplicate(uci, 'new1', { ...hotel, bssid: 'aa:bb:cc:00:11:22' })).toBe(false);
		expect(x.isDuplicate(uci, null, hotel)).toBe(false);
	});

	it('keeps both sections in step on an edit and removes both', () => {
		const uci = store();
		x.saveUplink(uci, null, hotel);
		uci.set('wireless', 'trm_uplink1', 'ieee80211w', '1');
		x.saveUplink(uci, 'new1', {
			...x.readUplink(uci, 'new1'),
			ssid: 'Cafe',
			encryption: 'none',
		});
		const [station, ...others] = uci.sections('wireless', 'wifi-iface');
		expect(others).toEqual([]);
		expect(station).toMatchObject({ ssid: 'Cafe', encryption: 'none', ieee80211w: '1' });
		expect(station).not.toHaveProperty('key');
		expect(x.readUplink(uci, 'new1')).toMatchObject({ ssid: 'Cafe', key: '' });

		x.removeUplink(uci, 'new1');
		expect(uci.sections('wireless', 'wifi-iface')).toEqual([]);
		expect(uci.sections('travelmate', 'uplink')).toEqual([]);
	});

	it('takes over a client entry that was joined on the Wireless page', () => {
		const uci = store();
		uci.add('wireless', 'wifi-iface', 'joined', {
			mode: 'sta',
			device: 'radio0',
			ssid: 'Hotel',
			network: 'wwan',
		});
		x.saveUplink(uci, null, hotel);
		expect(uci.sections('wireless', 'wifi-iface')).toHaveLength(1);
		expect(uci.getSection('wireless', 'joined')).toMatchObject({
			network: 'trm_wwan',
			key: 'secret-key',
		});
	});
});

it('stages the uplink interface in network, firewall and travelmate together', () => {
	const uci = store({
		travelmate: [],
		network: [{ '.name': 'wan', '.type': 'interface', proto: 'dhcp' }],
		firewall: [
			{ '.name': 'z1', '.type': 'zone', name: 'lan', network: ['lan'] },
			{ '.name': 'z2', '.type': 'zone', name: 'wan', network: 'wan wan6' },
		],
	});
	uci.add('wireless', 'wifi-iface', 'trm_uplink1', { mode: 'sta', network: 'old' });
	uci.add('wireless', 'wifi-iface', 'mine', { mode: 'sta', network: 'wwan' });
	x.stageInterface(uci, 'trm_wwan', 'wan', '100');
	x.stageInterface(uci, 'trm_wwan', 'wan', '100');
	expect(uci.getSection('network', 'trm_wwan')).toMatchObject({ proto: 'dhcp', metric: '100' });
	expect(uci.getSection('network', 'trm_wwan6')).toMatchObject({
		proto: 'dhcpv6',
		device: '@trm_wwan',
	});
	expect(uci.configs.network).toHaveLength(3);
	expect(uci.get('firewall', 'z2', 'network')).toEqual(['wan', 'wan6', 'trm_wwan', 'trm_wwan6']);
	expect(uci.getSection('travelmate', 'global')).toMatchObject({
		trm_iface: 'trm_wwan',
		trm_enabled: '1',
	});
	expect(uci.get('wireless', 'trm_uplink1', 'network')).toBe('trm_wwan');
	expect(uci.get('wireless', 'mine', 'network')).toBe('wwan');
});

it('reads the state file of travelmate 2.4.9-r8', () => {
	const state = (travelmate_status: string, station_id = 'radio0/A/B Cafe/-') =>
		x.parseRuntime({
			travelmate_status,
			station_id,
			backend_ver: '2.4.9-r8',
			station_subnet: '10.77.0.0 (lan: 192.168.1.0)',
		});
	expect(state('connected, net ok/68')).toEqual({
		state: 'connected',
		quality: 68,
		device: 'radio0',
		ssid: 'A/B Cafe',
		mac: '',
		subnet: '10.77.0.0',
		version: '2.4.9-r8',
	});
	expect(state("connected, net cp 'login.example'/40")).toMatchObject({
		state: 'portal',
		quality: 40,
	});
	expect(state('connected, net nok/50').state).toBe('offline');
	expect(state('connected, -')).toMatchObject({ state: 'connected', quality: null });
	expect(state('processing').state).toBe('searching');
	expect(state('program error').state).toBe('error');
	expect(state('not connected', '-/-/-')).toMatchObject({ state: 'idle', device: '', ssid: '' });
});

it('splits syslog lines', () => {
	expect(
		x.parseLog([
			'Fri Dec 25 04:11:30 2026 user.err trm-2.4.9-r8[6317]: travelmate is disabled',
			'something else',
		]),
	).toEqual([
		{
			key: 0,
			time: 'Dec 25 04:11:30',
			level: 3,
			source: 'trm-2.4.9-r8',
			msg: 'travelmate is disabled',
		},
		{ key: 1, time: '', level: 6, msg: 'something else' },
	]);
});

it('names the encryption of scanned networks', () => {
	const enc = (wpa: number[], authentication: string[]) =>
		x.scannedEncryption({ encryption: { enabled: true, wpa, authentication } });
	expect(x.scannedEncryption({})).toBe('none');
	expect(enc([2], ['psk'])).toBe('psk2');
	expect(enc([1, 2], ['psk'])).toBe('psk-mixed');
	expect(enc([2, 3], ['psk', 'sae'])).toBe('sae-mixed');
	expect(enc([3], ['sae'])).toBe('sae');
	expect(enc([3], ['owe'])).toBe('owe');
	expect(enc([2], ['802.1x'])).toBe('unsupported');
});

it('validates what travelmate and hostapd accept', () => {
	expect(x.interfaceName('trm_wwan')).toBeNull();
	expect(x.interfaceName('bad-name')).toBe('app.travelmate.err_interface');
	expect(x.interfaceName('fifteen_letters')).toBe('app.travelmate.err_interface');
	expect(x.ssid('字'.repeat(10))).toBeNull();
	expect(x.ssid('字'.repeat(11))).toBe('wireless.ssid_invalid');
	expect(x.wifiKey('1234567')).toBe('wireless.key_invalid');
	expect(x.wifiKey('a'.repeat(64))).toBeNull();
	expect(x.wifiKey('x'.repeat(64))).toBe('wireless.key_invalid');
	expect(x.macaddr('00:11:22:33:44:5')).toBe('app.travelmate.err_mac');
	expect(x.httpUrl('http://detectportal.firefox.com')).toBeNull();
	expect(x.httpUrl('https://example.com')).toBe('app.travelmate.err_url');
	expect(x.ssidPattern('Printer *')).toBe('app.travelmate.err_pattern');
});
