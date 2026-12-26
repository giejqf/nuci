// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { lastSeen, listenPort, path, subnet } from './tailscale';

describe('tailscale helpers', () => {
	it('accepts subnets without host bits only', () => {
		for (const v of ['192.168.1.0/24', '10.0.0.0/8', '100.64.0.1/32', '2001:db8::/32'])
			expect(subnet(v)).toBeNull();
		for (const v of ['10.0.0.0', '10.0.0.0/', '10.0.0.0/33', '0.0.0.0/0', '::/0', 'lan'])
			expect(subnet(v)).toBe('app.tailscale.err.subnet');
		expect(subnet('10.1.0.5/24')).toBe('app.tailscale.err.host_bits');
		expect(subnet('172.16.64.0/17')).toBe('app.tailscale.err.host_bits');
	});

	it('checks the daemon settings', () => {
		for (const v of ['0', '41641', '65535']) expect(listenPort(v)).toBeNull();
		for (const v of ['-1', '70000', 'auto']) expect(listenPort(v)).not.toBeNull();
		expect(path('/etc/tailscale/tailscaled.state')).toBeNull();
		for (const v of ['tailscaled.state', '/etc/../shadow', '/tmp/a b', '/etc/'])
			expect(path(v)).toBe('app.tailscale.err.path');
	});

	it('reads "never" as no time at all', () => {
		expect(lastSeen('0001-01-01T00:00:00Z')).toBeNull();
		expect(lastSeen('')).toBeNull();
		expect(lastSeen('2026-12-01T10:00:00Z')).toBe(1796119200);
	});
});
