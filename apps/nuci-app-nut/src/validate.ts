// SPDX-License-Identifier: Apache-2.0

export const NOTIFY_FLAGS = ['SYSLOG', 'EXEC', 'IGNORE'] as const;
export const SNMP_VERSIONS = ['', 'v1', 'v2c', 'v3'] as const;

export function hasControl(v: string): boolean {
	for (let i = 0; i < v.length; i++) {
		const c = v.charCodeAt(i);
		if (c < 0x20 || c === 0x7f) return true;
	}
	return false;
}

export function nameOk(v: string): boolean {
	return /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v);
}

export function uintOk(v: string, min = 0, max = 2147483647): boolean {
	if (!v) return true;
	if (!/^(0|[1-9][0-9]{0,9})$/.test(v)) return false;
	const n = Number(v);
	return n >= min && n <= max;
}

export function ipv4Ok(v: string): boolean {
	const parts = v.split('.');
	if (parts.length !== 4) return false;
	return parts.every((p) => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255);
}

export function ipv6Ok(v: string): boolean {
	if (!v.includes(':') || /[^0-9A-Fa-f:.]/.test(v)) return false;
	const halves = v.split('::');
	if (halves.length > 2) return false;
	const left = halves[0] ? halves[0].split(':') : [];
	const right = halves[1] ? halves[1].split(':') : [];
	const groups = [...left, ...right];
	if (groups.some((g) => !/^[0-9A-Fa-f]{1,4}$/.test(g))) return false;
	return halves.length === 2 ? groups.length < 8 : groups.length === 8;
}

export function ipOk(v: string): boolean {
	return ipv4Ok(v) || ipv6Ok(v);
}

export function hostOk(v: string): boolean {
	if (!v || v.length > 253) return false;
	if (ipOk(v)) return true;
	return /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/.test(v);
}

export function tokenOk(v: string, max = 128): boolean {
	if (!v) return true;
	return v.length <= max && !hasControl(v) && !/[\s"'`\\$;&|<>]/.test(v);
}

export function textOk(v: string, max = 256): boolean {
	if (!v) return true;
	return v.length <= max && !hasControl(v) && !v.includes('"');
}

export function pathOk(v: string): boolean {
	if (!v) return true;
	if (v.length > 255 || !v.startsWith('/') || hasControl(v)) return false;
	if (!/^\/[A-Za-z0-9_./+-]+$/.test(v)) return false;
	return !v.split('/').includes('..');
}

export function notifyFlagsOk(flags: string[]): boolean {
	if (flags.some((f) => !NOTIFY_FLAGS.includes(f as (typeof NOTIFY_FLAGS)[number]))) return false;
	if (flags.includes('IGNORE') && flags.length > 1) return false;
	return true;
}

export interface DriverDraft {
	name: string;
	driver: string;
	port: string;
	desc: string;
	mfr: string;
	model: string;
	serial: string;
	offdelay: string;
	ondelay: string;
	pollfreq: string;
	sdorder: string;
	sdtime: string;
	maxstartdelay: string;
	vendorid: string;
	productid: string;
	vendor: string;
	product: string;
	bus: string;
	community: string;
	snmp_version: string;
	snmp_retries: string;
	snmp_timeout: string;
	enable_usb_serial: boolean;
	ignorelb: boolean;
	interruptonly: boolean;
	interruptsize: string;
	maxreport: string;
	nolock: boolean;
	notransferoids: boolean;
	synchronous: boolean;
}

export function validateDriver(d: DriverDraft, existingNames: string[]): string | null {
	if (!nameOk(d.name)) return 'upsname';
	if (existingNames.includes(d.name)) return 'upsname_duplicate';
	if (!d.driver || !tokenOk(d.driver, 64)) return 'driver';
	if (!d.port || !tokenOk(d.port, 128)) return 'port';
	for (const k of ['desc', 'mfr', 'model', 'serial', 'vendor', 'product'] as const)
		if (!textOk(d[k], 128)) return k;
	for (const k of [
		'offdelay',
		'ondelay',
		'pollfreq',
		'sdorder',
		'sdtime',
		'maxstartdelay',
		'snmp_retries',
		'snmp_timeout',
		'interruptsize',
		'maxreport',
		'bus',
	] as const)
		if (!uintOk(d[k])) return k;
	if (d.vendorid && !/^[0-9A-Fa-f]{4}$/.test(d.vendorid)) return 'vendorid';
	if (d.productid && !/^[0-9A-Fa-f]{4}$/.test(d.productid)) return 'productid';
	if (!tokenOk(d.community, 128)) return 'community';
	if (!SNMP_VERSIONS.includes(d.snmp_version as (typeof SNMP_VERSIONS)[number]))
		return 'snmp_version';
	return null;
}

export interface UserDraft {
	username: string;
	password: string;
	upsmon: 'master' | 'slave';
	actions: string[];
	instcmd: string[];
}

export function validateUser(d: UserDraft): string | null {
	if (!d.username || !tokenOk(d.username, 64)) return 'username';
	if (!d.password || d.password.length > 128 || hasControl(d.password)) return 'password';
	if (d.upsmon !== 'master' && d.upsmon !== 'slave') return 'role';
	if (d.instcmd.some((cmd) => !tokenOk(cmd, 64))) return 'instcmd';
	return null;
}

export interface ListenDraft {
	address: string;
	port: string;
}

export function validateListen(d: ListenDraft): string | null {
	if (!ipOk(d.address)) return 'address';
	if (d.port && !uintOk(d.port, 1, 65535)) return 'port';
	return null;
}

export interface MonitorTargetDraft {
	role: 'master' | 'slave';
	upsname: string;
	hostname: string;
	port: string;
	powervalue: string;
	username: string;
	password: string;
}

export function validateMonitorTarget(d: MonitorTargetDraft): string | null {
	if (!d.upsname || !tokenOk(d.upsname, 64)) return 'upsname';
	if (!hostOk(d.hostname)) return 'hostname';
	if (d.port && !uintOk(d.port, 1, 65535)) return 'port';
	if (!d.powervalue || !uintOk(d.powervalue, 0, 1000)) return 'powervalue';
	if (!d.username || !tokenOk(d.username, 64)) return 'username';
	if (!d.password || d.password.length > 128 || hasControl(d.password)) return 'password';
	return null;
}

export interface CgiHostDraft {
	upsname: string;
	hostname: string;
	port: string;
	displayname: string;
}

export function validateCgiHost(d: CgiHostDraft): string | null {
	if (!d.upsname || !tokenOk(d.upsname, 64)) return 'upsname';
	if (!hostOk(d.hostname)) return 'hostname';
	if (d.port && !uintOk(d.port, 1, 65535)) return 'port';
	if (!d.displayname || !textOk(d.displayname, 128)) return 'displayname';
	return null;
}
