// SPDX-License-Identifier: Apache-2.0
import schema from './fields.json';
export const fields = schema;
export function argsValid(value: string): boolean {
	if (!value) return true;
	if (value.length > 2048 || /[\r\n\0]/.test(value)) return false;
	const parts = value.trim().split(/\s+/),
		flags = ['-s', '--sshpublickey', '-h', '--hide', '-v', '--verbose', '-u', '--un-hide'],
		options = [
			'-k',
			'--key-file',
			'-p',
			'--policy-manager',
			'--permit-open',
			'--ssh-algorithm',
			'--ephemeral-permission',
			'--root-domain',
			'--local-sshd-port',
			'--storage-path',
		];
	for (let i = 0; i < parts.length; i++) {
		const p = parts[i]!;
		if (flags.includes(p)) continue;
		const eq = p.indexOf('='),
			k = eq < 0 ? p : p.slice(0, eq),
			v = eq < 0 ? parts[++i] : p.slice(eq + 1);
		if (eq >= 0 && !p.startsWith('--')) return false;
		if (!options.includes(k) || !v || !/^[A-Za-z0-9_@.,:/=-]+$/.test(v)) return false;
		if (
			['-k', '--key-file'].includes(k) &&
			(validate('path', v) !== null || !v.endsWith('.atKeys'))
		)
			return false;
		if (k === '--storage-path' && validate('path', v) !== null) return false;
		if (['-p', '--policy-manager'].includes(k) && validate('atsign', v) !== null) return false;
		if (k === '--local-sshd-port' && (!/^\d+$/.test(v) || +v < 1 || +v > 65535)) return false;
		if (k === '--ssh-algorithm' && !['ssh-rsa', 'ssh-ed25519'].includes(v)) return false;
		if (k === '--root-domain') {
			const m = v.replace(/^proxy:/, '').match(/^([A-Za-z0-9_.-]+)(:([0-9]{1,5}))?$/);
			if (!m || (m[3] && (+m[3] < 1 || +m[3] > 65535))) return false;
		}
	}
	return true;
}
export function validate(kind: string, v: string): string | null {
	if (!v) return null;
	let ok = !/[\r\n\0]/.test(v);
	if (kind === 'atsign') ok &&= /^@[A-Za-z0-9_.-]{1,100}$/.test(v);
	else if (kind === 'managers')
		ok &&= v.length <= 2048 && v.split(',').every((x) => validate('atsign', x) === null && !!x);
	else if (kind === 'device') ok &&= /^[a-z][a-z0-9_-]{0,35}$/.test(v);
	else if (kind === 'otp') ok &&= /^[A-Za-z0-9]{6}$/.test(v);
	else if (kind === 'user') ok &&= /^[a-z_][a-z0-9_-]{0,31}$/.test(v);
	else if (kind === 'path')
		ok &&=
			v.length <= 240 &&
			/^\/(?:root|home|etc|tmp|var)(?:\/[A-Za-z0-9_@./-]+)?$/.test(v) &&
			!v.split('/').includes('..');
	else if (kind === 'args') ok &&= argsValid(v);
	return ok ? null : 'csshnpd.invalid';
}
