// SPDX-License-Identifier: Apache-2.0

const IPSET_RE = /^(#[46]:)?[A-Za-z0-9_-]+$/;
const NFTSET_RE = /^#[46]:[A-Za-z0-9_-]+#[A-Za-z0-9_-]+#[A-Za-z0-9_-]+$/;

export function validatePort(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^\d+$/.test(v)) return 'app.smartdns.err.port';
	const n = Number(v);
	if (!Number.isInteger(n) || n < 1 || n > 65535) return 'app.smartdns.err.port';
	return null;
}

export function validateSpeedCheck(raw: string): string | null {
	const v = raw.trim();
	if (!v || v === 'none') return null;
	for (const part of v.split(',')) {
		const p = part.trim();
		if (p === 'ping') continue;
		if (p.startsWith('tcp:')) {
			const port = p.slice(4);
			if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
				return 'app.smartdns.err.speedCheck';
			continue;
		}
		return 'app.smartdns.err.speedCheck';
	}
	return null;
}

export function validateIpset(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	for (const part of v.split(',')) {
		if (!IPSET_RE.test(part.trim())) return 'app.smartdns.err.ipset';
	}
	return null;
}

export function validateNftset(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	for (const part of v.split(',')) {
		if (!NFTSET_RE.test(part.trim())) return 'app.smartdns.err.nftset';
	}
	return null;
}

export function validateProxyUrl(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^(socks5|http):\/\//.test(v)) return 'app.smartdns.err.proxy';
	return null;
}

export function validateDownloadUrl(raw: string): string | null {
	const v = raw.trim();
	if (!v) return null;
	if (!/^(https?|s?ftp):\/\//.test(v)) return 'app.smartdns.err.url';
	return null;
}
