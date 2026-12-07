// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { fields, valueOf, fieldOk, grammar, tlvOk, validate, pattern, tokens } from './validate';
import { first, value, detailRows } from './api';
const defaults = () => Object.fromEntries(fields.map((f) => [f.key, valueOf(f, undefined)]));
it('shares 42 native defaults and preserves native list/boolean forms', () => {
	expect(fields).toHaveLength(42);
	expect(validate(defaults())).toBeNull();
	expect(fields.every((f) => fieldOk(f, valueOf(f, undefined)))).toBe(true);
	expect(
		valueOf(
			fields.find((f) => f.key === 'readonly_mode')!,
			'yes',
		),
	).toBe('1');
	expect(
		valueOf(
			fields.find((f) => f.key === 'interface')!,
			['lan', '!wan'],
		),
	).toBe('lan\n!wan');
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
	expect(validate({ ...defaults(), lldp_class: '2' })).toBe('lldp_policy');
});
it('checks custom TLV syntax, subtype and payload size', () => {
	expect(tlvOk('replace oui 00,11,22 subtype 254 oui-info aa,bb')).toBe(true);
	expect(tlvOk('oui 00,11,22 subtype 256')).toBe(false);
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
	expect(detailRows({ entries: Array(300).fill({ value: 'test' }) })).toHaveLength(200);
	expect(value({}, 'missing')).toBe('');
});
