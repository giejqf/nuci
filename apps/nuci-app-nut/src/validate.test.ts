// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	driverKind,
	host,
	notifyFlags,
	path,
	plainWord,
	quote,
	remoteHost,
	text,
	unquote,
	upsName,
	upsRef,
	usbId,
} from './validate';

const accepts = (check: (v: string) => string | null, ...values: string[]) => {
	for (const v of values) expect(check(v), v).toBeNull();
};
const rejects = (check: (v: string) => string | null, ...values: string[]) => {
	for (const v of values) expect(check(v), v).not.toBeNull();
};

describe('NUT validation', () => {
	it('checks UPS names and references', () => {
		accepts(upsName, 'rack_ups', 'UPS1');
		rejects(upsName, '', '1ups', 'rack-ups', 'upsd', 'driver_global', 'a'.repeat(65));
		accepts(upsRef, 'rack-ups.2');
		rejects(upsRef, 'a@b', 'a b', '-a');
	});

	it('refuses words and texts that NUT would cut or drop', () => {
		accepts(plainWord, 'p$4!%&;,:', "p'4", '/dev/ttyUSB0', 'auto');
		rejects(plainWord, 'two words', 'p=4', '#p4', 'p"4', 'p\\4', 'päss', 'a\nb');
		accepts(text, '', 'Rack, 2nd floor (left)', 'a = b; c');
		rejects(text, 'Rack #3', 'say "hi"', 'Käfer', 'a\nb', 'x'.repeat(129));
	});

	it('quotes texts with spaces, and only those', () => {
		expect(quote('Rack UPS')).toBe('"Rack UPS"');
		expect(quote('Rack')).toBe('Rack');
		for (const v of ['', 'Rack', 'Rack UPS ']) expect(unquote(quote(v))).toBe(v);
	});

	it('checks hosts, with brackets around remote IPv6 addresses', () => {
		accepts(host, '::1', '0.0.0.0', 'nas.lan');
		accepts(remoteHost, 'localhost', '192.168.1.5', '[2001:db8::1]');
		rejects(remoteHost, '2001:db8::1', '[nope', 'a b', 'nas:3493');
	});

	it('checks paths, USB ids and notification flags', () => {
		accepts(path, '', '/etc/nut/ca.pem');
		rejects(path, 'ca.pem', '/etc/../shadow', '/a b', '/tmp/$(id)', '/tmp/');
		accepts(usbId, '', '051d');
		rejects(usbId, '51d', '0x51', 'zzzz');
		expect(notifyFlags(['SYSLOG', 'EXEC'])).toBeNull();
		expect(notifyFlags(['IGNORE'])).toBeNull();
		expect(notifyFlags(['SYSLOG', 'IGNORE'])).not.toBeNull();
	});

	it('knows which settings a driver has', () => {
		expect(driverKind('usbhid-ups')).toEqual({ usb: true, snmp: false });
		expect(driverKind('nutdrv_qx').usb).toBe(true);
		expect(driverKind('snmp-ups')).toEqual({ usb: false, snmp: true });
		expect(driverKind('dummy-ups')).toEqual({ usb: false, snmp: false });
	});
});
