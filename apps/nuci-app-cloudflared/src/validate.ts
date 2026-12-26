// SPDX-License-Identifier: Apache-2.0
// Same rules as rpcd/lib/nuci/app/cloudflared.uc, which checks again before a start.
import { validators } from '@nuci/ui';
import schema from './fields.json';

export interface Field {
	key: string;
	kind: string;
	group: string;
	/** The catalog has a cloudflared.help_<key>. */
	help?: boolean;
	placeholder?: string;
}
export const fields: Field[] = schema;

export const choices: Record<string, string[]> = {
	version: ['auto', '4', '6'],
	protocol: ['auto', 'quic', 'http2'],
	region: ['', 'us'],
	loglevel: ['debug', 'info', 'warn', 'error', 'fatal'],
};
/** What cloudflared uses while the option is unset. */
export const defaults: Record<string, string> = {
	version: 'auto',
	protocol: 'auto',
	region: '',
	loglevel: 'info',
};

const PATTERNS: Record<string, RegExp> = {
	path: /^\/(?:etc|var|tmp)\/[A-Za-z0-9_./-]+$/,
	/** `cloudflared tunnel login` keeps its files in root's home. */
	credential: /^\/(?:etc|var|tmp|root\/\.cloudflared)\/[A-Za-z0-9_./-]+$/,
	interfaces: /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}(?:\s+[A-Za-z0-9_][A-Za-z0-9_.-]{0,31})*$/,
	duration: /^(?:\d+(?:\.\d+)?(?:ms|s|m|h))+$/,
	metrics: /^(?:localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/,
	tag: /^[A-Za-z0-9_.-]+=[A-Za-z0-9_.:-]+$/,
	secret: /^[A-Za-z0-9+/=_-]+$/,
};

export function validate(field: Pick<Field, 'kind'>, value: string): string | null {
	const { kind } = field;
	if (!value) return null;
	if (kind === 'ip') return validators.ipaddr(value);
	if (kind === 'int') return validators.integer(0, 100)(value);
	const ok =
		value.length <= 4096 &&
		!/[\0\r\n]/.test(value) &&
		(choices[kind]?.includes(value) ?? PATTERNS[kind]?.test(value) ?? true) &&
		!((kind === 'path' || kind === 'credential') && value.split('/').includes('..')) &&
		!(kind === 'metrics' && validators.port(value.split(':').at(-1)!));
	return ok ? null : `cloudflared.invalid_${kind}`;
}
