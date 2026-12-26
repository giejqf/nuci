// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { connectorOption, device, listenHost } from './validate';

describe('values for the generated ser2net.yaml', () => {
	it('accepts serial devices only', () => {
		expect(device('/dev/ttyUSB0')).toBeNull();
		expect(device('/dev/serial/by-id/usb-FTDI_FT232R-if00')).toBeNull();
		for (const bad of ['/etc/passwd', '/dev/../etc', '/dev/tty USB0', '/dev/ttyUSB0,9600'])
			expect(device(bad)).toBe('app.ser2net.err.device');
	});

	it('refuses options that would end the YAML value or add another option', () => {
		for (const ok of ['local', 'hangup-when-done=false', 'rs485=off', 'nobreak'])
			expect(connectorOption(ok)).toBeNull();
		for (const bad of ['a: b', 'a # b', 'a,b', 'a\nadmin'])
			expect(connectorOption(bad)).toBe('app.ser2net.err.option');
	});

	it('accepts an address or a host name to listen on', () => {
		for (const ok of ['', 'localhost', '192.168.1.1', '::1']) expect(listenHost(ok)).toBeNull();
		expect(listenHost('all interfaces')).toBe('app.ser2net.err.host');
	});
});
