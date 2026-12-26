// SPDX-License-Identifier: Apache-2.0
// The same rules as rpcd/lib/nuci/app/csshnpd.uc.
import type { Validator } from '@nuci/ui';

// csshnpd 1.2.3 no longer lists -u and --storage-path, but starts with them.
const FLAGS = [
	...['-s', '--sshpublickey', '-h', '--hide', '-v', '--verbose'],
	...['--require-enrollment-signature', '-u', '--un-hide'],
];
const RANGES: Record<string, [number, number]> = {
	'--local-sshd-port': [1, 65535],
	'--policy-cache-size': [0, 64],
	'--client-key-check-secs': [0, 86400],
};
const PLAIN = /^[A-Za-z0-9_@.,:/=-]+$/;

const isAtsign = (v: string) => /^@[A-Za-z0-9_.-]{1,100}$/.test(v);
const isPath = (v: string) =>
	v.length <= 240 &&
	/^\/(?:root|home|etc|tmp|var)(?:\/[A-Za-z0-9_@./-]+)?$/.test(v) &&
	!v.split('/').includes('..');
const isKeyFile = (v: string) => isPath(v) && v.endsWith('.atKeys');
function isRootDomain(v: string): boolean {
	const m = /^(?:proxy:)?[A-Za-z0-9_.-]+(?::([0-9]{1,5}))?$/.exec(v);
	return !!m && (m[1] === undefined || (+m[1] >= 1 && +m[1] <= 65535));
}

/** What each option of the daemon takes. */
const OPTIONS: Record<string, (v: string) => boolean> = {
	'-k': isKeyFile,
	'--key-file': isKeyFile,
	'-p': isAtsign,
	'--policy-manager': isAtsign,
	'-S': (v) => /^[A-Za-z0-9_@.,:/="-]+$/.test(v),
	'--sshpublickey-permissions': (v) => /^[A-Za-z0-9_@.,:/="-]+$/.test(v),
	'--permit-open': (v) => PLAIN.test(v),
	'--ssh-algorithm': (v) => ['ssh-rsa', 'ssh-ed25519'].includes(v),
	'--ephemeral-permission': (v) => PLAIN.test(v),
	'--root-domain': isRootDomain,
	'--storage-path': isPath,
	...Object.fromEntries(
		Object.entries(RANGES).map(([key, [min, max]]) => [
			key,
			(v: string) => /^[0-9]{1,5}$/.test(v) && +v >= min && +v <= max,
		]),
	),
};

export function argsValid(value: string): boolean {
	if (!value) return true;
	if (value.length > 2048 || /[\r\n\0]/.test(value)) return false;
	const parts = value.trim().split(/\s+/);
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i]!;
		if (FLAGS.includes(part)) continue;
		const eq = part.startsWith('--') ? part.indexOf('=') : -1;
		const key = eq < 0 ? part : part.slice(0, eq);
		const v = eq < 0 ? parts[++i] : part.slice(eq + 1);
		if (!v || !Object.hasOwn(OPTIONS, key) || !OPTIONS[key]!(v)) return false;
	}
	return true;
}

const rule =
	(ok: (v: string) => boolean, key: string): Validator =>
	(v) =>
		v === '' || ok(v) ? null : key;

export const atsign = rule(isAtsign, 'csshnpd.invalid_atsign');
export const managers = rule(
	(v) => v.length <= 2048 && v.split(',').every(isAtsign),
	'csshnpd.invalid_managers',
);
export const device = rule((v) => /^[a-z][a-z0-9_-]{0,35}$/.test(v), 'csshnpd.invalid_device');
export const otp = rule((v) => /^[A-Za-z0-9]{6,64}$/.test(v), 'csshnpd.invalid_otp');
export const user = rule((v) => /^[a-z_][a-z0-9_-]{0,31}$/.test(v), 'csshnpd.invalid_user');
export const path = rule(isPath, 'csshnpd.invalid_path');
export const args = rule(argsValid, 'csshnpd.invalid_args');
