// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';

export const url: Validator = (v) => {
	if (v === '') return null;
	const parsed = URL.canParse(v) ? new URL(v) : null;
	return parsed && /^https?:$/.test(parsed.protocol) && !/\s/.test(v) ? null : 'openwisp.err_url';
};

export const path: Validator = (v) =>
	v === '' || (/^\/[A-Za-z0-9._/+-]{1,255}$/.test(v) && !v.split('/').includes('..'))
		? null
		: 'openwisp.err_path';

export const tag: Validator = (v) =>
	/^[A-Za-z0-9._:/-]{1,64}$/.test(v) ? null : 'openwisp.err_tag';

/** The identifiers of the controller: a UUID and a hexadecimal key. */
export const identifier: Validator = (v) =>
	v === '' || /^[A-Za-z0-9-]{1,64}$/.test(v) ? null : 'openwisp.err_identifier';

/** Space-separated uci paths such as "system.@led network.loopback". */
export const uciPaths: Validator = (v) =>
	v === '' ||
	/^[A-Za-z0-9_-]+(\.@?[A-Za-z0-9_-]+)?( [A-Za-z0-9_-]+(\.@?[A-Za-z0-9_-]+)?)*$/.test(v)
		? null
		: 'openwisp.err_unmanaged';

/** What the agent derives from the update interval when the others are unset. */
export function derivedIntervals(interval: string): { management: string; registration: string } {
	const seconds = Number(interval) || 120;
	return {
		management: String(Math.floor(seconds / 12)),
		registration: String(Math.floor(seconds / 4)),
	};
}

/** The agent exits at once without an address, or without a way to identify itself. */
export function missing(options: Record<'url' | 'secret' | 'uuid' | 'key', string>): string | null {
	if (!options.url) return 'openwisp.missing_url';
	return options.secret || (options.uuid && options.key) ? null : 'openwisp.missing_secret';
}
