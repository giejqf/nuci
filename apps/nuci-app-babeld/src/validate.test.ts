// SPDX-License-Identifier: Apache-2.0
import { describe, it, expect, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { validate, actionOk, fields, nameOk } from './validate';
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
		expect(nameOk('nuci_rule')).toBe(true);
		expect(nameOk('../rule')).toBe(false);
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
});
