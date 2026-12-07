// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
	notifyFlagsOk,
	pathOk,
	validateCgiHost,
	validateDriver,
	validateListen,
	validateMonitorTarget,
	validateUser,
	type DriverDraft,
} from './validate';

const baseDriver: DriverDraft = {
	name: 'labups',
	driver: 'dummy-ups',
	port: 'lab.dev',
	desc: 'Lab UPS',
	mfr: '',
	model: '',
	serial: '',
	offdelay: '',
	ondelay: '',
	pollfreq: '',
	sdorder: '',
	sdtime: '',
	maxstartdelay: '',
	vendorid: '',
	productid: '',
	vendor: '',
	product: '',
	bus: '',
	community: '',
	snmp_version: '',
	snmp_retries: '',
	snmp_timeout: '',
	enable_usb_serial: false,
	ignorelb: false,
	interruptonly: false,
	interruptsize: '',
	maxreport: '',
	nolock: false,
	notransferoids: false,
	synchronous: false,
};

describe('nut validation', () => {
	it('validates notify flags, paths, drivers and duplicate names', () => {
		expect(notifyFlagsOk(['SYSLOG', 'EXEC'])).toBe(true);
		expect(notifyFlagsOk(['IGNORE'])).toBe(true);
		expect(notifyFlagsOk(['IGNORE', 'SYSLOG'])).toBe(false);
		expect(pathOk('/var/run/nut')).toBe(true);
		expect(pathOk('/etc/../shadow')).toBe(false);
		expect(validateDriver(baseDriver, [])).toBeNull();
		expect(validateDriver(baseDriver, ['labups'])).toBe('upsname_duplicate');
		expect(validateDriver({ ...baseDriver, vendorid: 'xyz' }, [])).toBe('vendorid');
		expect(validateDriver({ ...baseDriver, vendorid: '051d' }, [])).toBeNull();
	});

	it('validates users, listen addresses, monitor targets and CGI hosts', () => {
		expect(
			validateUser({
				username: 'monuser',
				password: 'secret',
				upsmon: 'master',
				actions: ['set'],
				instcmd: ['test.battery.start'],
			}),
		).toBeNull();
		expect(
			validateUser({
				username: 'bad user',
				password: 'secret',
				upsmon: 'master',
				actions: [],
				instcmd: [],
			}),
		).toBe('username');
		expect(validateListen({ address: '127.0.0.1', port: '3493' })).toBeNull();
		expect(validateListen({ address: 'not-an-ip', port: '3493' })).toBe('address');
		expect(
			validateMonitorTarget({
				role: 'master',
				upsname: 'labups',
				hostname: '127.0.0.1',
				port: '3493',
				powervalue: '1',
				username: 'monuser',
				password: 'secret',
			}),
		).toBeNull();
		expect(
			validateCgiHost({
				upsname: 'labups',
				hostname: '127.0.0.1',
				port: '3493',
				displayname: 'Lab UPS',
			}),
		).toBeNull();
		expect(
			validateCgiHost({
				upsname: 'labups',
				hostname: '127.0.0.1',
				port: '99999',
				displayname: 'Lab UPS',
			}),
		).toBe('port');
	});
});
