// SPDX-License-Identifier: Apache-2.0
import { validators } from '@nuci/ui';
export type Kind = 'interface' | 'target' | 'alarm_down' | 'alarm_delay' | 'alarm_loss';
export const kinds: Kind[] = ['interface', 'target', 'alarm_down', 'alarm_delay', 'alarm_loss'];
export const nameOk = (v: string) => /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(v);
export const addressOk = (v: string) =>
	!!v && (validators.ipv4(v) === null || validators.ipv6(v) === null);
const integer = (v: string, lo: number, hi: number) =>
	/^\d+$/.test(v) && Number(v) >= lo && Number(v) <= hi;
export function validate(
	kind: Kind,
	name: string,
	v: Record<string, string>,
	interfaces: string[],
	alarms: Record<string, string[]>,
): string | null {
	if (!nameOk(name)) return 'apinger.invalid_name';
	const optional = (k: string, lo: number, hi: number) => !v[k] || integer(v[k]!, lo, hi);
	if (kind === 'interface') {
		if (!interfaces.includes(name)) return 'apinger.invalid_interface';
		if (!optional('status_interval', 1, 3600) || !optional('rrd_interval', 1, 3600))
			return 'apinger.invalid_interval';
	} else if (kind === 'target') {
		if (!interfaces.includes(v.interface ?? 'wan')) return 'apinger.invalid_interface';
		if (!addressOk(v.address ?? '')) return 'apinger.invalid_address';
		if (!optional('probe_interval', 1, 86400)) return 'apinger.invalid_interval';
		for (const k of ['avg_delay_samples', 'avg_loss_samples', 'avg_loss_delay_samples'])
			if (!optional(k, 1, 10000)) return 'apinger.invalid_samples';
		for (const k of ['alarm_down', 'alarm_delay', 'alarm_loss'])
			if (v[k] && !alarms[k]?.includes(v[k]!)) return 'apinger.invalid_alarm';
	} else {
		if (['down', 'delay', 'loss'].includes(name)) return 'apinger.reserved_name';
		if (kind === 'alarm_down' && !integer(v.time || '5', 1, 86400))
			return 'apinger.invalid_interval';
		if (
			kind === 'alarm_delay' &&
			(!integer(v.delay_low ?? '', 0, 600000) ||
				!integer(v.delay_high ?? '', 1, 600000) ||
				Number(v.delay_low) >= Number(v.delay_high))
		)
			return 'apinger.invalid_threshold';
		if (
			kind === 'alarm_loss' &&
			(!integer(v.percent_low ?? '', 0, 99) ||
				!integer(v.percent_high ?? '', 1, 100) ||
				Number(v.percent_low) >= Number(v.percent_high))
		)
			return 'apinger.invalid_threshold';
	}
	return null;
}
export const fields: Record<Kind, string[]> = {
	interface: ['enabled', 'debug', 'status_interval', 'rrd_interval'],
	target: [
		'interface',
		'address',
		'probe_interval',
		'avg_delay_samples',
		'avg_loss_samples',
		'avg_loss_delay_samples',
		'rrd',
		'alarm_down',
		'alarm_delay',
		'alarm_loss',
	],
	alarm_down: ['time'],
	alarm_delay: ['delay_low', 'delay_high'],
	alarm_loss: ['percent_low', 'percent_high'],
};
