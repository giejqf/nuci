// SPDX-License-Identifier: Apache-2.0
//
// Rules used by more than one page (the general ones are in @nuci/ui).

import { validators, type Validator } from '@nuci/ui';

/** A host name, or an IPv4 or IPv6 address. */
export const hostOrAddress: Validator = (v) =>
	validators.hostname(v) && validators.ipaddr(v) ? 'diag.host_invalid' : null;

export const mac: Validator = (v) =>
	v === '' || /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(v) ? null : 'network.mac_invalid';

/** dnsmasq lease times: seconds, or a number with a unit. */
export const leasetime: Validator = (v) =>
	v === '' || /^([0-9]+[smhdw]?|infinite)$/.test(v) ? null : 'network.leasetime_invalid';

/** dnsmasq `server`: an address (#port, @interface), for one or more domains if /domain/ precedes it. */
export const dnsServer: Validator = (v) => {
	const m = /^(\/(?:[^/\s]*\/)+)?([^/\s]*)$/.exec(v);
	const target = m?.[2] ?? '';
	if (!m || (!m[1] && !target)) return 'dhcp.server_invalid';
	if (m[1] && (target === '' || target === '#')) return null;
	const address = /^([0-9A-Fa-f:.]+)(#[0-9]+)?(@[^@\s]+)*$/.exec(target)?.[1];
	return address && !validators.ipaddr(address) ? null : 'dhcp.server_invalid';
};
