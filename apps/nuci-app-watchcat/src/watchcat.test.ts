// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { duration, iface, interval, modeOf, pingHost, scriptPath, seconds } from './watchcat';

describe('watchcat rules', () => {
	it('reads the time values of the init script', () => {
		expect(['90', '90s', '30m', '6h', '2d'].map(seconds)).toEqual([
			90, 90, 1800, 21600, 172800,
		]);
		for (const v of ['', 'soon', '6 h', '1w', '-5', '1h30m']) expect(seconds(v)).toBeNull();
	});

	it('refuses periods that stop the rule and all later ones', () => {
		expect(duration(1)('6h')).toBeNull();
		expect(duration(1)('0')).toBe('app.watchcat.err.duration');
		expect(duration(1)('')).toBe('app.watchcat.err.duration');
		expect(duration(0)('0')).toBeNull();
		expect(duration(30)('29s')).toBe('app.watchcat.err.modem');
	});

	it('wants the check interval below the period', () => {
		expect(interval('6h')('')).toBeNull();
		expect(interval('6h')('30s')).toBeNull();
		expect(interval('1m')('60s')).toBe('app.watchcat.err.interval');
		expect(interval('')('5m')).toBe('app.watchcat.err.interval');
		expect(interval('6h')('0')).toBe('app.watchcat.err.duration');
	});

	it('knows the old mode names', () => {
		expect(['always', 'allways', 'ping', '', 'run_script'].map(modeOf)).toEqual([
			'periodic_reboot',
			'periodic_reboot',
			'ping_reboot',
			'ping_reboot',
			'run_script',
		]);
	});

	it('checks hosts, interfaces and script paths', () => {
		for (const v of ['8.8.8.8', '2001:db8::1', 'gateway.example.com'])
			expect(pingHost(v)).toBeNull();
		expect(pingHost('-c1 host')).toBe('app.watchcat.err.host');
		for (const v of ['', 'wan', '@wan6', 'eth0.2', 'br-lan']) expect(iface(v)).toBeNull();
		expect(iface('-Ieth0')).toBe('app.watchcat.err.iface');
		expect(scriptPath('/etc/watchcat.user.sh')).toBeNull();
		for (const v of ['', 'x.sh', '/tmp/', '/a b'])
			expect(scriptPath(v)).toBe('app.watchcat.err.script');
	});
});
