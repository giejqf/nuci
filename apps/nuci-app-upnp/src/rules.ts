// SPDX-License-Identifier: Apache-2.0
// Access rules of miniupnpd (uci upnpd.perm_rule).

/**
 * A port or a range as miniupnpd's init script reads it. Port 0 is allowed:
 * the stock "deny everything else" rule covers 0-65535.
 */
export function ports(v: string): string | null {
	if (v === '') return null;
	const m = /^(\d{1,5})(?:[-:](\d{1,5}))?$/.exec(v);
	const from = Number(m?.[1]);
	const to = Number(m?.[2] ?? m?.[1]);
	return m && to <= 65535 && from <= to ? null : 'validate.port_range';
}
