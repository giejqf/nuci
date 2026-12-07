// SPDX-License-Identifier: Apache-2.0

const HOST_PORT_RE = /^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/;
const USERNAME_RE = /^[A-Za-z0-9._-]+$/;

export function validateHostPort(raw: string): string | null {
	const v = raw.trim();
	if (!v) return 'app.radicale3.err.hostPort';
	const m = HOST_PORT_RE.exec(v);
	if (!m) return 'app.radicale3.err.hostPort';
	const port = Number(m[1]);
	if (!Number.isInteger(port) || port < 1 || port > 65535) return 'app.radicale3.err.hostPort';
	return null;
}

export function validateUInt(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^\d+$/.test(v)) return 'app.radicale3.err.uint';
	return null;
}

export function validatePath(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!v.startsWith('/') || v.includes('..') || /[\0\r\n]/.test(v))
		return 'app.radicale3.err.path';
	return null;
}

export function validateUsername(raw: string, existing: string[]): string | null {
	const v = raw.trim();
	if (!v) return 'app.radicale3.err.userRequired';
	if (!USERNAME_RE.test(v)) return 'app.radicale3.err.userChars';
	if (existing.includes(v)) return 'app.radicale3.err.userDuplicate';
	return null;
}

export function parseWebUrl(
	hosts: string[],
	ssl: boolean,
	hostname: string,
): { url: string | null; loopbackOnly: boolean } {
	const list = hosts.length > 0 ? hosts : ['127.0.0.1:5232'];
	for (const entry of list) {
		const trimmed = entry.trim();
		const idx = trimmed.lastIndexOf(':');
		if (idx <= 0) continue;
		const addr = trimmed.slice(0, idx);
		const port = trimmed.slice(idx + 1) || '5232';
		if (addr === '127.0.0.1' || addr === '[::1]' || addr === 'localhost') continue;
		const targetHost = addr === '0.0.0.0' || addr === '[::]' ? hostname : addr;
		const proto = ssl ? 'https:' : 'http:';
		return { url: `${proto}//${targetHost}:${port}`, loopbackOnly: false };
	}
	return { url: null, loopbackOnly: true };
}
