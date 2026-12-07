// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { schema, fieldOk, validate } from './validate';
describe('Keepalived native settings', () => {
	it('bounds VRRP numbers and rejects configuration injection', () => {
		const fields = schema.vrrp_instance!;
		const id = fields.find((f) => f.key === 'virtual_router_id')!;
		expect(fieldOk(id, '255')).toBe(true);
		for (const v of ['0', '256', '01', '1\n}']) expect(fieldOk(id, v)).toBe(false);
		expect(
			validate('vrrp_instance', {
				name: 'ha',
				interface: 'eth0',
				virtual_router_id: '42',
				auth_type: 'PASS',
			}),
		).toBe('auth_pass');
		expect(
			validate('vrrp_instance', {
				name: 'ha',
				interface: 'eth0',
				virtual_router_id: '42',
				accept: '1',
				no_accept: '1',
			}),
		).toBe('accept');
	});
	it('handles IPv6 prefixes, flags, bounded reference lists and native spelling', () => {
		expect(fieldOk({ key: 'address', kind: 'cidr' }, '2001:db8::1/64')).toBe(true);
		expect(fieldOk({ key: 'address', kind: 'cidr' }, '2001:db8::1/129')).toBe(false);
		expect(fieldOk({ key: 'x', kind: 'flag' }, '0')).toBe(false);
		expect(fieldOk({ key: 'x', kind: 'flag' }, '')).toBe(true);
		expect(fieldOk({ key: 'x', kind: 'list', ref: 'peer' }, ['peer-a', 'bad name'])).toBe(
			false,
		);
		expect(schema.real_server!.some((f) => f.key === 'nb_get_retry')).toBe(true);
		expect(schema.virtual_server!.some((f) => ['rise', 'fall'].includes(f.key))).toBe(false);
	});
});
