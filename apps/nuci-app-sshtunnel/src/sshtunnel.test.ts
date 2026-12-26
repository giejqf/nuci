// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { hostOrIpv4, keyName, keyType, listenAddress, oneWord, tunnelDevice } from './sshtunnel';

describe('sshtunnel validators', () => {
	it('accepts only addresses the init script can put before a port', () => {
		for (const ok of ['', 'server.example.com', '192.0.2.1'])
			expect(hostOrIpv4(ok), ok).toBeNull();
		for (const bad of ['::1', '[::1]', '*', 'a b', '-oProxyCommand=x'])
			expect(hostOrIpv4(bad), bad).toBe('app.sshtunnel.err_host');
		expect(listenAddress('*')).toBeNull();
		expect(listenAddress('::')).toBe('app.sshtunnel.err_listen');
	});

	it('checks key names, single words and tunnel devices', () => {
		for (const ok of ['id_ed25519', 'lab_key']) expect(keyName(ok), ok).toBeNull();
		for (const bad of ['../bad', 'a..b', '1st', 'a b', 'a'.repeat(49)])
			expect(keyName(bad), bad).toBe('app.sshtunnel.err_key_name');
		expect(oneWord('root')).toBeNull();
		expect(oneWord('root -o x')).toBe('app.sshtunnel.err_spaces');
		for (const ok of ['any', '0', '12']) expect(tunnelDevice(ok), ok).toBeNull();
		expect(tunnelDevice('tun0')).toBe('app.sshtunnel.err_device');
	});

	it('names the type of a public key', () => {
		expect(keyType('ssh-ed25519 AAAA root@router')).toBe('ssh-ed25519');
		expect(keyType('')).toBe('—');
	});
});
