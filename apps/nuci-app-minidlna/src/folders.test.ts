// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { folderEntry, folderPath, parseFolder, requiredDevices, requiredPort } from './folders';

describe('minidlna settings', () => {
	it('keeps every combination of kinds', () => {
		for (const v of ['/mnt', 'A,/mnt/music', 'AV,/mnt/My Films', 'VP,/srv/a,b'])
			expect(folderEntry(parseFolder(v)), v).toBe(v);
		expect(parseFolder('PV,/x').kinds).toEqual(['V', 'P']);
		expect(folderEntry({ kinds: ['A', 'V', 'P'], path: '/x' })).toBe('/x');
	});

	it('accepts paths with spaces, not relative ones', () => {
		for (const v of ['/mnt/My Music', '/', '/mnt/Fotos & Filme'])
			expect(folderPath(v), v).toBeNull();
		for (const v of ['mnt', '/mnt ', '/a\nb'])
			expect(folderPath(v), v).toBe('dlna.path_invalid');
	});

	it('wants the options the init script needs', () => {
		expect(requiredDevices('')).toBe('validate.required');
		expect(requiredDevices('br-lan,wlan0.1')).toBeNull();
		expect(requiredDevices('br-lan, eth1')).toBe('dlna.iface_invalid');
		expect(requiredPort('')).toBe('validate.required');
		expect(requiredPort('8200')).toBeNull();
	});
});
