// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

/** "port", "addr:port" or "[v6addr]:port", as uhttpd's -p and -s take them. */
export const listener: Validator = (v) => {
	if (v === '') return null;
	const m = /^(?:([\d.]+):|\[([0-9A-Fa-f:.]+)\]:)?(\d{1,5})$/.exec(v);
	const ok =
		m &&
		!validators.port(m[3]!) &&
		!(m[1] && validators.ipv4(m[1])) &&
		!(m[2] && validators.ipv6(m[2]));
	return ok ? null : 'uhttpd.listener_invalid';
};

/** The init script builds "/C=…/ST=…/CN=…" from these; px5g also splits at commas. */
export const subjectPart: Validator = (v) =>
	/[/,;=+"\\<>\p{Cc}]/u.test(v) ? 'uhttpd.subject_invalid' : null;

export const country: Validator = (v) =>
	v === '' || /^[A-Z]{2}$/.test(v) ? null : 'uhttpd.country_invalid';

/** Also the certificate's DNS name (subjectAltName), which browsers check. */
export const commonName: Validator = (v) => (validators.hostname(v) ? 'uhttpd.cn_invalid' : null);
