// SPDX-License-Identifier: Apache-2.0

const NIC_RE = /^[A-Za-z0-9_-]{1,31}$/;

export function validateNicName(raw: string): 'empty' | 'invalid' | null {
	const name = raw.trim();
	if (!name) return 'empty';
	if (!NIC_RE.test(name)) return 'invalid';
	return null;
}

export function formatMac(raw: string): string {
	const hex = raw.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
	if (hex.length !== 12) return raw;
	return hex.match(/.{2}/g)?.join(':') ?? raw;
}

export function accountBadgeVariant(status: string): 'success' | 'warning' | 'neutral' {
	const s = status.trim().toLowerCase();
	if (s === 'connected') return 'success';
	if (s === 'connecting' || s === 'retrying') return 'warning';
	return 'neutral';
}
