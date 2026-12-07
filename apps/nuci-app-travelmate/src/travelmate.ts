// SPDX-License-Identifier: Apache-2.0

const IFACE_RE = /^[a-z0-9_]{1,15}$/;
const METRIC_RE = /^[0-9]{1,5}$/;

export function validateSetupIface(raw: string): boolean {
	return IFACE_RE.test(raw.trim().toLowerCase());
}

export function validateMetric(raw: string): boolean {
	return METRIC_RE.test(raw.trim());
}
