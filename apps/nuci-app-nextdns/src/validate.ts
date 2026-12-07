// SPDX-License-Identifier: Apache-2.0

export function configIdOk(v: string): boolean {
	if (!v) return true;
	return /^[0-9a-fA-F]{6}$/.test(v);
}

export function cacheSizeOk(v: string): boolean {
	if (!v) return true;
	return /^(0|[1-9][0-9]{0,5}(B|kB|MB|GB)?)$/.test(v);
}

function ipv4Ok(v: string): boolean {
	const parts = v.split('.');
	if (parts.length !== 4) return false;
	return parts.every((p) => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255);
}

function portOk(v: string): boolean {
	return /^[1-9][0-9]{0,4}$/.test(v) && Number(v) <= 65535;
}

export function forwarderOk(v: string): boolean {
	const s = v.trim();
	if (!s || s.length > 255 || /\s/.test(s)) return false;
	const eq = s.indexOf('=');
	if (eq <= 0 || eq !== s.lastIndexOf('=')) return false;
	const domain = s.slice(0, eq);
	const target = s.slice(eq + 1);
	if (!/^[A-Za-z0-9]([A-Za-z0-9.-]{0,126}[A-Za-z0-9])?\.?$/.test(domain)) return false;
	if (!target) return false;
	if (target.startsWith('https://')) return /^https:\/\/[A-Za-z0-9._:/-]+$/.test(target);
	const bracket = /^\[([0-9A-Fa-f:]+)\](?::([0-9]+))?$/.exec(target);
	if (bracket) {
		const port = bracket[2];
		return !port || portOk(port);
	}
	const colon = target.indexOf(':');
	if (colon > 0 && target.indexOf(':', colon + 1) < 0) {
		return ipv4Ok(target.slice(0, colon)) && portOk(target.slice(colon + 1));
	}
	return ipv4Ok(target);
}

export function forwarderListOk(lines: string[]): boolean {
	if (lines.length > 64) return false;
	return lines.every((line) => forwarderOk(line));
}
