// SPDX-License-Identifier: Apache-2.0
//
// The rules /etc/init.d/watchcat accepts. It skips a rule it cannot read, and
// every rule after it, so nothing invalid may be saved.

import { validators, type Validator } from '@nuci/ui';

export type Mode = 'ping_reboot' | 'periodic_reboot' | 'restart_iface' | 'run_script';
export const MODES: Mode[] = ['ping_reboot', 'periodic_reboot', 'restart_iface', 'run_script'];

/** Spellings the init script still takes; an unset mode is ping_reboot. */
export function modeOf(raw: string): Mode {
	if (raw === 'always' || raw === 'allways') return 'periodic_reboot';
	return MODES.find((m) => m === raw) ?? 'ping_reboot';
}

const UNIT: Record<string, number> = { '': 1, s: 1, m: 60, h: 3600, d: 86400 };

/** "90", "90s", "6h" in seconds; null when the init script cannot read it. */
export function seconds(value: string): number | null {
	const m = /^(\d{1,7})([smhd]?)$/.exec(value);
	return m ? Number(m[1]) * UNIT[m[2]!]! : null;
}

export const duration =
	(min: number): Validator =>
	(v) => {
		const n = seconds(v);
		if (n === null) return 'app.watchcat.err.duration';
		return n < min ? (min > 1 ? 'app.watchcat.err.modem' : 'app.watchcat.err.duration') : null;
	};

/** The check interval has to be shorter than the time without an answer. */
export const interval =
	(period: string): Validator =>
	(v) => {
		if (v === '') return null;
		const n = seconds(v);
		if (!n) return 'app.watchcat.err.duration';
		return n >= (seconds(period || '120') ?? Infinity) ? 'app.watchcat.err.interval' : null;
	};

export const pingHost: Validator = (v) =>
	validators.hostname(v) === null || validators.ipaddr(v) === null
		? null
		: 'app.watchcat.err.host';

/** A network, `@network` or a device name. */
export const iface: Validator = (v) =>
	v === '' || /^@?[A-Za-z0-9][A-Za-z0-9_.:-]{0,31}$/.test(v) ? null : 'app.watchcat.err.iface';

export const scriptPath: Validator = (v) =>
	/^\/[^\s"'\\]*[^\s"'\\/]$/.test(v) ? null : 'app.watchcat.err.script';
