// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate, actionOk, fields, hellos, validatorFor } from './validate';
describe('Babel configuration drafts', () => {
	it('validates native grammar and the verified table-byte limit', () => {
		expect(validate('general', { export_table: '241' }, ['254'])).toBeNull();
		expect(validate('general', { export_table: '16113' }, [])).toBe('export_table');
		expect(validate('general', {}, ['256'])).toBe('import_table');
		expect(
			validate('interface', { ifname: 'br-lan', hello_interval: '0.5', ignore: '' }, []),
		).toBeNull();
		expect(validate('interface', { ifname: 'lan\nredistribute allow' }, [])).toBe('ifname');
		expect(validate('interface', { ignore: 'false' }, [])).toBe('ignore');
		expect(validate('interface', { rtt_min: '120', rtt_max: '10' }, [])).toBe('rtt_max');
	});
	it('restricts selectors by address family and action by filter type', () => {
		expect(validate('filter', { type: 'in', ip: '192.0.2.0/24', eq: '33' }, [])).toBe('ip');
		expect(validate('filter', { type: 'in', ge: '64', le: '32' }, [])).toBe('ge');
		expect(actionOk('table 200 pref-src 2001:db8::1', 'install')).toBe(true);
		expect(actionOk('src-prefix 2001:db8::/64 metric 128', 'redistribute')).toBe(true);
		for (const v of [
			'allow deny',
			'deny\ninterface eth0',
			'metric 65536',
			'table 256',
			'metric 1 metric 2',
		])
			expect(actionOk(v, 'in')).toBe(false);
		expect(fields.interface.some((f) => f.key === 'ifname')).toBe(true);
	});
	it('checks a field against the others of its section', () => {
		const rule = (kind: 'interface' | 'filter', key: string, other: Record<string, string>) =>
			validatorFor(
				kind,
				fields[kind].find((f) => f.key === key)!,
				(o) => other[o] ?? '',
			);
		expect(rule('filter', 'eq', { ip: '192.0.2.0/24' })('33')).toBe('babeld.invalid_length4');
		expect(rule('filter', 'eq', { ip: '2001:db8::/32' })('64')).toBeNull();
		expect(rule('filter', 'ge', { le: '32' })('64')).toBe('babeld.invalid_ge');
		expect(rule('filter', 'src_ge', { le: '32' })('64')).toBeNull();
		expect(rule('filter', 'action', { type: 'install' })('table 241')).toBeNull();
		expect(rule('filter', 'action', { type: 'in' })('table 241')).toBe('babeld.invalid_action');
		expect(rule('interface', 'rtt_max', { rtt_min: '20' })('10')).toBe('babeld.invalid_rtt');
		expect(rule('interface', 'rxcost', {})('1.5')).toBe('validate.integer');
	});
	it('counts received hellos', () => {
		expect([hellos(0xffff), hellos(0x8001), hellos(0), hellos(null)]).toEqual([16, 2, 0, null]);
	});
});
