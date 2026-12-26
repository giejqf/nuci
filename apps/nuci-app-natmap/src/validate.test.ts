// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { bindPort, congestion, fwmark, host, script, server, targetPort } from './validate';

const accepts = (check: (v: string) => string | null, ...values: string[]) => {
	for (const v of values) expect(check(v), v).toBeNull();
};
const rejects = (check: (v: string) => string | null, ...values: string[]) => {
	for (const v of values) expect(check(v), v).not.toBeNull();
};

describe('natmap validation', () => {
	it('accepts servers as host, host:port, [ipv6]:port and bare IPv6', () => {
		accepts(server, '', 'stunserver.stunprotocol.org', '127.0.0.1:3478', '[::1]:3478', '::1');
		accepts(server, '[2001:db8::1]');
		rejects(server, 'bad host:3478', 'example.com:', 'example.com:70000', '[::1', 'a:1:2');
		rejects(server, '[example.com]:80', ':3478', 'example.com;reboot');
	});

	it('checks bind ports and ranges the way natmap reads them', () => {
		accepts(bindPort, '', '0', '8080', '10000-10020');
		rejects(bindPort, '70000', '10020-10000', '1:5', '0-5', 'http');
		accepts(targetPort, '', '0', '65535');
		rejects(targetPort, '65536', '-1', '1-2');
	});

	it('checks fwmarks in hex, octal and decimal up to 32 bits', () => {
		accepts(fwmark, '', '0', '0x1f', '42', '077', '0xffffffff', '4294967295');
		rejects(fwmark, '0x100000000', '4294967296', '089', '-1', '0x');
	});

	it('checks forward targets, scripts and congestion control names', () => {
		accepts(host, '192.168.1.10', '2001:db8::1', 'nas.lan');
		rejects(host, 'nas lan', '-nas', 'nas;id');
		accepts(script, '', '/usr/local/bin/notify.sh');
		rejects(script, 'notify.sh', '/etc/../shadow', '/tmp/a b', '/tmp/$(id)', '/tmp/');
		accepts(congestion, '', 'cubic', 'bbr');
		rejects(congestion, 'cubic bbr', 'a'.repeat(33));
	});
});
