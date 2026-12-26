// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';
import type { UsteerApInfo, UsteerClientNode } from './api';

export const EVENT_LOG_TYPES = [
	'probe_req_accept',
	'probe_req_deny',
	'auth_req_accept',
	'auth_req_deny',
	'assoc_req_accept',
	'assoc_req_deny',
	'load_kick_trigger',
	'load_kick_reset',
	'load_kick_min_clients',
	'load_kick_no_client',
	'load_kick_client',
	'signal_kick',
] as const;

export interface NumberOption {
	key: string;
	/** What usteerd uses while the option is unset. */
	default: string;
	min?: number;
	max?: number;
	/** Has a `<key>_help` text. */
	help?: boolean;
}

const MAX = 2147483647;
// Positive: signal-to-noise ratio in dB; negative: signal level in dBm; 0: off.
const level = (key: string, dflt = '0'): NumberOption => ({
	key,
	default: dflt,
	min: -100,
	max: 100,
});

/** Number options of /etc/config/usteer (usteer 2026.12.16) by settings card. */
export const NUMBERS = {
	peers: [
		{ key: 'remote_update_interval', default: '1000', min: 1 },
		{ key: 'remote_node_timeout', default: '10', min: 1, help: true },
	],
	records: [
		{ key: 'local_sta_update', default: '1000', min: 1 },
		{ key: 'local_sta_timeout', default: '120000' },
		{ key: 'measurement_report_timeout', default: '120000' },
	],
	access: [
		level('min_connect_snr'),
		level('min_snr'),
		{ key: 'min_snr_kick_delay', default: '5000' },
		{ key: 'initial_connect_delay', default: '0', help: true },
		{ key: 'sta_block_timeout', default: '30000' },
		{ key: 'max_retry_band', default: '5' },
		{ key: 'seen_policy_timeout', default: '30000' },
	],
	roaming: [
		{ key: 'signal_diff_threshold', default: '0', max: 100 },
		level('roam_scan_snr'),
		{ key: 'roam_scan_tries', default: '3' },
		{ key: 'roam_scan_interval', default: '10000' },
		{ key: 'roam_scan_timeout', default: '0', help: true },
		level('roam_trigger_snr'),
		{ key: 'roam_trigger_interval', default: '60000' },
		{ key: 'roam_kick_delay', default: '10000' },
		{ key: 'roam_process_timeout', default: '5000' },
	],
	requests: [
		{ key: 'steer_reject_timeout', default: '60000' },
		{ key: 'max_neighbor_reports', default: '8', max: 255 },
	],
	bands: [
		{ key: 'band_steering_interval', default: '30000', help: true },
		level('band_steering_min_snr', '-60'),
		{ key: 'band_steering_threshold', default: '5', max: 65535, help: true },
		{ key: 'load_balancing_threshold', default: '0', max: 65535, help: true },
		{ key: 'link_measurement_interval', default: '30000', help: true },
	],
	load: [
		{ key: 'load_kick_threshold', default: '75', max: 100 },
		{ key: 'load_kick_delay', default: '10000' },
		{ key: 'load_kick_min_clients', default: '10', max: 65535 },
		{ key: 'load_kick_reason_code', default: '5', min: 1, max: 65535 },
	],
} satisfies Record<string, NumberOption[]>;

export const inRange = (o: NumberOption): Validator => validators.integer(o.min ?? 0, o.max ?? MAX);

/** The init script looks every word up as a logical interface. */
export const networkName: Validator = (v) =>
	/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$/.test(v) ? null : 'app.usteer.invalid_network';

export const scriptPath: Validator = (v) =>
	v === '' || /^\/[^\s"'`$\\]{1,254}$/.test(v) ? null : 'app.usteer.invalid_path';

/** "aa:bb:cc:dd:ee:ff,2": lower case as usteerd compares it, then a level 0-4. */
export const macLevel: Validator = (v) =>
	/^([0-9a-f]{2}:){5}[0-9a-f]{2},[0-4]$/.test(v) ? null : 'app.usteer.invalid_mac_level';

export const ssid: Validator = (v) =>
	new TextEncoder().encode(v).length <= 32 ? null : 'app.usteer.invalid_ssid';

/** Channel number and band of a centre frequency in MHz. */
export function channelOf(freq: number | null): { channel: number; band: string } | null {
	if (freq === null) return null;
	if (freq === 2484) return { channel: 14, band: '2.4' };
	if (freq >= 2412 && freq <= 2472) return { channel: (freq - 2407) / 5, band: '2.4' };
	if (freq >= 5955 && freq <= 7115) return { channel: (freq - 5950) / 5, band: '6' };
	if (freq >= 5000 && freq < 5955) return { channel: (freq - 5000) / 5, band: '5' };
	return null;
}

export interface ApRow {
	key: string;
	/** Address of the other access point; null on this router. */
	host: string | null;
	iface: string;
	bssid: string;
	ssid: string;
	freq: number | null;
	clients: number | null;
	noise: number | null;
	load: number | null;
	roamedOut: number;
	roamedIn: number;
}

export interface ClientRow {
	key: string;
	mac: string;
	host: string | null;
	iface: string;
	ssid: string;
	freq: number | null;
	connected: boolean;
	signal: number | null;
}

/** usteer names a node "hostapd.<iface>", one of another host "<address>#hostapd.<iface>". */
export function splitNode(node: string): { host: string | null; iface: string } {
	const at = node.indexOf('#');
	return {
		host: at < 0 ? null : node.slice(0, at),
		iface: node.slice(at + 1).replace(/^hostapd\./, ''),
	};
}

const num = (v: unknown) => (typeof v === 'number' ? v : null);

export function apRows(
	local: Record<string, UsteerApInfo>,
	remote: Record<string, UsteerApInfo>,
): ApRow[] {
	return Object.entries({ ...local, ...remote }).map(([key, info]) => ({
		key,
		...splitNode(key),
		bssid: info.bssid ?? '',
		ssid: info.ssid ?? '',
		freq: num(info.freq),
		clients: num(info.n_assoc),
		// A driver without survey data reports 0.
		noise: num(info.noise) || null,
		load: num(info.load),
		roamedOut: num(info.roam_events?.source) ?? 0,
		roamedIn: num(info.roam_events?.target) ?? 0,
	}));
}

export function clientRows(
	clients: Record<string, Record<string, UsteerClientNode>>,
	aps: ApRow[],
): ClientRow[] {
	const byKey = new Map(aps.map((ap) => [ap.key, ap]));
	return Object.entries(clients).flatMap(([mac, nodes]) =>
		Object.entries(nodes).map(([node, seen]) => ({
			key: `${mac} ${node}`,
			mac,
			...splitNode(node),
			ssid: byKey.get(node)?.ssid ?? '',
			freq: byKey.get(node)?.freq ?? null,
			connected: seen.connected === true,
			signal: num(seen.signal),
		})),
	);
}
