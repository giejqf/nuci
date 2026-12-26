// SPDX-License-Identifier: Apache-2.0
//
// NextDNS drops a forwarder it cannot read, and applies a profile whose
// condition it does not understand to everybody, both without an error.

import { validators, type LogLine, type Validator } from '@nuci/ui';

const ID = /^[0-9a-f]{6}$/i;
const MAC = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;

export const profileId: Validator = (v) => (v === '' || ID.test(v) ? null : 'nextdns.err_config');

/** "network=id" or "mac=id": a profile for some of the clients. */
export const profileRule: Validator = (v) => {
	const [match = '', id = '', more] = v.split('=');
	return more === undefined &&
		ID.test(id) &&
		match !== '' &&
		(MAC.test(match) || validators.ipOrCidr(match) === null)
		? null
		: 'nextdns.err_profile';
};

/** 0 or a size with a unit; a bare number means bytes. */
export const cacheSize: Validator = (v) =>
	/^((0|[1-9][0-9]{0,8})|[1-9][0-9]{0,5}(B|kB|MB|GB))?$/.test(v)
		? null
		: 'nextdns.err_cache_size';

/** Go durations such as 5s, 10m or 1h30m. */
export const ttl: Validator = (v) =>
	/^(0|(\d{1,6}(ms|s|m|h))+)?$/.test(v) ? null : 'nextdns.err_ttl';

function server(v: string): boolean {
	if (/^https:\/\//.test(v)) {
		const [url = '', ip, more] = v.split('#');
		return (
			more === undefined &&
			/^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[^\s,#]*)?$/.test(url) &&
			(ip === undefined || (ip !== '' && !validators.ipaddr(ip)))
		);
	}
	if (validators.ipaddr(v) === null) return v !== '';
	const m = /^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/.exec(v);
	if (!m || validators.port(m[3]!)) return false;
	return m[1] ? !validators.ipv6(m[1]) : !validators.ipv4(m[2]!);
}

/** "[domain=]server[,server...]"; a server is an address, address:port or a DoH URL. */
export const forwarder: Validator = (v) => {
	const eq = /^[^/]*?=/.exec(v)?.[0];
	const domain = eq ? eq.slice(0, -1).replace(/\.$/, '') : null;
	const ok =
		(domain === null || (domain !== '' && !validators.hostname(domain))) &&
		v
			.slice(eq?.length ?? 0)
			.split(',')
			.every(server);
	return ok ? null : 'nextdns.err_forwarder';
};

/** address:port that NextDNS answers on; without an address on all of them. */
export const listen: Validator = (v) => {
	const m = /^(?:\[([^\]]+)\]|([^:]*)):(\d+)$/.exec(v);
	const ok =
		m &&
		!validators.port(m[3]!) &&
		(m[1]
			? !validators.ipv6(m[1])
			: ['', 'localhost'].includes(m[2]!) || !validators.ipv4(m[2]!));
	return ok ? null : 'nextdns.err_listen';
};

const LEVELS = ['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'];

/** "Fri Dec 25 04:14:53 2026 daemon.notice nextdns[5970]: text" */
export function logLines(raw: string[]): LogLine[] {
	const seen = new Map<string, number>();
	return raw.map((line) => {
		const n = (seen.get(line) ?? 0) + 1;
		seen.set(line, n);
		const m = /^\w+ (\w+ +\d+ [\d:]+) \d+ \w+\.(\w+) [^:]*?: (.*)$/.exec(line);
		return {
			key: `${n} ${line}`,
			time: m?.[1] ?? '',
			level: m ? Math.max(LEVELS.indexOf(m[2]!), 0) : 6,
			msg: m?.[3] ?? line,
		};
	});
}
