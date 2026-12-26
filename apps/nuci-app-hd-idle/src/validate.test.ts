// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { disk, formatDelay, interval, sectorBytes, timerState } from './validate';
describe('hd-idle fields', () => {
	it('restricts names to native whole SCSI disks', () => {
		for (const name of ['sda', 'sdz', 'sdaa']) expect(disk(name)).toBeNull();
		for (const name of ['sda1', 'vda', 'nvme0n1', '/dev/sda', 'sda*'])
			expect(disk(name)).not.toBeNull();
	});
	it('validates native integer conversion and all units without overflow', () => {
		expect(interval('0', 'days')).toBeNull();
		expect(interval('24855', 'days')).toBeNull();
		for (const pair of [
			['24856', 'days'],
			['2147483648', 'seconds'],
			['008', 'minutes'],
			['-1', 'hours'],
			['2', 'constructor'],
		])
			expect(interval(pair[0]!, pair[1]!)).not.toBeNull();
	});
	it('writes delays in the language of the page', () => {
		expect(formatDelay('10', 'minutes', 'en')).toBe('10 minutes');
		expect(formatDelay('1', 'hours', 'de')).toBe('1 Stunde');
		expect(formatDelay('0', 'days', 'en')).toBe('');
		expect(formatDelay('x', 'weeks', 'en')).toBe('x weeks');
		expect(sectorBytes('32768')).toBe(16 * 1024 * 1024);
	});
	it('counts the last enabled entry of a disk', () => {
		const timers = [
			{ id: 'a', disk: 'sda', enabled: true },
			{ id: 'b', disk: 'sda', enabled: true },
			{ id: 'c', disk: 'sda', enabled: false },
			{ id: 'd', disk: 'sdb', enabled: true },
		];
		expect(timers.map((x) => timerState(timers, x.id, ['sda']))).toEqual([
			'overridden',
			'active',
			'off',
			'missing',
		]);
		expect(timerState(timers, 'd', undefined)).toBe('active');
	});
});
