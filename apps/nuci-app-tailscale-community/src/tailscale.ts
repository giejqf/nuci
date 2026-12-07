// SPDX-License-Identifier: Apache-2.0

const CIDR_RE = /^[0-9a-fA-F.:]+\/\d{1,3}$/;
const PORT_RE = /^\d{1,5}$/;

export function parseCidrRoutes(raw: string): { routes: string[]; invalid: string[] } {
	const tokens = raw
		.split(/[\s,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
	const routes: string[] = [];
	const invalid: string[] = [];
	for (const tok of tokens) {
		if (CIDR_RE.test(tok)) routes.push(tok);
		else invalid.push(tok);
	}
	return { routes, invalid };
}

export function validateUdpPort(raw: string): boolean {
	const v = raw.trim();
	if (!v) return true;
	if (!PORT_RE.test(v)) return false;
	const n = Number(v);
	return n >= 0 && n <= 65535;
}

export function formatBytes(n: number): string {
	if (!Number.isFinite(n) || n <= 0) return '0 B';
	const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
	let idx = 0;
	let val = n;
	while (val >= 1024 && idx < units.length - 1) {
		val /= 1024;
		idx++;
	}
	return idx === 0 ? `${val} B` : `${val.toFixed(1)} ${units[idx]}`;
}
