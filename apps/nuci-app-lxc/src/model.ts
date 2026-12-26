// SPDX-License-Identifier: Apache-2.0
//
// What the lxc plugin accepts, checked before anything is sent or staged.

import type { Validator } from '@nuci/ui';
import type { Action, Image } from './api';

/** The router refuses larger configurations. */
const MAX_CONFIG = 8192;

/** Names of containers and the parts of an image name. */
export const validName = (v: string) => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/.test(v);

export const imagePart: Validator = (v) => (v === '' || validName(v) ? null : 'lxc.bad_name');

export const containerName =
	(taken: string[]): Validator =>
	(v) =>
		taken.includes(v) ? 'lxc.name_taken' : imagePart(v);

export const server: Validator = (v) =>
	v.length <= 255 &&
	/^[A-Za-z0-9][A-Za-z0-9.-]*(?::\d{1,5})?(?:\/[A-Za-z0-9_.-]+)*$/.test(v) &&
	!v.split('/').some((part) => part === '.' || part === '..')
		? null
		: 'lxc.bad_server';

export const threshold: Validator = (v) =>
	/^\d{5,10}$/.test(v) && Number(v) >= 50000 && Number(v) <= 2147483647
		? null
		: 'lxc.bad_threshold';

export const configText: Validator = (v) =>
	v.trim() === ''
		? 'validate.required'
		: new TextEncoder().encode(v).length > MAX_CONFIG
			? 'lxc.config_too_long'
			: null;

/** What can be done with a container in this state, besides editing and deleting it. */
export function actions(state: string): Action[] {
	if (state === 'STOPPED') return ['start'];
	if (state === 'RUNNING') return ['stop', 'reboot', 'freeze'];
	if (state === 'FROZEN') return ['unfreeze', 'stop'];
	return [];
}

export const imageKey = (i: Image) => `${i.distribution} ${i.release} ${i.variant}`;
