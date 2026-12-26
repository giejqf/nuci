// SPDX-License-Identifier: Apache-2.0
//
// Rules of the bcp38 lists. nftables refuses an entry that overlaps one it
// already has, and bcp38 carries on without it: a wide network listed after a
// narrow one inside it would not be filtered at all.

import type { Validator } from '@nuci/ui';

const MAX_ENTRIES = 256;

export interface Range {
	start: number;
	end: number;
	/** The address has bits set outside the prefix. */
	hostBits: boolean;
}

/** An IPv4 address or network as a range of addresses. */
export function network(v: string): Range | null {
	const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(v);
	if (!m) return null;
	const octets = m.slice(1, 5);
	const prefix = Number(m[5] ?? 32);
	if (octets.some((o) => Number(o) > 255 || String(Number(o)) !== o) || prefix > 32) return null;
	const address = octets.reduce((sum, o) => sum * 256 + Number(o), 0);
	const size = 2 ** (32 - prefix);
	const start = address - (address % size);
	return { start, end: start + size - 1, hostBits: start !== address };
}

export const entry: Validator = (v) => {
	const range = network(v);
	return !range ? 'bcp38.bad_network' : range.hostBits ? 'bcp38.host_bits' : null;
};

/** The list without entries that lie inside another one. */
export function withoutCovered(values: string[]): string[] {
	const ranges = values.map(network);
	return values.filter((_, i) => {
		const own = ranges[i];
		return !ranges.some(
			(r, j) =>
				r &&
				own &&
				i !== j &&
				r.start <= own.start &&
				r.end >= own.end &&
				// Of two equal entries the first one stays.
				(r.end - r.start > own.end - own.start || j < i),
		);
	});
}

export const tooMany = (values: string[]) => values.length > MAX_ENTRIES;
