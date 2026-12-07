// SPDX-License-Identifier: Apache-2.0
import type { UciSection } from '@nuci/app-sdk';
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

export interface ApRow {
	key: string;
	ap: string;
	iface: string;
	bssid: string;
	ssid: string;
	freq: number | null;
	n_assoc: number | null;
	noise: number | null;
	load: number | null;
	max_assoc: number | null;
	roam_src: number | null;
	roam_tgt: number | null;
}

export interface HearingRow {
	mac: string;
	ap: string;
	iface: string;
	ssid: string;
	freq: number | null;
	connected: boolean;
	signal: number | null;
}

export function strOpt(sec: UciSection | undefined, key: string, fallback = ''): string {
	const v = sec?.[key];
	return typeof v === 'string' ? v : fallback;
}

export function flagOpt(sec: UciSection | undefined, key: string, fallback = false): boolean {
	const v = sec?.[key];
	if (typeof v !== 'string') return fallback;
	return v === '1' || v === 'true' || v === 'yes';
}

export function listArr(sec: UciSection | undefined, key: string): string[] {
	const v = sec?.[key];
	if (Array.isArray(v)) return v.map((x) => String(x));
	return typeof v === 'string' && v.trim() ? v.trim().split(/\s+/) : [];
}

export function splitTokens(text: string): string[] {
	return text
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function splitWlanKey(wlan: string, localLabel: string): [string, string] {
	const hashIdx = wlan.indexOf('#');
	if (hashIdx >= 0) return [wlan.slice(0, hashIdx), wlan.slice(hashIdx + 1)];
	return [localLabel, wlan];
}

export function buildApRows(
	localInfo: Record<string, UsteerApInfo>,
	remoteInfo: Record<string, UsteerApInfo>,
	localLabel: string,
): ApRow[] {
	const rows: ApRow[] = [];
	const pushMap = (map: Record<string, UsteerApInfo>) => {
		for (const [key, info] of Object.entries(map)) {
			const [ap, iface] = splitWlanKey(key, localLabel);
			rows.push({
				key,
				ap,
				iface,
				bssid: info.bssid ?? '',
				ssid: info.ssid ?? '',
				freq: typeof info.freq === 'number' ? info.freq : null,
				n_assoc: typeof info.n_assoc === 'number' ? info.n_assoc : null,
				noise: typeof info.noise === 'number' ? info.noise : null,
				load: typeof info.load === 'number' ? info.load : null,
				max_assoc: typeof info.max_assoc === 'number' ? info.max_assoc : null,
				roam_src:
					typeof info.roam_events?.source === 'number' ? info.roam_events.source : null,
				roam_tgt:
					typeof info.roam_events?.target === 'number' ? info.roam_events.target : null,
			});
		}
	};
	pushMap(localInfo);
	pushMap(remoteInfo);
	return rows;
}

export function buildHearingRows(
	clients: Record<string, Record<string, UsteerClientNode>>,
	localInfo: Record<string, UsteerApInfo>,
	remoteInfo: Record<string, UsteerApInfo>,
	localLabel: string,
): HearingRow[] {
	const rows: HearingRow[] = [];
	for (const [mac, nodes] of Object.entries(clients)) {
		for (const [wlan, entry] of Object.entries(nodes)) {
			const [ap, iface] = splitWlanKey(wlan, localLabel);
			const info = localInfo[wlan] ?? remoteInfo[wlan];
			rows.push({
				mac,
				ap,
				iface,
				ssid: info?.ssid ?? '',
				freq: typeof info?.freq === 'number' ? info.freq : null,
				connected: entry.connected === true,
				signal: typeof entry.signal === 'number' ? entry.signal : null,
			});
		}
	}
	return rows;
}
