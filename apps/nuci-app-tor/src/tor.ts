// SPDX-License-Identifier: Apache-2.0

const NAME_RE = /^[A-Za-z0-9_]+$/;
const PORT_MAPPING_RE = /^\d{1,5}(?:;(?:\d{1,5}|unix:\/[^\s]+))?$/;

export function validateHsName(
	raw: string,
	existing: string[],
): 'empty' | 'invalid' | 'duplicate' | null {
	const v = raw.trim();
	if (!v) return 'empty';
	if (!NAME_RE.test(v)) return 'invalid';
	if (existing.includes(v)) return 'duplicate';
	return null;
}

export function validatePortMapping(raw: string): boolean {
	const v = raw.trim();
	return PORT_MAPPING_RE.test(v);
}

export function parseLinesOrCsv(raw: string): string[] {
	return raw
		.split(/[\r\n,]+/)
		.map((s) => s.trim())
		.filter(Boolean);
}

export function formatList(val: unknown): string {
	if (Array.isArray(val)) return val.map(String).join(', ');
	if (typeof val === 'string') return val;
	return '';
}
