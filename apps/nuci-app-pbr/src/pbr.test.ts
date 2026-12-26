// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import {
	destinations,
	deviceName,
	dnsTarget,
	mark,
	MESSAGES,
	ports,
	protocolHint,
	sources,
} from './pbr';
import en from './en.json';

describe('pbr option values', () => {
	it('takes what pbr puts into a rule and refuses what breaks the ruleset', () => {
		for (const v of [
			'',
			'192.168.1.20 10.0.0.0/8',
			'!192.168.1.20',
			'2001:db8::1/64',
			'aa:bb:cc:dd:ee:ff @br-lan',
			'nas.lan, laptop',
			'https://lists.example.org/a_b/ipv4.txt?x=1',
		])
			expect(sources(v), v).toBeNull();
		for (const v of ['300.1.1.1', '10.0.0.0/33', '1.2.3', 'a b"c', '$(reboot)', 'x`id`', '@'])
			expect(sources(v), v).toBe('pbr.src_invalid');
		expect(destinations('example.org !10.0.0.0/8')).toBeNull();
		// MAC addresses and devices exist on the source side only.
		expect(destinations('aa:bb:cc:dd:ee:ff')).toBe('pbr.dest_invalid');
		expect(destinations('@br-lan')).toBe('pbr.dest_invalid');
	});

	it('checks ports the way nft reads them', () => {
		for (const v of ['', '0-65535', '80 443 8000-8100', '!80 443'])
			expect(ports(v), v).toBeNull();
		// A "!" further on would be dropped, and nft has no 8000:8100.
		for (const v of ['80 !443', '8000:8100', '70000', '90-80', 'http'])
			expect(ports(v), v).toBe('pbr.ports_invalid');
	});

	it('checks DNS servers, marks and devices', () => {
		expect(dnsTarget(['wan', 'ignore'])('9.9.9.9 2620:fe::fe wan')).toBeNull();
		expect(dnsTarget(['wan', 'ignore'])('dns.example.org')).toBe('pbr.dns_invalid');
		expect(dnsTarget(['wan', 'ignore'])('ignore')).toBe('pbr.dns_invalid');
		expect(mark('00ff0000')).toBeNull();
		for (const v of ['0x00ff0000', 'ff0000', 'xyz']) expect(mark(v), v).toBe('pbr.hex_invalid');
		expect(deviceName('br-lan')).toBeNull();
		expect(deviceName('br lan')).toBe('pbr.device_invalid');
	});

	it('says when a protocol does not do what it looks like', () => {
		expect(protocolHint('', false)).toBeNull();
		expect(protocolHint('all', false)).toBeNull();
		expect(protocolHint('tcp udp', true)).toBeNull();
		expect(protocolHint('tcp', false)).toBe('pbr.proto_needs_port');
		expect(protocolHint('icmp', false)).toBe('pbr.proto_portless');
	});

	it('explains every message it knows', () => {
		for (const code of MESSAGES) expect(en).toHaveProperty([`pbr.msg.${code}`]);
	});
});
