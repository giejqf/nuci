// SPDX-License-Identifier: Apache-2.0
//
// Values the init script copies into snmpd.conf. The daemon splits lines at
// spaces and knows no escapes outside quotes, so words must stay words.

import { validators, type SelectOption, type Validator } from '@nuci/ui';

export type Listen = 'ipv4' | 'ipv6' | 'both' | 'custom';

/** "UDP:161,UDP6:161" as families and a port; anything else is `custom`. */
export function parseAgentAddress(raw: string): { listen: Listen; port: string } {
	const parts = raw.split(',').map((p) => /^(udp6?):(\d+)$/i.exec(p.trim()));
	const port = parts[0]?.[2] ?? '161';
	if (raw.trim() === '') return { listen: 'ipv4', port };
	const kinds = parts.map((m) => (m?.[2] === port ? m[1]!.toLowerCase() : ''));
	if (kinds.length === 1 && kinds[0] === 'udp') return { listen: 'ipv4', port };
	if (kinds.length === 1 && kinds[0] === 'udp6') return { listen: 'ipv6', port };
	if (kinds.length === 2 && kinds.includes('udp') && kinds.includes('udp6'))
		return { listen: 'both', port };
	return { listen: 'custom', port };
}

export function buildAgentAddress(listen: Listen, port: string): string {
	if (listen === 'ipv4') return `UDP:${port}`;
	if (listen === 'ipv6') return `UDP6:${port}`;
	return `UDP:${port},UDP6:${port}`;
}

/** Listening addresses net-snmp takes: [udp:|udp6:][address:]port, comma separated. */
export const agentAddress: Validator = (v) => {
	const ok = v.split(',').every((part) => {
		const m = /^(?:(udp6?):)?(?:(\[[0-9a-f:.]+\]|[0-9.]+):)?(\d+)$/i.exec(part.trim());
		if (!m || validators.port(m[3]!)) return false;
		if (!m[2]) return true;
		return m[2].startsWith('[')
			? validators.ipv6(m[2].slice(1, -1)) === null
			: validators.ipv4(m[2]) === null;
	});
	return ok ? null : 'app.snmpd.err.agent';
};

export const word: Validator = (v) =>
	v === '' || /^[^\s"'\\#]+$/.test(v) ? null : 'app.snmpd.err.word';

export const oid: Validator = (v) =>
	v === '' || /^\.?[A-Za-z0-9][A-Za-z0-9_-]*([.:]+[A-Za-z0-9_-]+)*$/.test(v)
		? null
		: 'app.snmpd.err.oid';

/** Host name, address or network: what net-snmp takes as the source of a request. */
export const source: Validator = (v) =>
	validators.hostname(v) === null || validators.ipOrCidr(v) === null
		? null
		: 'app.snmpd.err.source';

/** At least 8 characters; quotes and backslashes break the line in snmpd.conf. */
export const passphrase: Validator = (v) =>
	v.length < 8
		? 'app.snmpd.err.pass_length'
		: /["\\]/.test(v)
			? 'app.snmpd.err.pass_chars'
			: null;

export const logFile: Validator = (v) =>
	v === '' || /^\/[^\s"'\\]*[^\s"'\\/]$/.test(v) ? null : 'app.snmpd.err.path';

/** Well-known defaults are shown (they are a warning), real communities are not. */
export function maskCommunity(v: string): string {
	return v === '' || v === 'public' || v === 'private' ? v || '—' : '••••••••';
}

/** Options plus the stored value when it is not among them, so it is never lost. */
export function withStored(options: string[], stored: string): SelectOption[] {
	const all = stored && !options.includes(stored) ? [...options, stored] : options;
	return all.map((value) => ({ value, label: value }));
}

// snmpd built without OpenSSL knows MD5 only and cannot encrypt (tried on 25.12.7).
export const authTypes = (ssl: boolean): string[] =>
	ssl ? ['SHA', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512', 'MD5'] : ['MD5'];
export const PRIVACY_TYPES = ['AES', 'DES'];
