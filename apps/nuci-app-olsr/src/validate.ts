// SPDX-License-Identifier: Apache-2.0
//
// Validators return null or an i18n key. olsrd refuses its whole
// configuration for one bad value, so the limits here are the ones the
// installed parser enforces (olsrd 2024.06.09-r4).

import { getLocale } from '@nuci/i18n';
import { validators, type Validator } from '@nuci/ui';

/** olsrd reads these as floats: `1` is a syntax error, `1.0` is not. */
export const decimal =
	(min: number, max: number): Validator =>
	(v) => {
		if (v === '') return null;
		if (!/^[0-9]+\.[0-9]+$/.test(v)) return 'olsr.err_decimal';
		const n = Number(v);
		return n < min || n > max ? 'validate.range' : null;
	};

function bits(address: string): number {
	return address.split('.').reduce((n, part) => n * 256 + Number(part), 0);
}

export const netmask: Validator = (v) => {
	if (v === '') return null;
	if (validators.ipv4(v)) return 'olsr.err_netmask';
	const hosts = 2 ** 32 - bits(v);
	return Number.isInteger(Math.log2(hosts)) ? null : 'olsr.err_netmask';
};

/** An IPv4 network address: no host bits under `mask`. */
export const networkOf =
	(mask: string): Validator =>
	(v) => {
		if (v === '') return null;
		const wrong = validators.ipv4(v);
		if (wrong) return wrong;
		if (mask === '' || netmask(mask)) return null;
		return bits(v) % (2 ** 32 - bits(mask)) === 0 ? null : 'olsr.err_host_bits';
	};

export const speedPair: Validator = (v) =>
	v === '' || /^[0-9]{1,9} [0-9]{1,9}$/.test(v) ? null : 'olsr.err_speed';

/** The init script drops values with other characters without a word. */
export const path: Validator = (v) =>
	v === '' || (/^\/[A-Za-z0-9._/-]{1,255}$/.test(v) && !v.split('/').includes('..'))
		? null
		: 'olsr.err_path';

export const meshName: Validator = (v) =>
	v === '' || /^[A-Za-z0-9]([A-Za-z0-9_.-]{0,62}[A-Za-z0-9])?$/.test(v) ? null : 'olsr.err_name';

export const suffix: Validator = (v) =>
	v === '' || /^\.[A-Za-z0-9]([A-Za-z0-9.-]{0,61}[A-Za-z0-9])?$/.test(v)
		? null
		: 'olsr.err_suffix';

/**
 * What the nameservice plugin announces: "url:port/path|protocol|description",
 * in the characters that both its own pattern and the init script accept.
 */
export const service: Validator = (v) =>
	v === '' ||
	/^[A-Za-z0-9]+:\/\/[A-Za-z0-9_.-]+:[0-9]{1,5}[A-Za-z0-9/._-]*\|(tcp|udp)\|[A-Za-z0-9 .%/:_!-]+$/.test(
		v,
	)
		? null
		: 'olsr.err_service';

/** olsrd reports an unusable link as 4194304 and no route as 2^32-1. */
export function usable(etx: number | null): etx is number {
	return etx != null && etx > 0 && etx < 4194304;
}

export function formatEtx(etx: number | null): string {
	return usable(etx) ? decimals(etx) : '∞';
}

/** Expected transmissions per packet over one link: 1 is a perfect link. */
export function etxKind(etx: number | null): 'success' | 'warning' | 'error' {
	if (!usable(etx) || etx >= 4) return 'error';
	return etx < 2 ? 'success' : 'warning';
}

export function decimals(n: number | null): string {
	return n == null
		? '—'
		: n.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
