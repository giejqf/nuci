// SPDX-License-Identifier: Apache-2.0
// Suggestions and checks for the tunnel and peer dialogs.

/** The next listen port no tunnel uses. */
export function freePort(used: string[]): string {
	let port = 51820;
	while (used.includes(String(port))) port++;
	return String(port);
}

/** The next 10.9.N.1/24 whose network no tunnel uses. */
export function freeAddress(used: string[]): string {
	for (let n = 0; n < 256; n++)
		if (!used.some((a) => a.startsWith(`10.9.${n}.`))) return `10.9.${n}.1/24`;
	return '';
}

/** Interface names: netifd passes them to the kernel (15 characters at most). */
export function nameError(name: string, taken: (name: string) => boolean): string | null {
	if (!name) return 'validate.required';
	if (!/^[A-Za-z0-9_]{1,15}$/.test(name)) return 'wireguard.name_invalid';
	return taken(name) ? 'wireguard.name_exists' : null;
}

/** An IPv4 or IPv6 address or a DNS name, without port. */
export function hostError(v: string): string | null {
	const label = '[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
	return v === '' ||
		(v.length <= 253 && new RegExp(`^${label}(\\.${label})*$`).test(v)) ||
		(v.includes('::') || v.split(':').length === 8 ? /^[0-9A-Fa-f:.]{2,45}$/.test(v) : false)
		? null
		: 'wireguard.host_invalid';
}
