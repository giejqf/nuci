// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/i18n', () => ({
	t: (key: string, params: Record<string, unknown> = {}) =>
		[key, ...Object.values(params)].join(' '),
}));
import { bandwidth, cakeOptions, device, ruleFile, rules } from './validate';

describe('qosify settings', () => {
	it('wants a unit with every rate', () => {
		for (const v of ['', '100mbit', '950kbit', '1gbit', '12.5mbit'])
			expect(bandwidth(v)).toBeNull();
		for (const v of ['100', '0mbit', '100 mbit', '100mbps', 'fast', '1mbit;reboot'])
			expect(bandwidth(v)).not.toBeNull();
	});

	it('lets nothing through that a shell would act on', () => {
		expect(cakeOptions('ack-filter rtt 20ms')).toBeNull();
		for (const v of ['$(reboot)', 'a;b', 'a|b', '`id`', "a'b", 'a\nb', ' lead'])
			expect(cakeOptions(v)).not.toBeNull();
		expect(device('pppoe-wan')).toBeNull();
		for (const v of ["eth0'", 'eth0;id', 'a-name-that-is-too-long'])
			expect(device(v)).not.toBeNull();
		expect(ruleFile('/etc/qosify/*.conf')).toBeNull();
		for (const v of ['rules.conf', '/etc/../x', '/etc/a b']) expect(ruleFile(v)).not.toBeNull();
	});

	it('points at the line qosify would skip', () => {
		const check = rules(['voice', 'video']);
		const good = [
			'# DNS',
			'tcp:53\t\tvoice',
			'udp:5000-5010 +video # games',
			'dns:*.example.org voice',
			'dns_c:/^cdn[0-9]/ +video',
			'192.0.2.7 CS4',
			'2001:db8::7 0x2e',
			'',
		];
		expect(check(good.join('\n'))).toBeNull();
		expect(check('tcp:53 voice\nudp:53')).toBe('qosify.err_rule 2');
		expect(check('sctp:53 voice')).toBe('qosify.err_rule 1');
		expect(check('\ntcp:53 gaming')).toBe('qosify.err_rule_class 2 gaming');
	});
});
