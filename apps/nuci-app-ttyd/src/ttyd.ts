// SPDX-License-Identifier: Apache-2.0
import { validators, type Validator } from '@nuci/ui';

export const DEFAULT_PORT = '7681';

export interface Target {
	/** Undefined when there is nothing to open; `reason` says why. */
	url?: string;
	/** The page can show it in a frame. */
	embed: boolean;
	reason?: 'random_port' | 'socket' | 'invalid_url' | 'mixed';
}

/** Where the browser reaches an instance, given the address of this page. */
export function terminalTarget(
	page: { protocol: string; hostname: string },
	o: { port?: string; interface?: string; ssl?: boolean; override?: string },
): Target {
	let url = o.override?.trim() ?? '';
	if (url) {
		if (urlOverride(url)) return { embed: false, reason: 'invalid_url' };
	} else if (o.interface?.startsWith('/')) return { embed: false, reason: 'socket' };
	else if (o.port === '0') return { embed: false, reason: 'random_port' };
	else url = `${o.ssl ? 'https' : 'http'}://${page.hostname}:${o.port || DEFAULT_PORT}`;
	// Browsers block plain HTTP frames inside a page that came over HTTPS.
	return page.protocol === 'https:' && url.startsWith('http:')
		? { url, embed: false, reason: 'mixed' }
		: { url, embed: true };
}

export const urlOverride: Validator = (v) =>
	v === '' || /^https?:\/\/[^\s/]+\S*$/.test(v) ? null : 'app.ttyd.url_invalid';

// ttyd first reads the whole line for its own options. When the last word is one of them
// that needs a value ("htop -t"), it finds no program and exits; "--" ends its options.
const NEEDS_VALUE = 'pUicHugswtTmIbPCKAd';
const OPEN_OPTION = new RegExp(`^-[^-${NEEDS_VALUE}]*[${NEEDS_VALUE}]$`);

export const command: Validator = (v) => {
	const words = v.trim().split(/\s+/);
	const last = words.pop()!;
	return words.length && !words.includes('--') && OPEN_OPTION.test(last)
		? 'app.ttyd.command_open'
		: null;
};

/** A network (@lan), a device (br-lan) or a UNIX socket; the init script splits at spaces. */
export const bindTo: Validator = (v) =>
	v === '' || /^(@?[A-Za-z0-9_.-]+|\/[^\s*?[]+)$/.test(v) ? null : 'app.ttyd.interface_invalid';

export const credential: Validator = (v) =>
	v === '' || /^[^\s:*?[]+:[^\s*?[]+$/.test(v) ? null : 'app.ttyd.credential_invalid';

export const file: Validator = (v) =>
	v === '' || /^\/[^\s*?[]+$/.test(v) ? null : 'app.ttyd.file_invalid';

export const clientOption: Validator = (v) =>
	/^[A-Za-z]+=\S+$/.test(v) ? null : 'app.ttyd.client_option_invalid';

/** 0 lets the system choose one at every start. */
export const port = validators.integer(0, 65535);
