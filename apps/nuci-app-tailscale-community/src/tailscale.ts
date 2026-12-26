// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

/** An IPv4 or IPv6 network with prefix. Tailscale refuses host bits. */
export const subnet: Validator = (v) => {
	if (v === '') return null;
	const [ip = '', prefix = ''] = v.split('/');
	if (validators.ipOrCidr(v) !== null || prefix === '' || Number(prefix) === 0)
		return 'app.tailscale.err.subnet';
	const bits = Number(prefix);
	// The router checks IPv6 host bits; they take more than this line.
	if (ip.includes(':')) return null;
	const address = ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
	return address % 2 ** (32 - bits) === 0 ? null : 'app.tailscale.err.host_bits';
};

/** tailscaled's own port; 0 lets it choose one. */
export const listenPort = validators.integer(0, 65535);

export const path: Validator = (v) =>
	v === '' || (/^(\/[A-Za-z0-9._+-]+)+$/.test(v) && !v.split('/').includes('..'))
		? null
		: 'app.tailscale.err.path';

/** Go's zero time stands for "never". */
export function lastSeen(value: string): number | null {
	const seconds = Date.parse(value) / 1000;
	return seconds > 0 ? seconds : null;
}
