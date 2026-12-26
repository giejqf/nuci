// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';

/** The network device is vpn_NAME, and Linux allows 15 characters for that. */
export const adapterName =
	(existing: string[]): Validator =>
	(v) =>
		v && !/^[A-Za-z0-9_-]{1,11}$/.test(v)
			? 'app.softether.nicInvalidError'
			: existing.some((name) => name.toLowerCase() === v.toLowerCase())
				? 'app.softether.nicTaken'
				: null;

export const deviceName = (adapter: string) => `vpn_${adapter.toLowerCase()}`.slice(0, 15);

export function formatMac(raw: string): string {
	const hex = raw.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
	return hex.length === 12 ? hex.match(/.{2}/g)!.join(':') : raw;
}

export function accountBadge(status: string): 'success' | 'warning' | 'neutral' {
	const s = status.trim().toLowerCase();
	return s === 'connected' ? 'success' : s === 'connecting' ? 'warning' : 'neutral';
}
