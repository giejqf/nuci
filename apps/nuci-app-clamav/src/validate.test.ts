// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate, fields, fieldOk, urlOk, scanPathOk } from './validate';
const base = {
	clamd_config_file: '/etc/clamav/clamd.conf',
	DatabaseDirectory: '/mnt/av/db',
	LocalSocket: '/tmp/clamd.sock',
	MaxThreads: '2',
	MaxFileSize: '10M',
};
describe('ClamAV configuration drafts', () => {
	it('validates listeners, native bounds and signature source scope', () => {
		expect(validate('clamav', base)).toBeNull();
		expect(
			validate('clamav', {
				...base,
				LocalSocket: '',
				TCPSocket: '3310',
				TCPAddr: '127.0.0.1',
			}),
		).toBeNull();
		expect(validate('clamav', { ...base, LocalSocket: '' })).toBe('LocalSocket');
		expect(validate('clamav', { ...base, StreamMinPort: '4000', StreamMaxPort: '3000' })).toBe(
			'StreamMaxPort',
		);
		expect(validate('clamav', { ...base, MaxThreads: '0' })).toBe('MaxThreads');
		expect(
			validate('freshclam', {
				freshclam_config_file: '/etc/clamav/freshclam.conf',
				DatabaseDirectory: '/mnt/av/db',
				DatabaseMirror: 'database.clamav.net',
				nuci_custom_only: 'yes',
			}),
		).toBe('DatabaseCustomURL');
		for (const v of ['file:///mnt/av/custom.ndb', 'https://example.net/signatures.ndb'])
			expect(urlOk(v)).toBe(true);
		for (const v of [
			'https://user:secret@example.net/db',
			'file:///tmp/../etc/passwd',
			'https://example.net/db\nOnErrorExecute bad',
		])
			expect(urlOk(v)).toBe(false);
	});
	it('checks mail socket grammar and protects scan paths and configuration files', () => {
		for (const key of ['MilterSocket', 'ClamdSocket']) {
			const f = fields['clamav-milter'].find((f) => f.key === key)!;
			expect(fieldOk(f, 'unix:/var/run/clamav/test.sock')).toBe(true);
			expect(fieldOk(f, 'bad socket')).toBe(false);
		}
		expect(
			fieldOk(
				fields['clamav-milter'].find((f) => f.key === 'MilterSocket')!,
				'inet:43311@127.0.0.1',
			),
		).toBe(true);
		expect(validate('clamav', { ...base, clamd_config_file: '/etc/shadow' })).toBe(
			'clamd_config_file',
		);
		expect(scanPathOk('/mnt/data/archive.zip')).toBe(true);
		for (const v of [
			'/etc/shadow',
			'/tmp/../etc/shadow',
			'/tmp//nuci-jobs/scan',
			'/tmp/nuci-jobs/result',
		])
			expect(scanPathOk(v)).toBe(false);
	});
});
