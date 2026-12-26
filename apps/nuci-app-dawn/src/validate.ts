// SPDX-License-Identifier: Apache-2.0
//
// The settings DAWN reads (fields.json, the same list as dawn-fields.uc on the
// router) with the defaults compiled into the daemon.
import { validators } from '@nuci/ui';
import schema from './fields.json';

export interface Field {
	group: string;
	key: string;
	kind: string;
	min?: number;
	max?: number;
}
export const fields: Field[] = schema;

export interface Group {
	/** Name of a metric section, else the section type. */
	id: string;
	type: string;
	title: string;
	tab: string;
	hint: string;
}
export const groups: Group[] = [
	{ id: 'network', type: 'network', title: 'peer', tab: 'connection', hint: 'restart_hint' },
	{ id: 'hostapd', type: 'hostapd', title: 'hostapd', tab: 'connection', hint: 'restart_hint' },
	{ id: 'local', type: 'local', title: 'local', tab: 'connection', hint: 'restart_hint' },
	{ id: 'global', type: 'metric', title: 'global', tab: 'steering', hint: 'shared_hint' },
	{ id: '802_11g', type: 'metric', title: '802_11g', tab: 'scores', hint: 'band_hint' },
	{ id: '802_11a', type: 'metric', title: '802_11a', tab: 'scores', hint: 'band_hint' },
	// The 6 GHz band, not every 802.11ax radio.
	{ id: '802_11ax', type: 'metric', title: '802_11ax', tab: 'scores', hint: 'band_hint' },
	{ id: 'times', type: 'times', title: 'times', tab: 'times', hint: 'shared_hint' },
];

export const choices: Record<string, string[]> = {
	log: ['choice_error', 'choice_info', 'choice_trace', 'choice_debug'],
	transport: ['choice_udp', 'choice_multicast', 'choice_tcp', 'choice_static'],
	kicking: ['choice_off', 'choice_relative', 'choice_absolute', 'choice_both'],
	neighbor: ['choice_off', 'choice_static_nr', 'choice_dynamic_nr'],
};

export const hints: Record<string, string> = {
	server_ip: 'server_ip_hint',
	broadcast_ip: 'udp_hint',
	broadcast_port: 'udp_hint',
	shared_key: 'key_hint',
	iv: 'key_hint',
	steering_ssid: 'steering_ssid_hint',
	update_beacon_reports: 'beacon_reports_hint',
	remove_kick_request: 'remove_kick_hint',
	max_kick_requests: 'max_kick_hint',
	bandwidth_threshold: 'bandwidth_hint',
	neighbors: 'neighbors_hint',
	duration: 'duration_hint',
	rrm_mode: 'rrm_hint',
};

/** Compiled-in defaults, shown while an option is unset (CONFIGURE.md of b8eea638). */
const defaults: Record<string, string> = {
	broadcast_port: '1025',
	tcp_ip: '0.0.0.0',
	tcp_port: '1026',
	hostapd_dir: '/var/run/hostapd',
	con_timeout: '60',
	update_client: '10',
	remove_client: '15',
	remove_probe: '30',
	remove_ap: '460',
	update_hostapd: '10',
	update_tcp_con: '10',
	update_chan_util: '5',
	update_beacon_reports: '20',
	remove_kick_request: '3600',
	rrm_mode: 'PAT',
	min_probe_count: '3',
	bandwidth_threshold: '6',
	max_station_diff: '1',
	kicking_threshold: '20',
	deny_auth_reason: '1',
	deny_assoc_reason: '17',
	min_number_to_kick: '3',
	max_kick_requests: '3',
	chan_util_avg_period: '3',
	duration: '150',
	disassoc_nr_length: '6',
	ap_weight: '0',
	ht_support: '5',
	vht_support: '5',
	no_ht_support: '0',
	no_vht_support: '0',
	rssi: '15',
	rssi_val: '-60',
	low_rssi: '-15',
	low_rssi_val: '-80',
	chan_util: '0',
	chan_util_val: '140',
	max_chan_util: '-15',
	max_chan_util_val: '170',
	rssi_weight: '0',
	rssi_center: '-70',
};
const START: Record<string, string> = { '802_11g': '80', '802_11a': '100', '802_11ax': '110' };

export const defaultOf = (group: string, key: string): string | undefined =>
	key === 'initial_score' ? START[group] : defaults[key];

const bytes = (v: string) => new TextEncoder().encode(v).length;

export function validate(f: Field, value: string): string | null {
	if (!value) return null;
	const plain = value.length <= 256 && !/[\r\n\0]/.test(value);
	const check = (ok: boolean, why: string) => (plain && ok ? null : `dawn.invalid.${why}`);
	switch (f.kind) {
		case 'port':
			return check(validators.port(value) === null, 'port');
		case 'int':
			return check(validators.integer(f.min, f.max)(value) === null, 'number');
		case 'ip':
			return check(validators.ipv4(value) === null, 'ip');
		case 'secret':
			return check(bytes(value) === 16, 'secret');
		case 'path':
			return check(
				/^\/(?:var|tmp)\/run\/[A-Za-z0-9_./-]+$/.test(value) &&
					!value.split('/').includes('..'),
				'path',
			);
		case 'rrm':
			return check(
				/^[pPaAtT]{1,3}$/.test(value) && new Set(value.toUpperCase()).size === value.length,
				'rrm',
			);
		case 'mac':
			return check(
				value
					.trim()
					.split(/\s+/)
					.every((v) => /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(v)),
				'mac',
			);
		case 'ssid':
			return check(bytes(value) <= 32, 'ssid');
		default:
			return null;
	}
}
