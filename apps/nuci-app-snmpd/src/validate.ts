// SPDX-License-Identifier: Apache-2.0

export type IpProtocol = 'ipv4' | 'ipv6' | 'ipv4/ipv6';

export function parseAgentAddress(raw: string): { protocol: IpProtocol; port: string } {
	const up = raw.toUpperCase();
	const hasV4 = /UDP:\d+/.test(up);
	const hasV6 = /UDP6:\d+/.test(up);
	const m = /UDP6?:(\d+)/.exec(up);
	const port = m?.[1] ?? '161';
	const protocol: IpProtocol = hasV4 && hasV6 ? 'ipv4/ipv6' : hasV6 ? 'ipv6' : 'ipv4';
	return { protocol, port };
}

export function buildAgentAddress(protocol: IpProtocol, port: string): string {
	const p = /^\d+$/.test(port.trim()) ? port.trim() : '161';
	const parts: string[] = [];
	if (protocol.includes('ipv4')) parts.push(`UDP:${p}`);
	if (protocol.includes('ipv6')) parts.push(`UDP6:${p}`);
	return parts.join(',');
}

export function validatePort(raw: string): string | null {
	const v = raw.trim();
	if (!v || !/^\d+$/.test(v)) return 'app.snmpd.err.port';
	const n = Number(v);
	if (!Number.isInteger(n) || n < 1 || n > 65535) return 'app.snmpd.err.port';
	return null;
}

export function validatePassphrase(raw: string, required: boolean): string | null {
	if (!required && !raw) return null;
	if (raw.length < 8) return 'app.snmpd.err.passLen';
	return null;
}
