// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

export const TYPES = ['tcp', 'udp', 'http', 'https', 'stcp', 'xtcp'] as const;

/** frp's level letters as syslog levels. */
export const LOG_LEVELS: Record<string, number> = { E: 3, W: 4, I: 6, D: 7, T: 7 };

export const proxyName: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_.-]+$/.test(v) ? null : 'frpc.name_invalid';

export const hostOrIp: Validator = (v) =>
	validators.ipaddr(v) === null || validators.hostname(v) === null ? null : 'frpc.host_invalid';

/** "a.example.org, *.b.example.org" */
export const domainList: Validator = (v) =>
	v === '' ||
	v.split(',').every((d) => {
		const name = d.trim().replace(/^\*\./, '');
		return name !== '' && validators.hostname(name) === null;
	})
		? null
		: 'frpc.domain_invalid';

export const subdomain: Validator = (v) =>
	v === '' || /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(v)
		? null
		: 'frpc.subdomain_invalid';

/** Where the server answers for a web proxy. */
export const domains = (custom: string, sub: string): string =>
	[
		...custom
			.split(',')
			.map((d) => d.trim())
			.filter(Boolean),
		...(sub ? [sub] : []),
	].join(', ') || '—';

/** frp's proxy states: new, wait start, start error, running, check failed, closed. */
export const stateKind = (status: string): 'success' | 'error' | 'neutral' =>
	status === 'running'
		? 'success'
		: status === 'start error' || status === 'check failed'
			? 'error'
			: 'neutral';

export const endpoint = (ip: string, port: string): string =>
	`${ip.includes(':') ? `[${ip}]` : ip}:${port || '—'}`;
