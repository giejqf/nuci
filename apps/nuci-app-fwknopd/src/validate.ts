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
	try {
		const data = base64 ? atob(value) : value;
		if (
			(base64 && btoa(data) !== value) ||
			(!base64 && (!/^[!-~]+$/.test(value) || value.includes(';'))) ||
			['CHANGEME', '__CHANGEME__'].includes(value) ||
			data.length < 1 ||
			data.length > (hmac ? 128 : 32)
		)
			return 'fwknopd.invalid_key';
		return null;
	} catch {
		return 'fwknopd.invalid_key';
	}
}
