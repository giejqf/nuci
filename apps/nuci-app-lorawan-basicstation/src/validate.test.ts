// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	certificates,
	fields,
	gainRowsFull,
	list,
	MAX_GAIN_ROWS,
	needs,
	privateKey,
	profileName,
	validatorOf,
} from './validate';

const check = (key: string, value: string) =>
	validatorOf(fields.find((f) => f.key === key)!)!(value);
const accepts = (key: string, ...values: string[]) => {
	for (const v of values) expect(check(key, v), v).toBeNull();
};
const rejects = (key: string, ...values: string[]) => {
	for (const v of values) expect(check(key, v), v).not.toBeNull();
};

describe('Basic Station settings', () => {
	it('shares the 34 native settings with the router', () => {
		expect(fields).toHaveLength(34);
	});

	it('checks servers, devices, paths and tokens', () => {
		accepts('addr', 'lns.example.org', '10.0.2.2', '[2001:db8::1]');
		rejects('addr', 'host/path', '2001:db8::1', '[nope]', '[]', 'a b', 'host;reboot');
		rejects('port', '0', '65536', '1e3');
		accepts('devpath', '/dev/serial/by-id/gateway', '/dev/ttyACM0');
		rejects('devpath', '/dev/../etc/shadow', '/etc/shadow', '/dev/a\n/dev/b');
		accepts('trust', '/etc/nuci-basicstation/certificates/trust.pem');
		rejects('trust', 'ca.pem', '/etc/../x', '/etc/a b');
		accepts('token', 'Authorization: Bearer abc.def==');
		rejects('token', 'value\nInjected: header', 'a\\b', 'x'.repeat(8193));
	});

	it('keeps radio numbers within what the driver takes', () => {
		accepts('rssiOffset', '-215.4', '0');
		rejects('rssiOffset', 'NaN', '1e3', '-1001', '.5');
		accepts('pwrIdx', '0', '22');
		rejects('pwrIdx', '23', '-1');
	});

	it('refuses profile names that contain one another', () => {
		const name = profileName(['rfconf0', 'rfconf1']);
		expect(name('auxrf')).toBeNull();
		expect(name('rfconf')).toBe('bst.err_overlap');
		expect(name('rfconf01')).toBe('bst.err_overlap');
		expect(name('0radio')).toBe('bst.err_name');
		expect(name('a-b')).toBe('bst.err_name');
	});

	it('knows what each authentication mode needs', () => {
		expect(needs('no')).toEqual([]);
		expect(needs('serverAndClient')).toEqual(['trust', 'crt', 'key']);
		const key = '-----BEGIN PRIVATE KEY-----\nMAMCAQA=\n-----END PRIVATE KEY-----\n';
		expect(privateKey(key)).toBe(true);
		expect(privateKey(key.replace('END PRIVATE', 'END EC PRIVATE'))).toBe(false);
		const cert = key.replaceAll('PRIVATE KEY', 'CERTIFICATE');
		expect(privateKey(cert)).toBe(false);
		expect(certificates(cert + cert)).toBe(true);
		expect(certificates(cert + key)).toBe(false);
		expect(certificates('')).toBe(false);
	});

	it('limits the gain rows of each radio profile', () => {
		const rows = Array.from({ length: MAX_GAIN_ROWS }, (_, i) => ({
			'.name': `gain${i}`,
			usedBy: ['rfconf0'],
		}));
		expect(gainRowsFull('extra', ['rfconf0'], rows)).toBe(true);
		expect(gainRowsFull('extra', ['rfconf1'], rows)).toBe(false);
		expect(gainRowsFull('gain3', ['rfconf0'], rows)).toBe(false);
		expect(list('rfconf0  rfconf1')).toEqual(['rfconf0', 'rfconf1']);
	});
});
