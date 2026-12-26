// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';

const HEX_KEY = /^0x([0-9a-f]{2})+$/i;
const BASE64_KEY = /^0s([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * The init script writes the key into swanctl.conf without quotes, where these
 * characters would cut it short. "0x" and "0s" introduce hex and Base64.
 */
export function presharedKey(v: string): string | null {
	if (!/^[!-~]*$/.test(v) || /[#{}"\\]/.test(v)) return 'app.strongswan.err_key';
	if (/^0x/i.test(v) && !HEX_KEY.test(v)) return 'app.strongswan.err_key_hex';
	if (/^0s/.test(v) && !BASE64_KEY.test(v)) return 'app.strongswan.err_key_base64';
	return null;
}

/** An IKE identity: a name, address, e-mail address or distinguished name. */
export const identity = (v: string) =>
	// eslint-disable-next-line no-control-regex
	/[\0-\x1f\x7f#{}"\\]/.test(v) || v !== v.trim() ? 'app.strongswan.err_identity' : null;

export const gateway = (v: string) =>
	['any', '%any'].includes(v) || validators.ipv4(v) === null || validators.ipv6(v) === null
		? null
		: validators.hostname(v) && 'app.strongswan.err_gateway';

export const duration = (v: string) =>
	v === '' || /^\d{1,7}[smhd]$/.test(v) ? null : 'app.strongswan.err_duration';

/** Certificates and keys are looked up by name in their directory below /etc/swanctl. */
export const fileName = (v: string) =>
	v === '' || /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(v) ? null : 'app.strongswan.err_file';

export const attempts = (v: string) =>
	v === '%forever' ? null : validators.integer(1, 1000)(v) && 'app.strongswan.err_attempts';

export const interfaceId = (v: string) =>
	v === '' || /^(%unique(-dir)?|0x[0-9a-f]{1,8})$/i.test(v)
		? null
		: validators.integer(0, 4_294_967_295)(v);

/** A program that runs when a tunnel comes up or goes down. */
export const script = (v: string) =>
	v === '' || (/^\/[A-Za-z0-9_./-]+$/.test(v) && !v.split('/').includes('..'))
		? null
		: 'app.strongswan.err_script';
