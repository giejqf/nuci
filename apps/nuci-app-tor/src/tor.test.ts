// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';

vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));

import { customText, describePorts, path, portMapping, serviceName, target } from './tor';

describe('tor rules', () => {
	it('accepts names that can be a key directory', () => {
		const rule = serviceName(['web']);
		expect(rule('web_2')).toBeNull();
		expect(rule('my-site')).toBeNull();
		expect(rule('web')).toBe('app.tor.name_taken');
		for (const bad of ['', 'a b', '../x', '.hidden', 'a\nb', 'a/b', 'x'.repeat(65)])
			expect(rule(bad)).toBe('app.tor.bad_name');
	});

	it('takes a port or a pair of ports, never a socket path', () => {
		for (const ok of ['80', '2222;22', '1;65535']) expect(portMapping(ok)).toBeNull();
		for (const bad of [
			'',
			'0',
			'65536',
			'80;',
			';80',
			'1;2;3',
			'443;unix:/var/run/web.sock',
			'80\n81',
			'http',
		])
			expect(portMapping(bad)).toBe('app.tor.bad_ports');
	});

	it('takes only targets that Tor can always resolve', () => {
		for (const ok of ['', '127.0.0.1', 'localhost']) expect(target(ok)).toBeNull();
		for (const bad of ['nas.lan', 'fd00::1', '1.2.3']) expect(target(bad)).not.toBeNull();
	});

	it('checks paths and the size of the custom file', () => {
		for (const ok of ['', '/etc/tor/torrc', '/etc/tor/torrc.d']) expect(path(ok)).toBeNull();
		for (const bad of ['torrc', '/etc/../x', '/a b', '/a"b', '/a\n%include /b'])
			expect(path(bad)).toBe('app.tor.bad_path');
		expect(customText('Log notice syslog\n')).toBeNull();
		expect(customText('ü'.repeat(16385))).toBe('app.tor.too_long');
	});

	it('shows the port of the onion address first, as tor-hs reads it', () => {
		expect(describePorts(['80', '2222;22'], '')).toBe('80 → 127.0.0.1:80, 22 → 127.0.0.1:2222');
		expect(describePorts(['8080;80'], '192.168.1.5')).toBe('80 → 192.168.1.5:8080');
	});
});
