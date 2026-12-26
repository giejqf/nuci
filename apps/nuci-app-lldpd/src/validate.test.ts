// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { fields, fieldOk, flag, grammar, pattern, rule, tlvOk, tlvRule, tokens } from './validate';
import { ageSeconds, capabilities, detailRows, first, managementAddresses, value } from './api';
const field = (key: string) => fields.find((f) => f.key === key)!;
it('shares 42 native defaults and preserves native list/boolean forms', () => {
	expect(fields).toHaveLength(42);
	expect(fields.every((f) => fieldOk(f, f.default))).toBe(true);
	expect([flag('yes'), flag('enabled'), flag('off'), flag('1')]).toEqual(['1', '1', '0', '1']);
	expect(pattern('!!eth[0-9]*')).toBe(true);
});
it('uses byte limits and native interval/hold ranges without accepting injected commands', () => {
	const ok = (key: string, s: string) =>
		fieldOk(
			fields.find((f) => f.key === key)!,
			s,
		);
	expect(ok('lldp_tx_interval', '1500ms')).toBe(true);
	expect(ok('lldp_tx_interval', '3601')).toBe(false);
	expect(ok('lldp_tx_hold', '101')).toBe(false);
	expect(ok('lldp_med_inv_asset_id', '设备'.repeat(6))).toBe(false);
	expect(ok('lldp_description', 'bad"quote')).toBe(false);
	expect(ok('interface', 'eth0;reboot')).toBe(false);
	expect(ok('lldp_mgmt_ip', 'eth*,!192.0.2.1,!*:*')).toBe(true);
});
it('accepts all native MED location types and bounded policy choices', () => {
	for (const s of [
		'address country DE city "Bad Homburg"',
		'coordinate latitude 48.8N longitude 2.2E altitude 12.5 m datum WGS84',
		'elin 911',
	])
		expect(grammar('lldp_location', s)).toBe(true);
	expect(
		grammar('lldp_location', 'coordinate latitude 91N longitude 2E altitude 1 m datum WGS84'),
	).toBe(false);
	expect(grammar('lldp_policy', 'application voice tagged vlan 500 priority voice dscp 46')).toBe(
		true,
	);
	expect(grammar('lldp_policy', 'application voice dscp 64')).toBe(false);
	expect(tokens('address city "unterminated')).toBeNull();
	expect(rule(field('lldp_policy'), () => '2')('')).toBe('lldp.policy_required');
	expect(rule(field('lldp_policy'), () => '4')('')).toBeNull();
	expect(rule(field('lldp_policy'), () => '2')('application voice dscp 64')).toBe(
		'lldp.invalid_grammar',
	);
});
it('checks custom TLV syntax, subtype and payload size', () => {
	expect(tlvOk('replace oui 00,11,22 subtype 254 oui-info aa,bb')).toBe(true);
	expect(tlvOk('oui 00,11,22 subtype 256')).toBe(false);
	expect(tlvRule('')).toBe('validate.required');
	expect(tlvRule('oui 00,11,22 subtype 256')).toBe('lldp.invalid_tlv');
	expect(tlvOk('oui 00,11,22 subtype 1 oui-info ' + Array(508).fill('aa').join(','))).toBe(false);
	expect(tlvOk('oui 00,11,22 subtype 1\nconfigure system hostname x')).toBe(false);
});
it('reads stable json0 values and bounds optional vendor detail expansion', () => {
	const row = {
		chassis: [{ name: [{ value: 'peer' }] }],
		port: [{ id: [{ type: 'ifname', value: 'eth0' }] }],
	};
	expect(value(first(row, 'chassis'), 'name')).toBe('peer');
	expect(value(first(row, 'port'), 'id')).toBe('eth0');
	expect(detailRows({ entries: Array(300).fill({ a: 'test' }) })).toHaveLength(200);
	expect(
		detailRows({
			via: 'LLDP',
			chassis: [
				{
					id: [{ type: 'mac', value: '02:00:00:00:00:01' }],
					'mgmt-ip': [{ value: '192.0.2.1' }, { value: '2001:db8::1' }],
					capability: [
						{ type: 'Bridge', enabled: false },
						{ type: 'Router', enabled: true },
					],
				},
			],
			port: [
				{ 'auto-negotiation': [{ supported: true, current: [{ value: '1000BaseT' }] }] },
			],
		}),
	).toEqual([
		['via', 'LLDP'],
		['chassis / id', '02:00:00:00:00:01 (mac)'],
		['chassis / mgmt ip', '192.0.2.1, 2001:db8::1'],
		['chassis / capability', 'Router'],
		['port / auto negotiation / supported', 'true'],
		['port / auto negotiation / current', '1000BaseT'],
	]);
	expect(value({}, 'missing')).toBe('');
});
it('shows addresses, enabled capabilities and ages', () => {
	const chassis = {
		'mgmt-ip': [{ value: '192.0.2.1' }, { value: '2001:db8::1' }],
		capability: [
			{ type: 'Bridge', enabled: true },
			{ type: 'Wlan', enabled: false },
		],
	};
	expect(managementAddresses(chassis)).toEqual(['192.0.2.1', '2001:db8::1']);
	expect(capabilities(chassis)).toEqual(['Bridge']);
	expect(managementAddresses({})).toEqual([]);
	expect(ageSeconds('0 day, 00:01:05')).toBe(65);
	expect(ageSeconds('2 days, 01:00:00')).toBe(176_400);
	expect(ageSeconds('soon')).toBeNull();
});
