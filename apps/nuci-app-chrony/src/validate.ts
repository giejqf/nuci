// SPDX-License-Identifier: Apache-2.0
//
// What the stock init script turns into chrony directives: one word per
// option, so a space or a line break would add a directive.
import { validators, type Validator } from '@nuci/ui';

/** Seconds, ppm …: a plain or scientific number of chrony's syntax. */
export const decimal =
	(max: number): Validator =>
	(v) =>
		v === '' ||
		(/^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(v) && Number(v) >= 0 && Number(v) <= max)
			? null
			: 'chrony.err_decimal';

const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

export const source: Validator = (v) => {
	if (v === '') return 'chrony.err_source';
	const ok = v.includes(':')
		? /^[0-9a-f:]+$/i.test(v) && validators.ipv6(v) === null
		: /^[0-9.]+$/.test(v)
			? validators.ipv4(v) === null
			: v.length <= 253 &&
				v
					.replace(/\.$/, '')
					.split('.')
					.every((p) => LABEL.test(p));
	return ok ? null : 'chrony.err_source';
};

/** 0: no limit, 1: a single sample, otherwise at least 4 for the regression. */
export const maxSamples: Validator = (v) =>
	v === '' || /^(0|1|[4-9]|[1-5][0-9]|6[0-4])$/.test(v) ? null : 'chrony.err_samples';

export const minSamples: Validator = validators.integer(4, 64);

export const certificates: Validator = (v) =>
	v === '' || (/^\/[A-Za-z0-9_./-]+$/.test(v) && !v.includes('..')) ? null : 'chrony.err_path';

/** Exponents of two: the longest interval must not be shorter than the shortest. */
export const longest =
	(shortest: () => string): Validator =>
	(v) =>
		Number(v || 10) < Number(shortest() || 6) ? 'chrony.err_longest' : null;
