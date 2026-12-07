// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { actions, parseImages, validName, validServer, validThreshold } from './model';

it('only offers actions valid for the native state', () => {
	expect(actions('FROZEN')).toEqual(['unfreeze', 'stop']);
	expect(actions('STOPPING')).toEqual([]);
	expect(actions('STOPPED')).toEqual(['start', 'destroy']);
});

it('parses and deduplicates native catalog rows without including headers or invalid entries', () => {
	expect(
		parseImages(
			'Downloading the image index\nDIST RELEASE ARCH VARIANT BUILD\nalpine 3.22 arm64 default 20261128_13:01\nalpine;3.22;arm64;default;20261128\n---',
		),
	).toEqual([{ distribution: 'alpine', release: '3.22', variant: 'default' }]);
});

it('keeps router settings and container names within native bounds', () => {
	expect(validName('../wrong')).toBe(false);
	expect(validServer('repo.turris.cz/lxc')).toBe(true);
	expect(validServer('repo.example/../images')).toBe(false);
	expect(validThreshold('49999')).toBe(false);
	expect(validThreshold('50000')).toBe(true);
});
