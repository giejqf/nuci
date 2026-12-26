// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';

/** A file being edited; `path` tells whether it is still the configured one. */
export interface Draft {
	path: string;
	saved: string;
	text: string;
	truncated: boolean;
}

/** Largest file, as JSON, that fits into one /ubus request (64 KiB) with its envelope. */
const MAX_REQUEST = 64000;

/** nuci.squid reads and writes files directly inside /etc/squid only. */
export const squidFile: Validator = (v) =>
	/^\/etc\/squid\/[A-Za-z0-9._-]+$/.test(v) && !v.includes('..') ? null : 'squid.invalid_file';

/** The init script puts the path into squid.conf as it is. */
export const directory: Validator = (v) =>
	!v || (/^\/[^\s"'\\]*$/.test(v) && !v.split('/').includes('..')) ? null : 'squid.invalid_dir';

export const hostname: Validator = (v) =>
	!v || /^[A-Za-z0-9._-]{1,255}$/.test(v) ? null : 'squid.invalid_hostname';

export const fitsRequest: Validator = (v) =>
	new TextEncoder().encode(JSON.stringify(v)).length <= MAX_REQUEST ? null : 'squid.too_large';
