// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { addCatalog } from '@nuci/i18n';
import { crossError, fieldError, fieldOk, fields, scanPathOk, urlOk, type Kind } from './validate';
import { jobKind } from './api';
import en from './en.json';
addCatalog('en', en);

const field = (k: Kind, key: string) => fields[k].find((f) => f.key === key)!;
const cross = (k: Kind, key: string, v: string, values: Record<string, string>) =>
	crossError(k, key, v, (o) => values[o] ?? '');

describe('ClamAV settings', () => {
	it('gives every field a group, and every flag a default', () => {
		for (const [kind, list] of Object.entries(fields))
			for (const f of list) {
				expect(f.group, `${kind}.${f.key}`).toBeTruthy();
				if (f.kind === 'bool') expect(typeof f.default, `${kind}.${f.key}`).toBe('boolean');
				else if (f.default !== undefined)
					expect(fieldOk(f, String(f.default)), `${kind}.${f.key}`).toBe(true);
			}
	});
	it('checks numbers, sizes, paths and names, and says what is expected', () => {
		const threads = fieldError(field('clamav', 'MaxThreads'));
		expect(threads('2')).toBeNull();
		expect(threads('')).toBeNull();
		for (const v of ['0', '257', '1.5', '2\n']) {
			expect(threads(v)).toBe('Enter a whole number from 1 to 256.');
		}
		const size = fieldError(field('clamav', 'MaxFileSize'));
		for (const v of ['10M', '1048576', '1g']) expect(size(v)).toBeNull();
		for (const v of ['3G', '10 M', 'M']) expect(size(v)).toBe('clamav.bad_size');
		expect(fieldError(field('clamav', 'DatabaseDirectory'))('')).toBe('validate.required');
		expect(fieldError(field('clamav', 'clamd_config_file'))('/etc/shadow')).toBe(
			'clamav.bad_config',
		);
		for (const key of ['MilterSocket', 'ClamdSocket']) {
			const f = field('clamav-milter', key);
			expect(fieldOk(f, 'unix:/var/run/clamav/test.sock')).toBe(true);
			expect(fieldOk(f, 'bad socket')).toBe(false);
		}
		expect(fieldOk(field('clamav-milter', 'MilterSocket'), 'inet:43311@127.0.0.1')).toBe(true);
	});
	it('needs a socket, an address for TCP, ordered ports and a source of signatures', () => {
		expect(cross('clamav', 'LocalSocket', '', {})).toBe('clamav.need_socket');
		expect(cross('clamav', 'LocalSocket', '', { TCPSocket: '3310' })).toBeNull();
		expect(cross('clamav', 'TCPSocket', '', {})).toBe('clamav.need_socket');
		expect(cross('clamav', 'TCPAddr', '', { TCPSocket: '3310' })).toBe('validate.required');
		expect(cross('clamav', 'TCPAddr', '', { LocalSocket: '/a' })).toBeNull();
		expect(cross('clamav', 'StreamMaxPort', '3000', { StreamMinPort: '4000' })).toBe(
			'clamav.bad_range',
		);
		expect(cross('clamav', 'StreamMinPort', '4000', { StreamMaxPort: '3000' })).toBe(
			'clamav.bad_range',
		);
		expect(cross('freshclam', 'DatabaseMirror', '', {})).toBe('clamav.need_mirror');
		expect(cross('freshclam', 'DatabaseCustomURL', '', { nuci_custom_only: 'yes' })).toBe(
			'clamav.need_url',
		);
	});
	it('takes addresses without credentials or a second line', () => {
		for (const v of ['file:///mnt/av/custom.ndb', 'https://example.net/signatures.ndb'])
			expect(urlOk(v)).toBe(true);
		for (const v of [
			'https://user:secret@example.net/db',
			'file:///tmp/../etc/passwd',
			'https://example.net/db\nOnErrorExecute bad',
		])
			expect(urlOk(v)).toBe(false);
	});
	it('scans only below /mnt, /media and /tmp', () => {
		expect(scanPathOk('/mnt/data/archive.zip')).toBe(true);
		for (const v of [
			'/etc/shadow',
			'/tmp/../etc/shadow',
			'/tmp//nuci-jobs/scan',
			'/tmp/nuci-jobs/result',
			'/mnt/a\n/etc/shadow',
		])
			expect(scanPathOk(v)).toBe(false);
	});
	it('knows which service a job belongs to', () => {
		const of = (command: string) => jobKind({ running: false, command });
		expect(of('/etc/init.d/nuci-clamav start')).toBe('clamav');
		expect(of('/usr/sbin/clamdscan -c /tmp/clamav/clamd.conf --reload')).toBe('clamav');
		expect(of('/etc/init.d/nuci-freshclam stop')).toBe('freshclam');
		expect(of('/etc/init.d/clamav-milter enable')).toBe('clamav-milter');
	});
});
