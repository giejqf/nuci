// SPDX-License-Identifier: Apache-2.0

const NAME_RE = /^[A-Za-z0-9_]{1,32}$/;
const BW_RE = /^\d+(\.\d+)?(bit|kbit|mbit|gbit|bps|kbps|mbps|gbps)?$/i;
const DSCP_RE = /^\+?[A-Za-z0-9_]{1,24}$/;

export function sectionNameOk(v: string): boolean {
	return NAME_RE.test(v.trim());
}

export function bandwidthOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	return BW_RE.test(s);
}

export function dscpOrClassOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	return DSCP_RE.test(s);
}

export function uintOk(v: string, allowEmpty = true): boolean {
	const s = v.trim();
	if (!s) return allowEmpty;
	return /^\d{1,9}$/.test(s);
}
