// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import * as x from './xinetd';

describe('values for the generated xinetd.conf', () => {
	it('accepts names the file can hold', () => {
		expect(x.serviceName('nuci_echo')).toBeNull();
		for (const bad of ['bad name!', 'a{', '}', 'x'.repeat(49)])
			expect(x.serviceName(bad)).toBe('app.xinetd.invalid_name');
	});

	it('refuses backslashes, which the init script turns into line breaks', () => {
		expect(x.serverArgs('--port 80 "a b" {x} } #')).toBeNull();
		expect(x.serverArgs('a\\n}\\nservice evil')).toBe('app.xinetd.invalid_args');
		expect(x.serverPath('/usr/bin/check_mk_agent')).toBeNull();
		for (const bad of ['echo', '/bin/a b', '/bin/a\\nb'])
			expect(x.serverPath(bad)).toBe('app.xinetd.invalid_path');
		expect(x.userName('root\\nserver')).toBe('app.xinetd.invalid_user');
	});

	it('checks limits, clients and redirects', () => {
		for (const ok of ['UNLIMITED', '5']) expect(x.instances(ok)).toBeNull();
		for (const bad of ['0', '-1', 'many']) expect(x.instances(bad)).not.toBeNull();
		expect(x.cps('50 10')).toBeNull();
		expect(x.cps('50')).not.toBeNull();
		expect(x.accessTimes('08:00-12:00 13:00-18:30')).toBeNull();
		expect(x.accessTimes('8-18')).not.toBeNull();
		expect(x.accessTimes('08:00-24:10')).not.toBeNull();
		for (const ok of ['192.168.1.0/24', 'fd00::/8', '10.0.0.{1,5}', '.lan', 'nas.lan'])
			expect(x.client(ok)).toBeNull();
		expect(x.client('a b')).not.toBeNull();
		for (const ok of ['127.0.0.1:80', '[::1]:80', 'nas.lan:8080'])
			expect(x.redirect(ok)).toBeNull();
		for (const bad of ['127.0.0.1', '::1:80', '[x]:80', 'a:0', '*:80'])
			expect(x.redirect(bad)).toBe('app.xinetd.invalid_redirect');
		expect(x.address('::1', '80')).toBe('[::1]:80');
		expect(x.address('', '80')).toBe('80');
	});

	it('changes the address family without losing other flags', () => {
		expect(x.withIpv6(['NODELAY', 'IPv4'], true)).toEqual(['NODELAY', 'IPv6']);
		expect(x.withIpv6(['NODELAY', 'IPv6'], false)).toEqual(['NODELAY']);
		expect(x.withOtherFlags(['NODELAY', 'IPv6'], ['SENSOR'])).toEqual(['SENSOR', 'IPv6']);
		expect(x.otherFlags(['NAMEINARGS', 'IPv6'])).toEqual(['NAMEINARGS']);
	});
});
