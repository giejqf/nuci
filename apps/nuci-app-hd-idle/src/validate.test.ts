// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect } from 'vitest';
import { disk, interval } from './validate';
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
});
