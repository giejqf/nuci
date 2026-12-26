// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	address,
	bufferSize,
	countOrAll,
	filePath,
	isEnabled,
	portFree,
	renewal,
	statusUrl,
} from './udpxy';

const relay = (name: string, values: Record<string, string> = {}) => ({
	'.name': name,
	'.type': 'udpxy',
	'.anonymous': true,
	...values,
});

describe('udpxy helpers', () => {
	it('starts a relay unless it is disabled, like the init script', () => {
		expect(isEnabled(relay('a'))).toBe(true);
		expect(isEnabled(relay('a', { disabled: '0' }))).toBe(true);
		expect(isEnabled(relay('a', { disabled: '1' }))).toBe(false);
	});

	it('accepts what the binary accepts', () => {
		for (const v of ['', '192.168.1.1', '0.0.0.0', 'br-lan', 'eth0.2', 'wlan0'])
			expect(address(v), v).toBeNull();
		for (const v of ['999.1.1.1', '1.2.3', '::1', 'br lan', 'a-name-that-is-too-long'])
			expect(address(v), v).not.toBeNull();
		for (const v of ['', '4096', '65536', '32K', '32Kb', '1Mb', '2M'])
			expect(bufferSize(v), v).toBeNull();
		for (const v of ['2048', '3Mb', 'abc', '32 Kb', '-1'])
			expect(bufferSize(v), v).not.toBeNull();
		for (const v of ['', '-1', '1', '500']) expect(countOrAll(v), v).toBeNull();
		for (const v of ['0', '-2', 'x']) expect(countOrAll(v), v).not.toBeNull();
		for (const v of ['', '0', '30', '64000']) expect(renewal(v), v).toBeNull();
		for (const v of ['29', '64001', '-1']) expect(renewal(v), v).not.toBeNull();
		expect(filePath('/var/log/udpxy')).toBeNull();
		expect(filePath('udpxy.log')).not.toBeNull();
	});

	it('refuses a port another enabled relay listens on', () => {
		const list = [
			relay('a', { port: '4022' }),
			relay('b', { port: '4022', bind: '192.168.1.1' }),
			relay('c', { port: '4022', bind: '10.0.0.1', disabled: '1' }),
		];
		expect(portFree(list, 'a')('4022')).not.toBeNull();
		expect(portFree(list, 'b')('4022')).not.toBeNull();
		expect(portFree(list, 'b')('4023')).toBeNull();
		expect(portFree(list, 'c')('4022')).toBeNull();
		expect(portFree(list.slice(1), 'b')('4022')).toBeNull();
	});

	it('links to the status page where the browser can reach it', () => {
		expect(statusUrl('192.168.1.1', relay('a', { port: '4022' }))).toBe(
			'http://192.168.1.1:4022/status',
		);
		expect(statusUrl('::1', relay('a', { port: '4022', bind: 'br-lan' }))).toBe(
			'http://[::1]:4022/status',
		);
		expect(statusUrl('router.lan', relay('a', { port: '4022', bind: '10.0.0.1' }))).toBe(
			'http://10.0.0.1:4022/status',
		);
		expect(statusUrl('router.lan', relay('a', { port: '4022', bind: '127.0.0.1' }))).toBeNull();
		expect(statusUrl('router.lan', relay('a', { port: '4022', disabled: '1' }))).toBeNull();
	});
});
