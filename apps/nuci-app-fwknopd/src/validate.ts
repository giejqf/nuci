// SPDX-License-Identifier: Apache-2.0
export function ipv4(v: string): boolean {
	return (
		v.split('.').length === 4 &&
		v.split('.').every((n) => /^(0|[1-9][0-9]{0,2})$/.test(n) && Number(n) <= 255)
	);
}

export function addresses(v: string, required = false): string | null {
	if (!v) return required ? 'fwknopd.invalid_address' : null;
	if (v === 'ANY') return null;
	const parts = v.split(',');
	return parts.length <= 64 &&
		parts.every((part) => {
			const p = part.trim().split('/');
			return (
				p.length <= 2 &&
				ipv4(p[0] ?? '') &&
				(p.length === 1 || (/^[1-9][0-9]?$/.test(p[1] ?? '') && Number(p[1]) <= 32))
			);
		})
		? null
		: 'fwknopd.invalid_address';
}

export function ports(v: string): string | null {
	return !v ||
		(v.length <= 2048 &&
			v.split(',').length <= 128 &&
			v.split(',').every((part) => {
				const m = /^(tcp|udp)\/([1-9][0-9]{0,4})$/.exec(part.trim());
				return !!m && Number(m[2]) <= 65535;
			}))
		? null
		: 'fwknopd.invalid_ports';
}

export function key(value: string, base64: boolean, hmac: boolean): string | null {
	// The stock configuration carries these in place of keys; fwknopd refuses them.
	if (['CHANGEME', '__CHANGEME__'].includes(value)) return 'fwknopd.placeholder_key';
	const invalid = hmac ? 'fwknopd.invalid_hmac' : 'fwknopd.invalid_key';
	try {
		const data = base64 ? atob(value) : value;
		if (base64 ? btoa(data) !== value : !/^[!-:<-~]+$/.test(value)) return invalid;
		return data.length < 1 || data.length > (hmac ? 128 : 32) ? invalid : null;
	} catch {
		return invalid;
	}
}

export const device = (v: string): string | null =>
	v === '' || /^[A-Za-z0-9_.:-]{1,15}$/.test(v) ? null : 'fwknopd.invalid_interface';
