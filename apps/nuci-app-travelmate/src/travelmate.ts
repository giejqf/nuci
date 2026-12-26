// SPDX-License-Identifier: Apache-2.0
//
// Travelmate connects the Wi-Fi client entries (mode `sta`) of the wireless
// configuration and looks up its own `uplink` section for each of them by
// radio, SSID and BSSID. An uplink is therefore always both sections.

import type { HostUci } from '@nuci/app-sdk';
import { asList, asString, type LogLine, type Validator } from '@nuci/ui';
import type { ScanResult } from './api';

type Model = Pick<HostUci, 'get' | 'getSection' | 'sections' | 'set' | 'add' | 'remove'>;

/** The one section with the general settings. */
export const GLOBAL = 'global';
export const ENCRYPTIONS = ['none', 'owe', 'psk2', 'psk-mixed', 'sae', 'sae-mixed'];

export interface Uplink {
	device: string;
	ssid: string;
	bssid: string;
	encryption: string;
	key: string;
	enabled: boolean;
	macaddr: string;
	script: string;
	script_args: string;
	revive: string;
}

export const newUplink = (device: string): Uplink => ({
	device,
	ssid: '',
	bssid: '',
	encryption: 'psk2',
	key: '',
	enabled: true,
	macaddr: '',
	script: '',
	script_args: '',
	revive: '',
});

export const needsKey = (encryption: string) => /^(psk|sae)/.test(encryption);

type Network = Pick<Uplink, 'device' | 'ssid' | 'bssid'>;
const sameNetwork = (a: Network, b: Network) =>
	a.device === b.device && a.ssid === b.ssid && a.bssid.toUpperCase() === b.bssid.toUpperCase();

const networkOf = (s: Record<string, unknown>): Network => ({
	device: asString(s.device as string),
	ssid: asString(s.ssid as string),
	bssid: asString(s.bssid as string),
});

/** The wireless entry that belongs to an uplink. */
export const stationOf = (uci: Model, uplink: Network): string | undefined =>
	uci
		.sections('wireless', 'wifi-iface')
		.find((s) => s.mode === 'sta' && sameNetwork(networkOf(s), uplink))?.['.name'];

export function readUplink(uci: Model, id: string): Uplink {
	const get = (option: string) => asString(uci.get('travelmate', id, option));
	const network = { device: get('device'), ssid: get('ssid'), bssid: get('bssid') };
	const station = stationOf(uci, network);
	const wifi = (option: string) =>
		station ? asString(uci.get('wireless', station, option)) : '';
	return {
		...network,
		// Without its wireless entry an uplink must not silently become an open one.
		encryption: station ? wifi('encryption') || 'none' : 'psk2',
		key: wifi('key'),
		enabled: get('enabled') === '1',
		macaddr: get('macaddr'),
		script: get('script'),
		script_args: get('script_args'),
		revive: get('revive'),
	};
}

/** Another uplink for the same network; travelmate would only ever find the first. */
export const isDuplicate = (uci: Model, id: string | null, uplink: Uplink): boolean =>
	uci
		.sections('travelmate', 'uplink')
		.some((s) => s['.name'] !== id && sameNetwork(networkOf(s), uplink));

/** Stage an uplink and its wireless entry; `id` is null for a new one. */
export function saveUplink(uci: Model, id: string | null, uplink: Uplink): void {
	const { device, ssid, encryption } = uplink;
	const bssid = uplink.bssid.toUpperCase();
	const station =
		(id && stationOf(uci, readUplink(uci, id))) || stationOf(uci, uplink) || freeStation(uci);
	// Travelmate itself switches the entries on, one at a time.
	if (!uci.getSection('wireless', station))
		uci.add('wireless', 'wifi-iface', station, { mode: 'sta', disabled: '1' });
	const wireless: Record<string, string> = {
		device,
		ssid,
		bssid,
		encryption,
		key: needsKey(encryption) ? uplink.key : '',
		network: asString(uci.get('travelmate', GLOBAL, 'trm_iface')),
	};
	for (const [option, value] of Object.entries(wireless))
		if (asString(uci.get('wireless', station, option)) !== value)
			uci.set('wireless', station, option, value || null);

	const section = id ?? uci.add('travelmate', 'uplink');
	const own: Record<string, string> = {
		device,
		ssid,
		bssid,
		enabled: uplink.enabled ? '1' : '0',
		macaddr: uplink.macaddr.toUpperCase(),
		script: uplink.script,
		script_args: uplink.script ? uplink.script_args : '',
		revive: uplink.revive,
	};
	for (const [option, value] of Object.entries(own))
		if (asString(uci.get('travelmate', section, option)) !== value)
			uci.set('travelmate', section, option, value || null);
}

export function removeUplink(uci: Model, id: string): void {
	const station = stationOf(uci, readUplink(uci, id));
	if (station) uci.remove('wireless', station);
	uci.remove('travelmate', id);
}

/** `trm_uplink1`, … as travelmate names the open networks it adds. */
function freeStation(uci: Model): string {
	let n = 1;
	while (uci.getSection('wireless', `trm_uplink${n}`)) n++;
	return `trm_uplink${n}`;
}

/**
 * Stage what `/etc/init.d/travelmate setup` would commit at once: a DHCP
 * client (IPv4 and IPv6) for the uplinks, in a firewall zone. This way the
 * change is reviewed and rolled back if it cuts off the browser.
 */
export function stageInterface(uci: Model, name: string, zone: string, metric: string): void {
	if (!uci.getSection('network', name)) {
		uci.add('network', 'interface', name, { proto: 'dhcp', ...(metric ? { metric } : {}) });
		if (!uci.getSection('network', `${name}6`))
			uci.add('network', 'interface', `${name}6`, { device: `@${name}`, proto: 'dhcpv6' });
	}
	const target = uci.sections('firewall', 'zone').find((s) => s.name === zone)?.['.name'];
	if (target) {
		const networks = asList(uci.get('firewall', target, 'network'));
		const missing = [name, `${name}6`].filter(
			(n) => uci.getSection('network', n) && !networks.includes(n),
		);
		if (missing.length) uci.set('firewall', target, 'network', [...networks, ...missing]);
	}
	if (!uci.getSection('travelmate', GLOBAL)) uci.add('travelmate', 'travelmate', GLOBAL);
	uci.set('travelmate', GLOBAL, 'trm_iface', name);
	uci.set('travelmate', GLOBAL, 'trm_enabled', '1');
	for (const s of uci.sections('wireless', 'wifi-iface'))
		if (s.mode === 'sta' && /^trm_uplink\d+$/.test(s['.name']) && s.network !== name)
			uci.set('wireless', s['.name'], 'network', name);
}

/** Encryption of a scanned network; `unsupported` for the ones that need a user name. */
export function scannedEncryption(r: Pick<ScanResult, 'encryption'>): string {
	const e = r.encryption;
	if (!e?.enabled) return 'none';
	const auth = e.authentication ?? [];
	if (auth.includes('sae')) return auth.includes('psk') ? 'sae-mixed' : 'sae';
	if (auth.includes('owe')) return 'owe';
	if (auth.includes('psk')) return (e.wpa ?? []).includes(1) ? 'psk-mixed' : 'psk2';
	return 'unsupported';
}

export interface Runtime {
	travelmate_status?: string;
	backend_ver?: string;
	/** `radio/SSID/BSSID`, with `-` for what is not known. */
	station_id?: string;
	station_mac?: string;
	station_subnet?: string;
}

export type ConnectionState = 'connected' | 'portal' | 'offline' | 'searching' | 'error' | 'idle';

/** "connected, net ok/68": is there a link, is there internet, how strong is it. */
export function parseRuntime(r: Runtime) {
	const m = /^connected(?:, (.*?)(?:\/(\d+))?)?$/.exec(r.travelmate_status ?? '');
	const id = r.station_id ?? '';
	const known = (v: string | undefined) => (v && v !== '-' ? v : '');
	let state: ConnectionState = 'idle';
	if (m)
		state = /^net cp/.test(m[1] ?? '')
			? 'portal'
			: m[1] === 'net nok'
				? 'offline'
				: 'connected';
	else if (r.travelmate_status === 'processing') state = 'searching';
	else if (r.travelmate_status === 'program error') state = 'error';
	return {
		state,
		quality: m?.[2] ? Number(m[2]) : null,
		device: known(id.slice(0, id.indexOf('/'))),
		ssid: known(id.slice(id.indexOf('/') + 1, id.lastIndexOf('/'))),
		mac: known(r.station_mac),
		// "10.77.0.0 (lan: 192.168.1.0)"
		subnet: known(r.station_subnet?.split(' ')[0]),
		version: known(r.backend_ver),
	};
}

const LEVELS = ['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'];

/** "Fri Dec 25 04:11:30 2026 user.err trm-2.4.9-r8[6317]: travelmate is disabled" */
export function parseLog(lines: string[]): LogLine[] {
	return lines.map((raw, key) => {
		const m =
			/^\w{3} (\w{3} +\d+ [\d:]{8}) \d{4} \w+\.(\w+) (trm-[^[:]*)(?:\[\d+\])?\S*: (.*)$/.exec(
				raw,
			);
		return m
			? {
					key,
					time: m[1]!,
					level: Math.max(LEVELS.indexOf(m[2]!), 0),
					source: m[3],
					msg: m[4]!,
				}
			: { key, time: '', level: 6, msg: raw };
	});
}

/** Logical interface names; the second one gets a 6 appended. */
export const interfaceName: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_]{1,14}$/.test(v) ? null : 'app.travelmate.err_interface';

export const ssid: Validator = (v) =>
	new TextEncoder().encode(v).length > 32 ? 'wireless.ssid_invalid' : null;

export const wifiKey: Validator = (v) => {
	const bytes = new TextEncoder().encode(v).length;
	return v === '' || (bytes >= 8 && bytes <= 63) || /^[0-9A-Fa-f]{64}$/.test(v)
		? null
		: 'wireless.key_invalid';
};

export const macaddr: Validator = (v) =>
	v === '' || /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(v) ? null : 'app.travelmate.err_mac';

export const httpUrl: Validator = (v) =>
	v === '' || /^http:\/\/[^\s'"]+$/.test(v) ? null : 'app.travelmate.err_url';

/** Travelmate splits the list at spaces. */
export const ssidPattern: Validator = (v) => (/\s/.test(v) ? 'app.travelmate.err_pattern' : null);
