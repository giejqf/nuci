// SPDX-License-Identifier: Apache-2.0
// collectd's init script prints option values inside double quotes, unescaped.
import { validators, type Validator } from '@nuci/ui';

const isControl = (c: string) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127;

export const deviceName: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_.:@+-]{1,64}$/.test(v) ? null : 'statistics.name_invalid';

export const absolutePath: Validator = (v) =>
	v === '' || (/^\/[^"\\]*$/.test(v) && ![...v].some(isControl))
		? null
		: 'statistics.path_invalid';

/** nuci.statistics reads only plain paths, so a data directory has to be one. */
export const dataDir: Validator = (v) =>
	/^\/[A-Za-z0-9_./-]*$/.test(v) && !v.includes('..') ? null : 'statistics.datadir_invalid';

export const hostOrAddress: Validator = (v) =>
	v === '' ||
	!validators.ipaddr(v) ||
	(/^[A-Za-z0-9.-]{1,253}$/.test(v) && !validators.hostname(v))
		? null
		: 'statistics.host_invalid';
