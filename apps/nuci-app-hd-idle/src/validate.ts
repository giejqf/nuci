// SPDX-License-Identifier: Apache-2.0
export const UNITS = ['seconds', 'minutes', 'hours', 'days'] as const;
type Unit = (typeof UNITS)[number];

const factors: Record<Unit, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86400 };
const known = (unit: string): unit is Unit => Object.hasOwn(factors, unit);

/** hd-idle keeps the delay as a signed 32-bit number of seconds. */
export function interval(value: string, unit: string): string | null {
	return !value ||
		(/^(0|[1-9][0-9]{0,9})$/.test(value) &&
			known(unit) &&
			Number(value) * factors[unit] <= 2147483647)
		? null
		: 'hdidle.invalid_interval';
}

/** hd-idle handles whole SCSI disks only. */
export function disk(value: string): string | null {
	return /^sd[a-z]+$/.test(value) && value.length <= 31 ? null : 'hdidle.invalid_disk';
}

/** "10 minutes" in the given language; empty for 0, which never stops the disk. */
export function formatDelay(value: string, unit: string, locale: string): string {
	if (value === '0') return '';
	if (interval(value, unit) || !known(unit)) return `${value} ${unit}`;
	return new Intl.NumberFormat(locale, {
		style: 'unit',
		unit: unit.slice(0, -1),
		unitDisplay: 'long',
	}).format(Number(value));
}

export const sectorBytes = (sectors: string): number => Number(BigInt(sectors) * 512n);

export interface Timer {
	id: string;
	disk: string;
	enabled: boolean;
}

/** What an entry does; hd-idle uses the last enabled entry of a disk. */
export function timerState(
	timers: Timer[],
	id: string,
	attached: string[] | undefined,
): 'off' | 'overridden' | 'missing' | 'active' {
	const timer = timers.find((x) => x.id === id);
	if (!timer?.enabled) return 'off';
	if (timers.findLast((x) => x.enabled && x.disk === timer.disk)?.id !== id) return 'overridden';
	return attached && !attached.includes(timer.disk) ? 'missing' : 'active';
}
