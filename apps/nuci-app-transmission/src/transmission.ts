// SPDX-License-Identifier: Apache-2.0
//
// The stock init script writes text options between double quotes into
// settings.json without escaping them: a quote or a backslash breaks the
// file and Transmission starts with its built-in defaults instead.

import { validators, type Validator } from '@nuci/ui';

// eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
const UNSAFE = /["\\\u0000-\u001f\u007f]/;

export const text: Validator = (v) => (UNSAFE.test(v) ? 'app.transmission.err_text' : null);

/** An absolute directory, or nothing. */
export const directory: Validator = (v) =>
	v === '' || (v.startsWith('/') && !UNSAFE.test(v) && !v.split('/').includes('..'))
		? null
		: 'app.transmission.err_path';

export const url: Validator = (v) =>
	v === '' || (/^https?:\/\/[^\s"\\]+$/.test(v) && URL.canParse(v))
		? null
		: 'app.transmission.err_url';

/** Path of the web interface: "/" or "/name/". */
export const webPath: Validator = (v) =>
	v === '' || /^\/([A-Za-z0-9._~-]+\/)*$/.test(v) ? null : 'app.transmission.err_web_path';

export const ratio: Validator = (v) =>
	v === '' || /^[0-9]{1,6}(\.[0-9]{1,4})?$/.test(v) ? null : 'app.transmission.err_ratio';

export const count: Validator = validators.integer(0, 1_000_000);

/** Comma-separated addresses or names, `*` as a wildcard. */
export const whitelist: Validator = (v) =>
	v === '' || /^[A-Za-z0-9.:*_-]+(\s*,\s*[A-Za-z0-9.:*_-]+)*$/.test(v)
		? null
		: 'app.transmission.err_whitelist';
