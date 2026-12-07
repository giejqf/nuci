// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { fields, valueOf, fieldOk, rowOf, validate, referenced, privateKey } from './validate';
const values = (group: string) =>
	Object.fromEntries(
		fields.filter((f) => f.group === group).map((f) => [f.key, valueOf(f, undefined)]),
	);
const profiles = () => [
	rowOf('rfconf0', 'rfconf', values('rfconf')),
	rowOf('rfconf1', 'rfconf', values('rfconf')),
	rowOf('std', 'rssitcomp', values('rssitcomp')),
];
it('shares 34 native settings with safe typed defaults and required auth endpoint', () => {
	expect(fields).toHaveLength(34);
	expect(validate('auth', 'auth', values('auth'), profiles())).toBe('addr');
	expect(
		validate('auth', 'auth', { ...values('auth'), addr: '10.0.2.2', port: '8998' }, profiles()),
	).toBeNull();
	expect(validate('sx130x', 'sx130x', values('sx130x'), profiles())).toBeNull();
});
it('validates endpoint/device/credential/radio values without interpreting commands', () => {
	const ok = (k: string, v: string) =>
		fieldOk(
			fields.find((f) => f.key === k)!,
			v,
		);
	expect(ok('addr', '[2001:db8::1]')).toBe(true);
	expect(ok('addr', 'host/path')).toBe(false);
	expect(ok('port', '65536')).toBe(false);
	expect(ok('devpath', '/dev/serial/by-id/gateway')).toBe(true);
	expect(ok('devpath', '/dev/../etc/shadow')).toBe(false);
	expect(ok('token', 'value\nInjected: header')).toBe(false);
	expect(ok('rssiOffset', 'NaN')).toBe(false);
	expect(ok('pwrIdx', '23')).toBe(false);
});
it('requires credentials according to native auth mode and keeps key data out of display metadata', () => {
	const v = { ...values('auth'), addr: 'localhost', port: '8998', mode: 'serverAndClient' };
	expect(validate('auth', 'auth', v, profiles())).toBe('trust');
	expect(validate('auth', 'auth', { ...v, trust: '/etc/ca.pem' }, profiles())).toBe('key');
	const key = '-----BEGIN PRIVATE KEY-----\nMAMCAQA=\n-----END PRIVATE KEY-----\n';
	expect(privateKey(key)).toBe(true);
	expect(privateKey(key.replace('END PRIVATE', 'END EC PRIVATE'))).toBe(false);
	expect(
		validate(
			'auth',
			'auth',
			{ ...v, key, trust: '/etc/ca.pem', crt: '/etc/client.pem' },
			profiles(),
		),
	).toBeNull();
});
it('guards stable references, native substring ambiguity and referenced profile deletion', () => {
	const rf = values('rfconf');
	expect(validate('rfconf01', 'rfconf', rf, profiles())).toBe('id');
	expect(validate('newradio', 'rfconf', { ...rf, useRssiTcomp: 'missing' }, profiles())).toBe(
		'useRssiTcomp',
	);
	expect(referenced('std', profiles())).toBe(true);
	expect(validate('gain', 'txlut', { ...values('txlut'), usedBy: 'missing' }, profiles())).toBe(
		'usedBy',
	);
});
it('enforces hardware gain-row limits per profile and recognizes native boolean/list forms', () => {
	const all = profiles();
	for (let i = 0; i < 16; i++)
		all.push(rowOf('gain' + i, 'txlut', { ...values('txlut'), usedBy: 'rfconf0' }));
	expect(validate('extra', 'txlut', { ...values('txlut'), usedBy: 'rfconf0' }, all)).toBe(
		'usedBy',
	);
	expect(
		valueOf(
			fields.find((f) => f.key === 'pps')!,
			'yes',
		),
	).toBe('1');
	expect(
		valueOf(
			fields.find((f) => f.key === 'usedBy')!,
			['rfconf0', 'rfconf1'],
		),
	).toBe('rfconf0\nrfconf1');
});
