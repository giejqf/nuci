// SPDX-License-Identifier: Apache-2.0
import type { Action, Image } from './api';

export const validName = (s: string) => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/.test(s);
export const validServer = (s: string) =>
	s.length <= 255 &&
	/^[A-Za-z0-9][A-Za-z0-9.-]*(?::[0-9]{1,5})?(?:\/[A-Za-z0-9_.-]+)*$/.test(s) &&
	!s.split('/').some((part) => part === '.' || part === '..');
export const validThreshold = (s: string) =>
	/^\d{5,10}$/.test(s) && +s >= 50000 && +s <= 2147483647;

export function actions(state: string): Action[] {
	if (state === 'STOPPED') return ['start', 'destroy'];
	if (state === 'RUNNING') return ['stop', 'reboot', 'freeze'];
	if (state === 'FROZEN') return ['unfreeze', 'stop'];
	return [];
}

export function parseImages(output: string): Image[] {
	const images = new Map<string, Image>();
	for (const line of output.split('\n')) {
		const cols = line.trim().split(/[;\s]+/);
		if (
			cols.length < 5 ||
			!/^\d{8}(?:_\d{2}:\d{2})?$/.test(cols[4]!) ||
			!cols.slice(0, 4).every(validName) ||
			/^(dist|distribution)$/i.test(cols[0]!)
		)
			continue;
		const [distribution, release, , variant] = cols;
		if (!distribution || !release || !variant) continue;
		const image = { distribution, release, variant };
		images.set([distribution, release, variant].join('/'), image);
	}
	return [...images.values()];
}
