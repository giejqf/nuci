// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { validateDirPath, validatePort, validateSquidFilePath } from './squid';

describe('squid validators', () => {
	it('validates /etc/squid file paths', () => {
		expect(validateSquidFilePath('/etc/squid/squid.conf')).toBeNull();
		expect(validateSquidFilePath('/etc/squid/mime.conf')).toBeNull();
		expect(validateSquidFilePath('')).toBe('empty');
		expect(validateSquidFilePath('/tmp/squid.conf')).toBe('outside');
		expect(validateSquidFilePath('/etc/squid/../passwd')).toBe('invalid');
		expect(validateSquidFilePath('/etc/squid/sub/file.conf')).toBe('invalid');
	});

	it('validates proxy port and directory paths', () => {
		expect(validatePort('3128')).toBeNull();
		expect(validatePort('')).toBeNull();
		expect(validatePort('0')).toBe('invalid');
		expect(validatePort('70000')).toBe('invalid');
		expect(validatePort('abc')).toBe('invalid');
		expect(validateDirPath('/tmp/squid')).toBeNull();
		expect(validateDirPath('relative/dir')).toBe('invalid');
		expect(validateDirPath('/tmp/../etc')).toBe('invalid');
	});
});
