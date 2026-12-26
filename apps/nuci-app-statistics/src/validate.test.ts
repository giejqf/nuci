// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
import { absolutePath, dataDir, deviceName, hostOrAddress } from './validate';

vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));

const accepts = (validate: (v: string) => string | null, values: string[]) => {
	for (const v of values) expect(validate(v), v).toBeNull();
};
const refuses = (validate: (v: string) => string | null, key: string, values: string[]) => {
	for (const v of values) expect(validate(v), v).toBe(`statistics.${key}`);
};

describe('statistics validators', () => {
	it('keeps quotes, backslashes and control characters out of collectd.conf', () => {
		accepts(absolutePath, ['', '/', '/mnt/usb disk']);
		refuses(absolutePath, 'path_invalid', ['tmp', '/a"b', '/a\\b', '/a\nb']);
		accepts(deviceName, ['', 'br-lan', 'phy0-ap0', 'eth0.100']);
		refuses(deviceName, 'name_invalid', ['eth0"', 'a b', 'a\nb']);
	});

	it('accepts only data directories the graphs can read', () => {
		accepts(dataDir, ['/tmp/rrd', '/mnt/sda1/rrd_1']);
		refuses(dataDir, 'datadir_invalid', ['', 'rrd', '/tmp/my rrd', '/tmp/../etc', '/tmp/rrd"']);
	});

	it('accepts host names and addresses to ping', () => {
		accepts(hostOrAddress, ['', '127.0.0.1', '2001:db8::1', 'example.org']);
		refuses(hostOrAddress, 'host_invalid', ['not a host', 'a"b']);
	});
});
