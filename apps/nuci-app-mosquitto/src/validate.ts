// SPDX-License-Identifier: Apache-2.0
//
// The rules of rpcd/lib/nuci/app/mosquitto.uc, for fast feedback in the form.
import { validators, type Validator } from '@nuci/ui';

export const LOG_DESTS = ['stderr', 'stdout', 'syslog', 'topic', 'none'];
export const TLS_VERSIONS = ['tlsv1.1', 'tlsv1.2', 'tlsv1.3'];
export const START_TYPES = ['automatic', 'lazy', 'once'];

const hasControl = (v: string) => /\p{Cc}/u.test(v);
const optional =
	(rule: Validator): Validator =>
	(v) =>
		v === '' ? null : rule(v);

export const count = validators.integer(0, 2147483647);

export const token = optional((v) =>
	v.length <= 128 && !hasControl(v) && !/[\s"'`\\$;&|<>]/.test(v) ? null : 'mosquitto.err_token',
);

export const password = optional((v) =>
	v.length <= 256 && !hasControl(v) ? null : 'mosquitto.err_password',
);

export const path = optional((v) =>
	v.length <= 255 && /^\/[A-Za-z0-9_./+-]*$/.test(v) && !v.split('/').includes('..')
		? null
		: 'mosquitto.err_path',
);

/** mosquitto appends the file name directly to the directory. */
export const directory = optional((v) =>
	path(v) === null && v.endsWith('/') ? null : 'mosquitto.err_location',
);

export const filename = optional((v) =>
	/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(v) ? null : 'mosquitto.err_filename',
);

export const duration = optional((v) =>
	/^[1-9][0-9]{0,5}[hdwmy]$/.test(v) ? null : 'mosquitto.err_duration',
);

export const host = optional((v) =>
	validators.ipaddr(v) === null || /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(v)
		? null
		: 'mosquitto.err_host',
);

/** host, host:port, IPv6 or [IPv6]:port. */
export const address: Validator = (v) => {
	const m = /^(?:\[([^\]]+)\]|([^:]+))(?::([0-9]+))?$/.exec(v);
	const [, v6, name, port] = m ?? [];
	const known = v6 ? validators.ipv6(v6) : host(name ?? v);
	const portOk = port === undefined || (port !== '' && validators.port(port) === null);
	return v !== '' && known === null && portOk ? null : 'mosquitto.err_address';
};

/** "pattern [in|out|both [qos [local-prefix remote-prefix]]]" */
export const topic: Validator = (v) => {
	const [pattern, direction = 'out', qos = '0', ...prefixes] = v.trim().split(/\s+/);
	return pattern &&
		v.length <= 256 &&
		!hasControl(v) &&
		['in', 'out', 'both'].includes(direction) &&
		['0', '1', '2'].includes(qos) &&
		prefixes.length <= 2
		? null
		: 'mosquitto.err_topic';
};

export const ciphers = optional((v) =>
	/^[A-Za-z0-9_.:@!+-]{1,256}$/.test(v) ? null : 'mosquitto.err_token',
);

export const psk = optional((v) =>
	v.length % 2 === 0 && /^[0-9A-Fa-f]{2,512}$/.test(v) ? null : 'mosquitto.err_psk',
);

/** The name of a bridge: mosquitto refuses a second one of the same name. */
export const connection =
	(others: string[]): Validator =>
	(v) => {
		if (!/^[A-Za-z0-9_.-]{1,64}$/.test(v)) return 'mosquitto.err_connection';
		return others.includes(v) ? 'mosquitto.duplicate_connection' : null;
	};

/** What a bridge still needs although every single field is fine. */
export function incomplete(topics: string[], identity: string, key: string): string | null {
	if (!topics.length) return 'mosquitto.err_no_topic';
	if (!identity !== !key) return 'mosquitto.err_psk_pair';
	return null;
}
