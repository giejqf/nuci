// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import en from './en.json';
import { columns, defaults, groups, hints, label, named, tabs } from './layout';
import { listRule, problem, rule, schema, shown, type Read } from './validate';

const field = (kind: string, key: string) => schema[kind]!.find((f) => f.key === key)!;
const reads =
	(values: Record<string, string>): Read =>
	(key) =>
		values[key] ?? '';

describe('Keepalived settings', () => {
	it('bounds numbers and refuses text that ends a statement in keepalived.conf', () => {
		const id = field('vrrp_instance', 'virtual_router_id');
		expect(problem(id, '255')).toBeNull();
		for (const v of ['', '0', '256', '01', '1\n}']) expect(problem(id, v)).not.toBeNull();
		const delay = field('interface_up_down_delays', 'down_delay');
		expect(problem(delay, '2.5')).toBeNull();
		expect(problem(delay, '256')).not.toBeNull();
		const script = field('vrrp_script', 'script');
		for (const v of ['/etc/x;id', '/etc/../x', '/etc/a b', '/etc/x\n/etc/y'])
			expect(problem(script, v)).not.toBeNull();
	});

	it('checks addresses, flags and list entries', () => {
		const address = field('ipaddress', 'address');
		expect(problem(address, '2001:db8::1/64')).toBeNull();
		expect(problem(address, '2001:db8::1/129')).toBe('validate.ip_or_cidr');
		expect(problem({ key: 'x', kind: 'flag' }, '0')).not.toBeNull();
		expect(problem({ key: 'x', kind: 'flag' }, '')).toBeNull();
		expect(problem(field('vrrp_instance', 'unicast_peer'), 'peer-a')).toBeNull();
		expect(problem(field('vrrp_instance', 'unicast_peer'), 'bad name')).not.toBeNull();
		expect(listRule('real_server', field('real_server', 'url'))([])).toBe('validate.required');
		expect(listRule('vrrp_instance', field('vrrp_instance', 'unicast_peer'))([])).toBeNull();
	});

	it('asks for what the chosen mode needs, and only then', () => {
		const pass = field('vrrp_instance', 'auth_pass');
		expect(shown('vrrp_instance', pass, reads({}))).toBe(false);
		expect(shown('vrrp_instance', pass, reads({ auth_type: 'PASS' }))).toBe(true);
		expect(rule('vrrp_instance', pass)('')).toBe('validate.required');

		// keepalived cannot read a route without a device.
		const device = field('route', 'device');
		expect(shown('route', device, reads({ blackhole: '1' }))).toBe(false);
		expect(shown('route', device, reads({ blackhole: '0' }))).toBe(true);
		expect(rule('route', device)('')).toBe('validate.required');

		const key = field('peer', 'ssh_key');
		expect(shown('peer', key, reads({ sync: '1', sync_mode: 'receive' }))).toBe(false);
		expect(shown('peer', key, reads({ sync: '1', sync_mode: 'send' }))).toBe(true);
	});

	it('offers only what the router understands', () => {
		const keys = (kind: string) => schema[kind]!.map((f) => f.key);
		// The init script writes nb_get_retry, not retry; it never reads a route's
		// scope, and keepalived has no "fwmark" inside a virtual server.
		expect(keys('real_server')).toContain('nb_get_retry');
		expect(keys('route')).not.toContain('scope');
		expect(keys('virtual_server')).not.toContain('fwmark');
	});

	it('has a text for everything it puts on the page', () => {
		const keys = Object.values(tabs)
			.flat()
			.flatMap((kind) => [
				`kind_${kind}`,
				`help_${kind}`,
				`add_${kind}`,
				...groups[kind]!.flatMap((g) => (g.id ? [`group_${g.id}`] : [])),
				...schema[kind]!.flatMap((f) => [
					`field_${label(kind, f.key)}`,
					...(f.choices ?? []).filter((c) => named.has(c)).map((c) => `choice_${c}`),
				]),
			]);
		keys.push(...Object.keys(tabs).map((id) => `tab_${id}`), 'tab_status', 'tab_files');
		keys.push(...[...hints].map((id) => `hint_${id}`));
		const texts = en as Record<string, string>;
		expect(keys.filter((key) => !texts[`keepalived.${key}`])).toEqual([]);
	});

	it('shows every kind of entry and every field exactly once', () => {
		const placed = Object.values(tabs).flat();
		expect([...placed].sort()).toEqual(Object.keys(schema).sort());
		for (const kind of placed) {
			const keys = schema[kind]!.map((f) => f.key);
			expect(groups[kind]!.flatMap((g) => g.fields).sort()).toEqual([...keys].sort());
			for (const [key, value] of Object.entries(defaults[kind] ?? {}))
				expect(problem(field(kind, key), value)).toBeNull();
			if (kind !== 'globals') expect(columns[kind]?.length).toBeGreaterThan(0);
		}
	});
});
