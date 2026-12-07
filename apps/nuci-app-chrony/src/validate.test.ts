// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate, hostOk, nameOk } from './validate';
describe('Chrony local drafts', () => {
	it('accepts native source bounds and rejects directive injection and invalid addresses', () => {
		expect(
			validate(
				'server',
				{ hostname: '127.0.0.1', port: '43123', minpoll: '0', maxpoll: '0', iburst: '1' },
				'local',
			),
		).toBeNull();
		for (const v of ['pool.ntp.org', '2001:db8::1', 'ntp.example.'])
			expect(hostOk(v)).toBe(true);
		for (const v of [
			'bad server',
			'ntp;reboot',
			'999.0.0.1',
			'a..b',
			'-bad.example',
			'foo.-bar',
			'::ffff:127.0.0.1',
		])
			expect(hostOk(v)).toBe(false);
		expect(nameOk('../pool')).toBe(false);
		expect(
			validate('server', { hostname: 'ntp.example', minpoll: '12', maxpoll: '6' }, 'local'),
		).toBe('maxpoll');
		expect(validate('server', { hostname: 'ntp.example', port: '0' }, 'local')).toBe('port');
		expect(validate('pool', { hostname: 'pool.ntp.org', maxsources: '4' }, 'pool')).toBeNull();
		expect(validate('pool', { hostname: 'pool.ntp.org', maxsources: '4' }, 'other')).toBe(
			'maxsources',
		);
	});
	it('requires paired clock controls and safe certificate paths and interface names', () => {
		expect(validate('makestep', { threshold: '1.0', limit: '-1' }, 'makestep')).toBeNull();
		expect(validate('makestep', { threshold: '1.0' }, 'makestep')).toBe('limit');
		expect(validate('smoothtime', { maxppm: '400' }, 'smooth')).toBe('maxwander');
		expect(validate('systemclock', { precision: '8e-6' }, 'clock')).toBeNull();
		expect(validate('nts', { trustedcerts: '/etc/chrony/trusted.pem' }, 'nts')).toBeNull();
		expect(validate('nts', { trustedcerts: '/etc/../root/key' }, 'nts')).toBe('trustedcerts');
		expect(validate('allow', { interface: 'lan loopback' }, 'allow')).toBeNull();
		expect(validate('allow', { interface: 'lan; reboot' }, 'allow')).toBe('interface');
	});
});
