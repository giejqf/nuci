// SPDX-License-Identifier: Apache-2.0
//
// udpxy's own limits (checked against the 25.12 binary): it refuses to start
// on a value outside them, so the page must not stage one.
import type { UciSection } from '@nuci/app-sdk';
import { validators, type Validator } from '@nuci/ui';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** The init script starts a relay unless `disabled` is set. */
export function isEnabled(section: UciSection): boolean {
	return !['1', 'on', 'true', 'yes', 'enabled'].includes(str(section.disabled));
}

/** IPv4 address or network device; udpxy knows neither IPv6 nor uci networks. */
export const address: Validator = (v) => {
	if (v === '') return null;
	const ok = /^[0-9.]+$/.test(v)
		? validators.ipv4(v) === null
		: /^[A-Za-z][\w.@-]{0,14}$/.test(v);
	return ok ? null : 'app.udpxy.error.address';
};

export const bufferSize: Validator = (v) => {
	if (v === '') return null;
	const m = /^([0-9]{1,7})(?:([KkMm])[Bb]?)?$/.exec(v);
	const unit = m?.[2]?.toLowerCase();
	const bytes = Number(m?.[1]) * (unit === 'k' ? 1024 : unit === 'm' ? 1024 * 1024 : 1);
	return bytes >= 4096 && bytes <= 2097152 ? null : 'app.udpxy.error.buffer_size';
};

/** -1 (no limit) or a positive number. */
export const countOrAll: Validator = (v) =>
	v === '' || v === '-1' || /^[1-9][0-9]{0,8}$/.test(v) ? null : 'app.udpxy.error.count';

export const renewal: Validator = (v) =>
	v === '' || v === '0' || (/^[0-9]{2,5}$/.test(v) && Number(v) >= 30 && Number(v) <= 64000)
		? null
		: 'app.udpxy.error.renew';

export const filePath: Validator = (v) =>
	v === '' || /^\/\S+$/.test(v) ? null : 'app.udpxy.error.path';

const anywhere = (bind: string) => bind === '' || bind === '0.0.0.0';

/** Two enabled relays cannot listen on the same port of the same address. */
export function portFree(sections: UciSection[], self: string): Validator {
	return (port) => {
		const me = sections.find((s) => s['.name'] === self);
		if (!me || !isEnabled(me)) return null;
		const bind = str(me.bind);
		const taken = sections.some(
			(s) =>
				s['.name'] !== self &&
				isEnabled(s) &&
				str(s.port) === port &&
				(anywhere(bind) || anywhere(str(s.bind)) || str(s.bind) === bind),
		);
		return taken ? 'app.udpxy.error.port_used' : null;
	};
}

/** The relay's own status page, or null when the browser cannot reach it. */
export function statusUrl(host: string, section: UciSection): string | null {
	const port = str(section.port);
	const bind = str(section.bind);
	if (!isEnabled(section) || !/^[0-9]+$/.test(port) || bind.startsWith('127.')) return null;
	const at = /^[0-9.]+$/.test(bind) && !anywhere(bind) ? bind : host;
	return `http://${at.includes(':') && !at.startsWith('[') ? `[${at}]` : at}:${port}/status`;
}
