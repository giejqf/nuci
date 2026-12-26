// SPDX-License-Identifier: Apache-2.0
import type { LogLine } from '@nuci/ui';

const LEVELS: Record<string, number> = {
	'Fatal error': 2,
	Error: 3,
	Info: 6,
	Request: 6,
	Crunch: 6,
};

/** "2026-12-25 05:01:51.116 ffffa2b80d30 Info: text", or one request a line. */
export function logLines(rows: string[]): LogLine[] {
	return rows.map((row, key) => {
		const m = /^\S+ ([0-9:]{8})\.[0-9]+ [0-9a-f]+ ([A-Z][A-Za-z -]*): (.*)$/.exec(row);
		if (m) {
			const [, time, source, msg] = m as unknown as [string, string, string, string];
			// The level is shown already.
			return {
				key,
				time,
				level: LEVELS[source] ?? 7,
				source: source === 'Info' ? undefined : source,
				msg,
			};
		}
		const request = /^(\S+) \S+ \S+ \[[^:\]]+:([0-9:]{8})[^\]]*\] (.*)$/.exec(row);
		return request
			? { key, time: request[2]!, level: 6, source: request[1]!, msg: request[3]! }
			: { key, time: '', level: 6, msg: row };
	});
}
