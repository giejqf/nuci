// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';

/** The init script splits its command line at spaces and expands wildcards. */
export const word: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_.:@/+=,-]{1,64}$/.test(v) ? null : 'app.pppoe.err.word';

export const optionsFile: Validator = (v) =>
	v === '' || (/^\/[A-Za-z0-9_./-]+$/.test(v) && !v.split('/').includes('..'))
		? null
		: 'app.pppoe.err.path';
