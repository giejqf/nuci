// SPDX-License-Identifier: Apache-2.0

import type { InterfaceStatus } from '@nuci/rpc';

/** All addresses of an interface, with those from a delegated IPv6 prefix. */
export function addresses(status?: InterfaceStatus): string[] {
	const list = [
		...(status?.['ipv4-address'] ?? []),
		...(status?.['ipv6-address'] ?? []),
		...(status?.['ipv6-prefix-assignment'] ?? []).flatMap((p) => p['local-address'] ?? []),
	];
	return [...new Set(list.map((a) => `${a.address}/${a.mask}`))];
}
