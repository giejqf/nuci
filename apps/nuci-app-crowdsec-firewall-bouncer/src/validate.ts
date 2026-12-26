// SPDX-License-Identifier: Apache-2.0
//
// The same limits as `valid()` in crowdsec_bouncer.uc: a value that passes
// here is one the start script accepts.
import { validators } from '@nuci/ui';
import type { Validator } from '@nuci/ui';

/** Only checks a value that is there; an empty option means its default. */
const optional =
	(ok: (value: string) => boolean, error: string): Validator =>
	(value) =>
		value === '' || ok(value) ? null : error;
const printable = (v: string, bytes: number) =>
	!/[\0\r\n]/.test(v) && new TextEncoder().encode(v).length <= bytes;

const SECONDS: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600 };

export const apiUrl = optional((v) => {
	const m =
		/^https?:\/\/(?:\[[0-9A-Fa-f:]+\]|[A-Za-z0-9][A-Za-z0-9_.-]*)(?::([0-9]{1,5}))?(?:\/[A-Za-z0-9_./%?=&+-]*)?$/.exec(
			v,
		);
	return !!m && v.length <= 1024 && (!m[1] || validators.port(m[1]) === null);
}, 'crowdsec-firewall-bouncer.err_url');

export const apiKey = optional((v) => printable(v, 512), 'crowdsec-firewall-bouncer.err_key');

export const interval = optional((v) => {
	const m = /^([0-9]+)(ms|s|m|h)$/.exec(v);
	const seconds = m ? Number(m[1]) * SECONDS[m[2]!]! : 0;
	return seconds >= 1 && seconds <= 86400;
}, 'crowdsec-firewall-bouncer.err_interval');

export const device = optional(
	(v) => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,14}$/.test(v),
	'crowdsec-firewall-bouncer.err_device',
);

export const chain = optional(
	(v) => /^[A-Za-z_][A-Za-z0-9_-]{0,31}$/.test(v),
	'crowdsec-firewall-bouncer.err_chain',
);

export const logPrefix = optional(
	(v) => printable(v, 64) && !/["\\]/.test(v),
	'crowdsec-firewall-bouncer.err_prefix',
);
