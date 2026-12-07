// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate, addressOk, nameOk } from './validate';
const alarms = { alarm_down: ['down', 'custom'], alarm_delay: ['delay'], alarm_loss: ['loss'] };
describe('Apinger configuration', () => {
	it('requires literal IPs and safe names', () => {
		for (const s of ['10.0.2.2', '::1', '2001:db8::1', '::ffff:192.0.2.1'])
			expect(addressOk(s)).toBe(true);
		for (const s of ['', '::::', 'example.net', '10.0.2.2/24', '256.1.1.1'])
			expect(addressOk(s)).toBe(false);
		expect(nameOk('wan_6')).toBe(true);
		expect(nameOk('../wan')).toBe(false);
	});
	it('checks references, windows and threshold order before staging', () => {
		const target = { interface: 'wan', address: '10.0.2.2', alarm_down: 'custom' };
		expect(validate('target', 'probe', target, ['wan'], alarms)).toBe(null);
		expect(
			validate('target', 'probe', { ...target, avg_loss_samples: '0' }, ['wan'], alarms),
		).toBe('apinger.invalid_samples');
		expect(
			validate('target', 'probe', { ...target, alarm_down: 'missing' }, ['wan'], alarms),
		).toBe('apinger.invalid_alarm');
		expect(validate('interface', 'wan', { status_interval: '1' }, ['wan'], alarms)).toBe(null);
		expect(validate('interface', 'wan', { status_interval: '0' }, ['wan'], alarms)).toBe(
			'apinger.invalid_interval',
		);
		expect(validate('alarm_down', 'down', { time: '5' }, [], alarms)).toBe(
			'apinger.reserved_name',
		);
		expect(
			validate('alarm_loss', 'custom', { percent_low: '50', percent_high: '20' }, [], alarms),
		).toBe('apinger.invalid_threshold');
		expect(
			validate('alarm_delay', 'custom', { delay_low: '5', delay_high: '20' }, [], alarms),
		).toBe(null);
	});
});
