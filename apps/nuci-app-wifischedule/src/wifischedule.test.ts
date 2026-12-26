// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { endsNextDay, mac, modules, readDays, time } from './wifischedule';

const section = { '.name': 'Work', '.type': 'entry', '.anonymous': false };

describe('wifischedule helpers', () => {
	it('accepts only the HH:MM form the script can cut into a cron entry', () => {
		for (const v of ['06:00', '00:00', '23:59']) expect(time(v)).toBeNull();
		for (const v of ['', '6:00', '24:00', '12:60', '12:00 ', '12:00\n', 'bad'])
			expect(time(v)).not.toBeNull();
	});

	it('reads weekdays stored as text or as a list', () => {
		expect(readDays({ ...section, daysofweek: 'Monday  Friday' })).toEqual([
			'Monday',
			'Friday',
		]);
		expect(readDays({ ...section, daysofweek: ['Sunday'] })).toEqual(['Sunday']);
		expect(readDays(section)).toEqual([]);
	});

	it('checks addresses and module names', () => {
		expect(mac('00:11:22:aa:BB:cc')).toBeNull();
		expect(mac('00:11:22:aa:BB')).not.toBeNull();
		expect(modules('mt7915e mt76 mac80211')).toBeNull();
		expect(modules('mt76; reboot')).not.toBeNull();
		expect(modules('mt76  mac80211')).not.toBeNull();
	});

	it('notices when Wi-Fi goes off before it comes on', () => {
		expect(endsNextDay('18:00', '02:00')).toBe(true);
		expect(endsNextDay('06:00', '22:00')).toBe(false);
		expect(endsNextDay('00:00', '00:00')).toBe(false);
		expect(endsNextDay('18:00', '2')).toBe(false);
	});
});
