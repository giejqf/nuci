// SPDX-License-Identifier: Apache-2.0
//
// minidlna's media_dir entries: "/path" (everything) or the kinds in front of
// the path: "A,/path" (audio), "V," (video), "P," (pictures), "AV," (both) …

import { validators, type Validator } from '@nuci/ui';

export type Kind = 'A' | 'V' | 'P';
export const KINDS: Kind[] = ['A', 'V', 'P'];

export interface Folder {
	/** In the order of KINDS; empty means everything. */
	kinds: Kind[];
	path: string;
}

export function parseFolder(entry: string): Folder {
	const m = /^([AVP]+),(.*)$/.exec(entry);
	return { kinds: m ? KINDS.filter((k) => m[1]!.includes(k)) : [], path: m ? m[2]! : entry };
}

export const folderEntry = (f: Folder): string =>
	f.kinds.length === 0 || f.kinds.length === KINDS.length
		? f.path
		: `${f.kinds.join('')},${f.path}`;

/** Spaces are fine inside a path; around it minidlna drops them. */
export const folderPath: Validator = (v) =>
	v === '' || (/^\/[^\p{Cc}]*$/u.test(v) && v.trim() === v) ? null : 'dlna.path_invalid';

export const devices: Validator = (v) =>
	v === '' || /^[A-Za-z0-9_.@-]+(,[A-Za-z0-9_.@-]+)*$/.test(v) ? null : 'dlna.iface_invalid';

/** The init script writes these as they are, without a default of its own. */
export const requiredDevices = validators.all(validators.required, devices);
export const requiredPort = validators.all(validators.required, validators.port);
