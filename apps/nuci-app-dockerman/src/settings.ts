// SPDX-License-Identifier: Apache-2.0
import type { Validator } from '@nuci/ui';

const rule =
	(regex: RegExp, message: string): Validator =>
	(v) =>
		v === '' || regex.test(v) ? null : message;

export const absolutePath = rule(/^\/(?!.*(\/|^)\.\.(\/|$)).*$/, 'dockerman.invalid.path');
export const mirrorUrl = rule(
	/^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/\S*)?$/,
	'dockerman.invalid.mirror',
);
export const proxyUrl = rule(/^(https?|socks5h?):\/\/[^\s/]+\/?$/, 'dockerman.invalid.proxy');
export const listener = rule(
	/^(unix:\/\/\/\S+|tcp:\/\/\S+:\d{1,5}|fd:\/\/\S*)$/,
	'dockerman.invalid.listener',
);
export const psFlags = rule(/^[A-Za-z0-9_, -]{1,128}$/, 'dockerman.invalid.ps_flags');
export const deviceName = rule(/^[A-Za-z0-9_.@-]{1,15}$/, 'dockerman.invalid.device');
export const noSpaces = rule(/^\S+$/, 'dockerman.invalid.spaces');

export const API_VERSIONS = Array.from({ length: 16 }, (_, i) => `1.${55 - i}`);
export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'fatal'];
export const LOG_DRIVERS = ['json-file', 'local', 'syslog', 'fluentd', 'gelf', 'none'];
export const STORAGE_DRIVERS = ['overlay2', 'fuse-overlayfs', 'btrfs', 'zfs', 'vfs'];
