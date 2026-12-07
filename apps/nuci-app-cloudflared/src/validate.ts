// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
import schema from './fields.json';
export const fields = schema;
export const choices: Record<string, string[]> = {
	version: ['', 'auto', '4', '6'],
	protocol: ['', 'auto', 'quic', 'http2'],
	region: ['', 'us'],
	loglevel: ['', 'debug', 'info', 'warn', 'error', 'fatal'],
};
export function validate(kind: string, value: string): string | null {
	if (!value) return null;
	if (value.length > 4096 || value.includes('\0') || /[\r\n]/.test(value))
		return 'cloudflared.invalid';
	let ok = true;
	if (choices[kind]) ok = choices[kind].includes(value);
	else if (kind === 'path')
		ok =
			/^\/(?:etc|var|tmp)\/[A-Za-z0-9_./-]+$/.test(value) && !value.split('/').includes('..');
	else if (kind === 'interfaces')
		ok = value.split(/\s+/).every((v) => /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$/.test(v));
	else if (kind === 'ip') ok = validators.ipaddr(value) === null;
	else if (kind === 'int') ok = /^\d+$/.test(value) && Number(value) <= 100;
	else if (kind === 'duration') ok = /^(?:\d+(?:\.\d+)?(?:ms|s|m|h))+$/.test(value);
	else if (kind === 'metrics')
		ok =
			/^(?:localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/.test(value) &&
			Number(value.split(':').at(-1)) >= 1 &&
			Number(value.split(':').at(-1)) <= 65535;
	else if (kind === 'tag') ok = /^[A-Za-z0-9_.-]+=[A-Za-z0-9_.:-]+$/.test(value);
	else if (kind === 'secret') ok = /^[A-Za-z0-9+/=_-]+$/.test(value);
	return ok ? null : 'cloudflared.invalid';
}
