// SPDX-License-Identifier: Apache-2.0
import { expect, test, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { apiKey, apiUrl, chain, device, interval, logPrefix } from './validate';

test('valid settings pass, and an empty one means the default', () => {
	for (const url of ['https://api.example.com/v1/', 'http://[::1]:8080/', 'http://localhost'])
		expect(apiUrl(url)).toBeNull();
	expect(apiKey('key " : # & \\ literal')).toBeNull();
	expect(device('eth0.10')).toBeNull();
	for (const value of ['1000ms', '1s', '24h']) expect(interval(value)).toBeNull();
	expect(chain('crowdsec-chain')).toBeNull();
	for (const check of [apiUrl, apiKey, device, interval, chain, logPrefix])
		expect(check('')).toBeNull();
});

test('values the start script refuses are refused here', () => {
	for (const url of [
		'file:///etc/passwd',
		'https://user:pass@api.example.com',
		'http://api.example.com:65536/',
		'http://api.example.com/\nlog_mode: stdout',
	])
		expect(apiUrl(url)).not.toBeNull();
	expect(apiKey('x\ny')).not.toBeNull();
	expect(apiKey('é'.repeat(257))).not.toBeNull();
	for (const value of ['eth0;drop', 'eth0\nlo', 'a'.repeat(16)])
		expect(device(value)).not.toBeNull();
	for (const value of ['1ms', '25h', '10', '-1s']) expect(interval(value)).not.toBeNull();
	expect(chain('1chain')).not.toBeNull();
	expect(logPrefix('x";drop')).not.toBeNull();
});
