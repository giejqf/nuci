// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';

/** The daemon listens on 9100 plus this number; its command line takes one digit. */
export const PORTS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** The first port no other printer uses. */
export const freePort = (used: string[]): string =>
	PORTS.find((n) => !used.some((u) => (u || '0') === n)) ?? '0';

/** The init script splits its arguments at spaces, so the path must not contain any. */
export const devicePath: Validator = (v) =>
	v === '' || (/^\/[A-Za-z0-9._:@,%/+-]{1,255}$/.test(v) && !v.split('/').includes('..'))
		? null
		: 'p910nd.err_device';

/** PostScript product string, parentheses included (Bonjour Printing Specification). */
export const ieeeProduct: Validator = (v) =>
	v === '' || /^\(.+\)$/.test(v) ? null : 'p910nd.err_product';

/** IEEE 1284 command set: names separated by commas, without spaces around them. */
export const ieeeCommands: Validator = (v) =>
	v === '' || v.split(',').every((c) => c !== '' && c === c.trim()) ? null : 'p910nd.err_cmd';
