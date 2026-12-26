// SPDX-License-Identifier: Apache-2.0
// Zones are referred to by name: forwardings, rules, port forwards, NAT rules.

import type { UciStore } from '@nuci/uci';

const REFERENCES: Record<string, string[]> = {
	forwarding: ['src', 'dest'],
	rule: ['src', 'dest'],
	redirect: ['src', 'dest'],
	nat: ['src'],
};

/** Tells the zone editor how its dialog was closed. */
export interface ZoneDialog {
	cancelled: boolean;
}

export interface ZoneReference {
	type: string;
	section: string;
	option: string;
}

export function zoneReferences(uci: UciStore, zone: string): ZoneReference[] {
	if (!zone) return [];
	return Object.entries(REFERENCES).flatMap(([type, options]) =>
		uci
			.sections('firewall', type)
			.flatMap((s) =>
				options
					.filter((o) => s[o] === zone)
					.map((option) => ({ type, section: s['.name'], option })),
			),
	);
}

export const forwardsFrom = (uci: UciStore, zone: string): string[] =>
	uci
		.sections('firewall', 'forwarding')
		.filter((f) => f.src === zone)
		.map((f) => String(f.dest));

/** Make the zone's outgoing forwardings exactly `dests`. */
export function setForwards(uci: UciStore, zone: string, dests: string[]): void {
	for (const f of uci.sections('firewall', 'forwarding'))
		if (f.src === zone && !dests.includes(String(f.dest))) uci.remove('firewall', f['.name']);
	const have = forwardsFrom(uci, zone);
	for (const dest of dests)
		if (!have.includes(dest)) uci.add('firewall', 'forwarding', undefined, { src: zone, dest });
}

/** Remove forwardings from or to zones that do not exist (any more). */
export function dropDanglingForwards(uci: UciStore): void {
	const names = uci.sections('firewall', 'zone').map((z) => String(z.name));
	for (const f of uci.sections('firewall', 'forwarding'))
		if (!names.includes(String(f.src)) || !names.includes(String(f.dest)))
			uci.remove('firewall', f['.name']);
}
