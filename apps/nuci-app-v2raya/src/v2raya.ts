// SPDX-License-Identifier: Apache-2.0
import type { LogLine, Validator } from '@nuci/ui';

export const DEFAULT_ADDRESS = '0.0.0.0:2017';

/** "host:port", ":port" or "[ipv6]:port"; what Go's net.Listen accepts. */
function split(address: string): { host: string; port: number } | null {
	const m = /^(?:\[([0-9A-Fa-f:.]+)\]|([A-Za-z0-9.-]*)):([0-9]{1,5})$/.exec(address.trim());
	const port = Number(m?.[3]);
	return m && port >= 1 && port <= 65535 ? { host: m[1] ?? m[2] ?? '', port } : null;
}

export const listenAddress: Validator = (v) =>
	v === '' || split(v) ? null : 'app.v2raya.invalid_address';

/** Absolute path of a program or directory on the router. */
export const absolutePath: Validator = (v) =>
	v === '' || /^\/[^\s]*$/.test(v) ? null : 'app.v2raya.invalid_path';

/**
 * Where a browser that reached the router as `hostname` finds the web
 * interface; null when it only listens on the router itself.
 */
export function webUiUrl(hostname: string, address: string): string | null {
	const at = split(address || DEFAULT_ADDRESS);
	if (!at || /^(127\.|localhost$|::1$)/.test(at.host)) return null;
	const host = ['', '0.0.0.0', '::'].includes(at.host) ? hostname : at.host;
	return `http://${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${at.port}/`;
}

/** Levels v2rayA writes, as syslog severities ("A" lines are always logged). */
const LEVELS: Record<string, number> = { F: 2, P: 2, E: 3, W: 4, A: 5, I: 6, D: 7, T: 7 };

/** "2026/12/25 04:21:03.601  [I] [main.go:30]  message" */
export function parseLog(content: string): LogLine[] {
	const lines: LogLine[] = [];
	content.split('\n').forEach((raw, key) => {
		if (!raw.trim()) return;
		const m =
			/^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d)\S*\s+\[([A-Z])\]\s+\[([^\]]+)\]\s+(.*)$/.exec(raw);
		if (m)
			lines.push({
				key,
				time: m[1]!.replaceAll('/', '-'),
				level: LEVELS[m[2]!] ?? 6,
				source: m[3],
				msg: m[4]!,
			});
		else lines.push({ key, time: '', level: lines.at(-1)?.level ?? 6, msg: raw });
	});
	return lines;
}
