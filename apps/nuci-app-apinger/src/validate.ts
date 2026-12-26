// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

const ALARMS = ['down', 'delay', 'loss'];

export const sectionName: Validator = (v) =>
	/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(v) ? null : 'apinger.invalid_name';

/** The start script defines alarms with these names itself. */
export const alarmName: Validator = (v) =>
	ALARMS.includes(v) ? 'apinger.reserved_name' : sectionName(v);

/** The upper threshold: `low` is the value of the lower one. */
export const above =
	(low: string): Validator =>
	(v) =>
		v !== '' && low !== '' && Number(v) <= Number(low) ? 'apinger.invalid_threshold' : null;

/** `address`: only literals, apinger does not look up names. */
export const address = validators.ipaddr;

/** apinger 2015.04.09 crashes when two targets of one process have the same address. */
export const unusedAddress =
	(id: string, targets: { [option: string]: unknown }[]): Validator =>
	(v) => {
		const via = (t: { [option: string]: unknown }) => t.interface || 'wan';
		const own = targets.find((t) => t['.name'] === id);
		const taken = targets.some(
			(t) =>
				t !== own &&
				(!own || via(t) === via(own)) &&
				String(t.address ?? '').toLowerCase() === v.toLowerCase(),
		);
		return v !== '' && taken ? 'apinger.duplicate_address' : null;
	};
