// SPDX-License-Identifier: Apache-2.0
import { t } from '@nuci/i18n';
import { validators } from '@nuci/ui';
import raw from './fields.json';
export type Kind = keyof typeof raw;
export interface Field {
	key: string;
	kind: string;
	/** Settings card the field belongs to. */
	group: string;
	/** What ClamAV uses while the option is unset (`clamconf -g`, 1.4.3). */
	default?: string | boolean;
	required?: boolean;
	min?: number;
	max?: number;
	choices?: string[];
}
export const fields: Record<Kind, Field[]> = raw;
export const groups = (k: Kind) => [...new Set(fields[k].map((f) => f.group))];
export const kinds = Object.keys(fields) as Kind[];
export const sections: Record<Kind, string> = {
	clamav: 'clamav',
	freshclam: 'freshclam',
	'clamav-milter': 'clamav_milter',
};
export const truth = (v: unknown) => ['yes', 'true', '1'].includes(String(v).toLowerCase());
export const pathOk = (v: string) =>
	v.length <= 240 &&
	/^\/[A-Za-z0-9_./-]+$/.test(v) &&
	!v.includes('//') &&
	!v.split('/').some((p) => p === '.' || p === '..');
export const hostOk = (v: string) =>
	v.length <= 253 &&
	(validators.ipv4(v) === null ||
		(/^[a-f0-9:]+$/i.test(v) && validators.ipv6(v) === null) ||
		(!/^[0-9.]+$/.test(v) &&
			v
				.replace(/\.$/, '')
				.split('.')
				.every((p) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(p))));
export function urlOk(v: string): boolean {
	if (v.startsWith('file://')) return pathOk(v.slice(7));
	try {
		const u = new URL(v);
		return (
			['http:', 'https:', 'ftp:', 'ftps:'].includes(u.protocol) &&
			!u.username &&
			!u.password &&
			!u.hash &&
			!/\s/.test(v) &&
			/^[\x21-\x7e]+$/.test(v)
		);
	} catch {
		return false;
	}
}
export function fieldOk(f: Field, v: string): boolean {
	if (!v) return !f.required;
	if (v.length > 512 || /[\0\r\n\t]/.test(v)) return false;
	if (f.kind === 'bool')
		return ['yes', 'no', 'true', 'false', '1', '0'].includes(v.toLowerCase());
	if (f.kind === 'enum') return !!f.choices?.some((c) => c.toLowerCase() === v.toLowerCase());
	if (f.kind === 'uint') return /^\d+$/.test(v) && +v >= f.min! && +v <= f.max!;
	if (f.kind === 'path') return pathOk(v);
	if (f.kind === 'config')
		return pathOk(v) && v.startsWith('/etc/clamav/') && v.endsWith('.conf');
	if (f.kind === 'user') return /^[a-z_][a-z0-9_-]{0,31}$/.test(v);
	if (f.kind === 'host') return hostOk(v);
	if (f.kind === 'ip')
		return (
			validators.ipv4(v) === null || (/^[a-f0-9:]+$/i.test(v) && validators.ipv6(v) === null)
		);
	if (f.kind === 'url') return urlOk(v);
	if (f.kind === 'database') return /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(v);
	if (f.kind === 'mode') return /^[0-7]{3,4}$/.test(v);
	if (f.kind === 'size') {
		const m = v.match(/^(\d+)([KMG]?)$/i);
		return !!m && +m[1]! * 1024 ** ' KMG'.indexOf((m[2] || ' ').toUpperCase()) <= 2147483647;
	}
	if (f.kind === 'milterSocket') {
		if (v.startsWith('/') || /^(unix|local):/.test(v))
			return pathOk(v.replace(/^(unix|local):/, ''));
		const m = v.match(/^inet6?:(\d{1,5})(?:@([A-Za-z0-9_.:-]+))?$/);
		return !!m && +m[1]! > 0 && +m[1]! <= 65535 && (!m[2] || hostOk(m[2]));
	}
	if (f.kind === 'clamdSocket') {
		if (v.startsWith('unix:')) return pathOk(v.slice(5));
		if (!v.startsWith('tcp:')) return false;
		const rest = v.slice(4);
		if (hostOk(rest)) return true;
		const m = rest.match(/^(.*):(\d{1,5})$/);
		return !!m && hostOk(m[1]!) && +m[2]! > 0 && +m[2]! <= 65535;
	}
	return f.kind === 'text' && v.length <= 240;
}
/** The rule for one field, as a validator: an i18n key or a translated message. */
export const fieldError =
	(f: Field) =>
	(v: string): string | null => {
		if (fieldOk(f, v)) return null;
		if (!v) return 'validate.required';
		if (f.kind === 'uint') return t('clamav.bad_uint', { min: f.min!, max: f.max! });
		if (f.kind === 'ip') return 'validate.ipaddr';
		return `clamav.bad_${f.kind}`;
	};

/** Rules between fields; `get` returns the staged value of another option. */
export function crossError(
	k: Kind,
	key: string,
	v: string,
	get: (key: string) => string,
): string | null {
	if (k === 'clamav') {
		if (key === 'LocalSocket' && !v && !get('TCPSocket')) return 'clamav.need_socket';
		if (key === 'TCPSocket' && !v && !get('LocalSocket')) return 'clamav.need_socket';
		// Without an address clamd would listen on every one.
		if (key === 'TCPAddr' && !v && get('TCPSocket')) return 'validate.required';
		if (key === 'StreamMinPort' && v && get('StreamMaxPort') && +v > +get('StreamMaxPort'))
			return 'clamav.bad_range';
		if (key === 'StreamMaxPort' && v && +v < +get('StreamMinPort')) return 'clamav.bad_range';
	}
	if (k === 'freshclam') {
		if (key === 'DatabaseMirror' && !v && !get('PrivateMirror')) return 'clamav.need_mirror';
		if (key === 'PrivateMirror' && !v && !get('DatabaseMirror')) return 'clamav.need_mirror';
		if (key === 'DatabaseCustomURL' && !v && truth(get('nuci_custom_only')))
			return 'clamav.need_url';
	}
	return null;
}
/** Where the scanner may read on request (the plugin refuses the same and symlinks). */
export const scanPathOk = (v: string) =>
	pathOk(v) &&
	/^(\/mnt\/|\/media\/|\/tmp\/)/.test(v) &&
	!v.startsWith('/tmp/nuci-jobs/') &&
	v !== '/tmp/nuci-jobs';
