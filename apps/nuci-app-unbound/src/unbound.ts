// SPDX-License-Identifier: Apache-2.0
import { validators, type LogLine } from '@nuci/ui';

/**
 * The init script (/usr/lib/unbound/unbound.sh) replaces other ports by 53
 * without telling anybody but the system log.
 */
export function listenPort(value: string): string | null {
	const n = /^\d+$/.test(value) ? Number(value) : NaN;
	return value === '' || n === 53 || (n >= 1024 && n <= 10240)
		? null
		: 'app.unbound.invalid_port';
}

/** Off, or a rate the init script uses (11 to 99999 queries per second). */
export function rateLimit(value: string): string | null {
	const n = /^\d+$/.test(value) ? Number(value) : NaN;
	return value === '' || n === 0 || (n > 10 && n < 100000) ? null : 'app.unbound.invalid_rate';
}

const LABEL = /^[A-Za-z0-9_]([A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?$/;

/** A domain as Unbound writes it: `.` is the root, a trailing dot is allowed. */
export function domainName(value: string): string | null {
	if (value === '' || value === '.') return null;
	const name = value.replace(/\.$/, '');
	return name.length <= 253 && name.split('.').every((l) => LABEL.test(l))
		? null
		: 'app.unbound.invalid_domain';
}

/** The local domain goes into quoted records, so no root and no trailing dot. */
export function localDomain(value: string): string | null {
	return value === '.' || value.endsWith('.') ? 'app.unbound.invalid_domain' : domainName(value);
}

/** An address or host name with Unbound's optional `@port` and `#tls-name`. */
export function zoneServer(value: string): string | null {
	const m = /^([^@#\s]+)(?:@(\d{1,5}))?(?:#([^@#\s]+))?$/.exec(value);
	if (!m) return 'app.unbound.invalid_server';
	const [, host, port, name] = m;
	const address = /^[0-9a-f:.]+$/i.test(host!) && (host!.includes(':') || /^[\d.]+$/.test(host!));
	const okHost = (address ? validators.ipaddr : domainName)(host!) === null;
	const okPort = port === undefined || (Number(port) >= 1 && Number(port) <= 65535);
	return okHost && okPort && (name === undefined || domainName(name) === null)
		? null
		: 'app.unbound.invalid_server';
}

/** The zone's file name is appended to this URL. */
export function zoneUrl(value: string): string | null {
	return value === '' || /^https?:\/\/[^\s/"'#]+\/([^\s"'#]*\/)?$/.test(value)
		? null
		: 'app.unbound.invalid_url';
}

export function interfaceName(value: string): string | null {
	return /^[A-Za-z0-9_.-]{1,32}$/.test(value) ? null : 'app.unbound.invalid_interface';
}

/**
 * uhttpd refuses /ubus requests over 64 KiB, so a file fits only when its
 * JSON form does.
 */
export function fitsRequest(text: string): boolean {
	return new TextEncoder().encode(JSON.stringify(text)).length <= 65000;
}

const LEVELS = ['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'];

/** `logread` lines: "Fri Dec 25 04:13:06 2026 daemon.info unbound: [7:0] info: text". */
export function parseLog(text: string): LogLine[] {
	return text
		.split('\n')
		.filter(Boolean)
		.map((line, i) => {
			const m = /^\w{3} (\w{3} +\d+ [\d:]+) \d+ \w+\.(\w+) ([^:]+): (.*)$/.exec(line);
			if (!m) return { key: i, time: '', level: 6, msg: line };
			// The daemon logs its warnings and errors at several priorities; its own word counts.
			const own = /^\[\d+:\d+\] (\w+): (.*)$/.exec(m[4]!);
			const word =
				own?.[1] === 'error' ? 'err' : (own?.[1] ?? m[2]!).replace('warning', 'warn');
			const level = LEVELS.indexOf(word);
			return { key: i, time: m[1]!, level: level < 0 ? 6 : level, msg: own?.[2] ?? m[4]! };
		});
}

export interface Counters {
	queries: number;
	hits: number;
	/** Seconds a query took that was not in the cache. */
	recursion: number;
	uptime: number;
	/** Bytes used by the caches. */
	cache: number;
}

/** Headline figures of `unbound-control stats_noreset` (name=value lines). */
export function counters(stats: string): Counters | null {
	const values = new Map(
		stats.split('\n').map((l) => {
			const at = l.indexOf('=');
			return [l.slice(0, at), Number(l.slice(at + 1))] as const;
		}),
	);
	const get = (name: string) => values.get(name) || 0;
	if (!values.has('total.num.queries')) return null;
	return {
		queries: get('total.num.queries'),
		hits: get('total.num.cachehits'),
		recursion: get('total.recursion.time.avg'),
		uptime: get('time.up'),
		cache: get('mem.cache.rrset') + get('mem.cache.message'),
	};
}
