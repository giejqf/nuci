// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

/** Public host name; a single label is no kite. */
export const kitename: Validator = (v) =>
	v === '' || (validators.hostname(v) === null && v.includes('.')) ? null : 'pagekitec.err_name';

/** The init script passes the secret unquoted: a space or wildcard would split it. */
export const kitesecret: Validator = (v) =>
	v === '' || /^[!-~]{1,128}$/.test(v.replace(/[*?[\]\\]/g, ' ')) ? null : 'pagekitec.err_secret';

/** Port, or 0 for "off" as in the init script. */
export const wsPort: Validator = (v) => (v === '0' ? null : validators.port(v));

/** Why the client would exit right after its start, if it would. */
export function missing(get: (key: string) => string): 'need_kite' | 'need_service' | null {
	if (!get('kitename') || !get('kitesecret')) return 'need_kite';
	const on = (key: string) => ['1', 'on', 'true', 'yes', 'enabled'].includes(get(key));
	return on('simple_http') || on('simple_ssh') || Number(get('simple_ws')) > 0
		? null
		: 'need_service';
}
