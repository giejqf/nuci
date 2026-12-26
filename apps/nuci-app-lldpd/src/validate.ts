// SPDX-License-Identifier: Apache-2.0
import raw from '../root/usr/share/nuci/lldpd/schema.json';
export interface Field {
	group: string;
	key: string;
	kind: string;
	default: string;
	options?: string[];
	min?: number;
	max?: number;
}
export const fields: Field[] = raw;
export const groups = ['general', 'protocols', 'med', 'inventory', 'advanced'];
export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/) : []);
export const flag = (s: string) =>
	['yes', 'true', 'on', 'enabled'].includes(s)
		? '1'
		: ['no', 'false', 'off', 'disabled'].includes(s)
			? '0'
			: s;
const safe = (s: string, max = 4096) =>
	new TextEncoder().encode(s).length <= max &&
	Array.from(s).every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127) &&
	!s.includes('\\');
const number = (s: string, min: number, max: number) =>
	/^\d{1,10}$/.test(s) && Number(s) >= min && Number(s) <= max;
export function pattern(s: string): boolean {
	return (
		!!s &&
		s.length <= 128 &&
		Array.from(s).every((c) =>
			'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!_.*?:[]-@'.includes(c),
		)
	);
}
export function tokens(s: string): string[] | null {
	if (!safe(s) || s.includes(';') || s.includes('#')) return null;
	const out: string[] = [];
	let word = '',
		quote = '';
	for (const c of s) {
		if (quote) {
			if (c === quote) quote = '';
			else word += c;
		} else if (c === '"' || c === "'") quote = c;
		else if (c === ' ') {
			if (word) {
				out.push(word);
				word = '';
			}
		} else word += c;
	}
	if (quote) return null;
	if (word) out.push(word);
	return out;
}
export function grammar(key: string, s: string): boolean {
	const a = tokens(s);
	if (!a) return false;
	if (!a.length) return true;
	if (key === 'lldp_location') {
		if (a[0] === 'elin') return a.length === 2 && /^\d{1,25}$/.test(a[1]!);
		if (a[0] === 'coordinate')
			return (
				a.length === 10 &&
				a[1] === 'latitude' &&
				/^\d+(\.\d+)?[NS]$/.test(a[2]!) &&
				Number.parseFloat(a[2]!) <= 90 &&
				a[3] === 'longitude' &&
				/^\d+(\.\d+)?[EW]$/.test(a[4]!) &&
				Number.parseFloat(a[4]!) <= 180 &&
				a[5] === 'altitude' &&
				/^-?\d+(\.\d+)?$/.test(a[6]!) &&
				Math.abs(Number(a[6])) <= 2097151 &&
				['m', 'f'].includes(a[7]!) &&
				a[8] === 'datum' &&
				['WGS84', 'NAD83', 'NAD83/MLLW'].includes(a[9]!)
			);
		if (
			a[0] !== 'address' ||
			a[1] !== 'country' ||
			!/^[A-Z]{2}$/.test(a[2] ?? '') ||
			a.length % 2 !== 1
		)
			return false;
		const keys = [
			'language',
			'country-subdivision',
			'county',
			'city',
			'city-division',
			'block',
			'street',
			'direction',
			'trailing-street-suffix',
			'street-suffix',
			'number',
			'number-suffix',
			'landmark',
			'additional',
			'name',
			'zip',
			'building',
			'unit',
			'floor',
			'room',
			'place-type',
			'script',
		];
		for (let i = 3; i < a.length; i += 2)
			if (!keys.includes(a[i]!) || !safe(a[i + 1]!, 256)) return false;
		return true;
	}
	if (
		a[0] !== 'application' ||
		![
			'voice',
			'voice-signaling',
			'guest-voice',
			'guest-voice-signaling',
			'softphone-voice',
			'video-conferencing',
			'streaming-video',
			'video-signaling',
		].includes(a[1] ?? '')
	)
		return false;
	const seen = new Set<string>();
	for (let i = 2; i < a.length; i++) {
		const k = a[i]!;
		if (seen.has(k)) return false;
		seen.add(k);
		if (['unknown', 'tagged'].includes(k)) continue;
		const v = a[++i] ?? '';
		if (
			k === 'vlan'
				? !number(v, 1, 4094)
				: k === 'dscp'
					? !number(v, 0, 63)
					: k === 'priority'
						? !number(v, 0, 7) &&
							![
								'background',
								'best-effort',
								'excellent-effort',
								'critical-applications',
								'video',
								'voice',
								'internetwork-control',
								'network-control',
							].includes(v)
						: true
		)
			return false;
	}
	return true;
}
export function fieldOk(f: Field, s: string): boolean {
	if (f.kind === 'patterns') return words(s).length <= 64 && words(s).every(pattern);
	if (!s) return true;
	if (!safe(s)) return false;
	if (f.kind === 'grammar') return grammar(f.key, s);
	if (s.includes('"') || s.includes("'")) return false;
	if (f.kind === 'flag') return ['0', '1'].includes(flag(s));
	if (f.kind === 'uint') return number(s, f.min!, f.max!);
	if (f.kind === 'enum') return !!f.options?.includes(s);
	if (f.kind === 'interval') {
		const ms = s.endsWith('ms');
		return number(ms ? s.slice(0, -2) : s, 1, ms ? 3600000 : 3600);
	}
	if (f.kind === 'csv') return s.split(',').length <= 64 && s.split(',').every(pattern);
	if (f.kind === 'capabilities') return s.split(',').every((v) => f.options?.includes(v));
	if (f.kind === 'socket') {
		if (s.startsWith('/'))
			return !s.split('/').includes('..') && /^\/[A-Za-z0-9_./-]{1,255}$/.test(s);
		const m = s.match(/^(tcp|udp):(.+):([0-9]{1,5})$/);
		return (
			!!m &&
			Array.from(m[2]!).every((c) => '0123456789abcdefABCDEF.:[]'.includes(c)) &&
			number(m[3]!, 1, 65535)
		);
	}
	return safe(s, f.kind === 'inventory' ? 31 : 512);
}
export function tlvOk(s: string): boolean {
	if (!safe(s, 4096)) return false;
	const m = s.match(
		/^(?:(?:add|replace) )?oui ([0-9a-fA-F]{2},){2}[0-9a-fA-F]{2} subtype ([0-9]{1,3})(?: oui-info ([0-9a-fA-F]{2}(?:,[0-9a-fA-F]{2})*))?$/,
	);
	return !!m && Number(m[2]) <= 255 && (!m[3] || m[3].split(',').length <= 507);
}
/** Fields with a hint (lldp.help_<key>) in the catalog. */
export const helped = [
	'interface',
	'cid_interface',
	'lldp_mgmt_ip',
	'lldp_tx_interval',
	'lldp_tx_hold',
	'lldp_syscapabilities',
	'agentxsocket',
	'filter',
	'lldp_location',
	'lldp_policy',
];
/** Validator of a text field. An endpoint class needs a network policy. */
export const rule = (f: Field, deviceClass: () => string) => (s: string) =>
	!fieldOk(f, s)
		? `lldp.invalid_${f.kind}`
		: f.key === 'lldp_policy' && !s && ['2', '3'].includes(deviceClass())
			? 'lldp.policy_required'
			: null;
export const tlvRule = (s: string) =>
	!s ? 'validate.required' : tlvOk(s) ? null : 'lldp.invalid_tlv';
