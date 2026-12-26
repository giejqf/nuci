// SPDX-License-Identifier: Apache-2.0
// Shared option lists and rules for the firewall pages.

import { t } from '@nuci/i18n';
import type { UciStore, UciValue } from '@nuci/uci';
import { asList, validators, type Validator } from '@nuci/ui';

export const POLICIES = ['ACCEPT', 'REJECT', 'DROP'];
export const policyOptions = () =>
	POLICIES.map((p) => ({ value: p, label: t(`firewall.policy.${p}`) }));

export function zoneOptions(uci: UciStore, extra: { value: string; label: string }[] = []) {
	return [
		...extra,
		...uci.sections('firewall', 'zone').map((z) => ({
			value: String(z.name ?? z['.name']),
			label: String(z.name ?? z['.name']),
		})),
	];
}

export const protoOptions = (withIcmp: boolean) => [
	{ value: 'tcp', label: 'TCP' },
	{ value: 'udp', label: 'UDP' },
	...(withIcmp ? [{ value: 'icmp', label: 'ICMP' }] : []),
];

export const familyOptions = () => [
	{ value: '', label: t('firewall.family.any') },
	{ value: 'ipv4', label: 'IPv4' },
	{ value: 'ipv6', label: 'IPv6' },
];

/** Display helper for list/space-separated uci values. */
export const show = (v?: UciValue) => asList(v).join(', ') || '—';
/** Protocol names and numbers; `all` and `any` stand for every protocol. */
export const showProto = (v?: UciValue) =>
	show(
		asList(v).map((p) => (/^(all|any)$/i.test(p) ? t('firewall.proto_all') : p.toUpperCase())),
	);
export const showPolicy = (v?: UciValue) =>
	POLICIES.includes(String(v)) ? t(`firewall.policy.${String(v)}`) : show(v);
export const enabled = (v: unknown) => (v === '0' ? t('firewall.disabled') : t('firewall.enabled'));

/** Rules match lists: entries separated by spaces, each may be negated with "!". */
const listOf =
	(one: Validator): Validator =>
	(v) => {
		for (const entry of v.split(/\s+/).filter(Boolean)) {
			const problem = validators.all(validators.required, one)(entry.replace(/^!/, ''));
			if (problem) return problem;
		}
		return null;
	};

/** What fw4 takes as an address: with prefix or netmask, a range, or an interface name. */
const address: Validator = (v) => {
	if (validators.ipOrCidr(v) === null || /^[A-Za-z][A-Za-z0-9_]*$/.test(v)) return null;
	const both = /^([^/-]+)[/-]([^/-]+)$/.exec(v);
	return both && !validators.ipaddr(both[1]!) && !validators.ipaddr(both[2]!)
		? null
		: 'validate.ip_or_cidr';
};

export const portList = listOf(validators.portRange);
export const addressList = listOf(address);
/** One address or port, optionally negated (port forwards and NAT rules). */
export const negatable =
	(one: Validator): Validator =>
	(v) =>
		one(v.replace(/^!\s*/, ''));
export const oneAddress = negatable(address);
