// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await vi.importActual('../../../packages/ui/src/validators.ts'),
}));
import en from './en.json';
import {
	check,
	checkList,
	conflict,
	fieldOk,
	HINTS,
	listKinds,
	nameOk,
	rowOf,
	schema,
	valueOf,
	words,
} from './validate';

const messages: Record<string, string> = en;
const field = (key: string) => schema.find((f) => f.key === key)!;
const row = (id: string, group: string, values: Record<string, string> = {}) =>
	rowOf(id, group, {
		...Object.fromEntries(
			schema.filter((f) => f.group === group).map((f) => [f.key, valueOf(f, undefined)]),
		),
		...values,
	});
const tunnel = (values: Record<string, string> = {}, id = 'peer') =>
	row(id, 'tunnel', { psk: 'local-test-credential', ...values });
const modern = row('modern', 'crypto_proposal');

it('shares all 34 native fields and normalizes stock boolean/debug forms', () => {
	expect(schema).toHaveLength(34);
	expect(valueOf(field('uniqueids'), 'yes')).toBe('1');
	expect(valueOf(field('debug'), '0')).toBe('none');
	for (const f of schema)
		expect(fieldOk({ ...f, required: false }, valueOf(f, undefined))).toBe(true);
	for (const key of HINTS) {
		expect(field(key), key).toBeTruthy();
		expect(messages[`lswan.hint_${key}`], key).toBeTruthy();
	}
});
it('refuses line breaks and other unsafe text in every field, with a message', () => {
	for (const f of schema.filter((f) => !['flag', 'enum'].includes(f.kind))) {
		const rule = listKinds.includes(f.kind) ? checkList(f) : check(f);
		for (const bad of ['"x', '1\n"2', 'a;\nconn b']) {
			const message = listKinds.includes(f.kind)
				? (rule as ReturnType<typeof checkList>)(words(bad))
				: (rule as ReturnType<typeof check>)(bad);
			expect(message, `${f.key} ${bad}`).toBeTruthy();
			expect(messages[message!], f.key).toBeTruthy();
		}
	}
	for (const psk of ['short', 'bad"quote', 'bad\\escape', 'bad\nline', 'long-enough\n'])
		expect(check(field('psk'))(psk)).toBe('lswan.err_secret');
	for (const name of ['', '1st', 'a-b', 'a\n', 'a'.repeat(33)]) expect(nameOk(name)).toBe(false);
	expect(nameOk('branch_office')).toBe(true);
});
it('requires credentials and concrete initiation endpoints', () => {
	expect(conflict(tunnel({ right: '192.0.2.2' }), [modern], [])).toBeNull();
	expect(conflict(tunnel({ psk: '' }), [], [])).toBe('lswan.issue_psk');
	expect(conflict(tunnel({ psk: '', authby: 'rsasig' }), [], [])).toBeNull();
	expect(conflict(tunnel({ auto: 'start', right: '%any' }), [], [])).toBe('lswan.issue_wildcard');
	expect(conflict(tunnel({ right: '%defaultroute' }), [], [])).toBe('lswan.issue_default_route');
	expect(conflict(tunnel({ left: '' }), [], [])).toBe('lswan.issue_left');
});
it('keeps native proposal transfer semantics and rejects unresolved references', () => {
	const v = { ike: 'modern', phase2alg: 'modern' };
	expect(conflict(tunnel(v), [modern], [])).toBeNull();
	expect(conflict(tunnel({ ...v, ike: 'missing' }), [modern], [])).toBe('lswan.issue_reference');
	expect(conflict(tunnel({ ...v, phase2alg: 'modern\nmodern' }), [modern], [])).toBe(
		'lswan.issue_phase2_single',
	);
	const wide = row('modern', 'crypto_proposal', { encryption_algorithm: 'aes128\naes256' });
	expect(conflict(tunnel(v), [wide], [])).toBe('lswan.issue_ike_single');
	expect(conflict(tunnel({ phase2alg: 'modern' }), [wide], [])).toBeNull();
});
it('guards referenced proposal edits and accepts multi-choice phase2-only proposals', () => {
	const wide = row('modern', 'crypto_proposal', { encryption_algorithm: 'aes128\naes256' });
	expect(conflict(wide, [modern], [])).toBeNull();
	expect(conflict(wide, [modern, tunnel({ phase2alg: 'modern' })], [])).toBeNull();
	expect(conflict(wide, [modern, tunnel({ ike: 'modern' })], [])).toBe('lswan.issue_ike_single');
	expect(checkList(field('hash_algorithm'))([])).toBe('lswan.err_choices');
});
it('validates interface bindings, IKEv1 timing and selector combinations', () => {
	expect(conflict(tunnel({ interface: 'ipsec7' }), [], [])).toBe('lswan.issue_binding');
	expect(conflict(tunnel({ interface: 'ipsec7' }), [], ['ipsec7'])).toBeNull();
	const timing = { dpddelay: '30', dpdtimeout: '20' };
	expect(conflict(tunnel({ ...timing, ikev2: '0' }), [], [])).toBe('lswan.issue_ordering');
	expect(conflict(tunnel(timing), [], [])).toBeNull();
	const subnets = Array.from({ length: 16 }, (_, i) => `192.0.2.${i}/32`).join('\n');
	const wide = (id: string) => tunnel({ leftsubnets: subnets, rightsubnets: subnets }, id);
	expect(conflict(wide('b'), [wide('a'), wide('b')], [])).toBeNull();
	expect(conflict(wide('c'), [wide('a'), wide('b')], [])).toBe('lswan.issue_pairs');
	const subnet = field('leftsubnets');
	expect(fieldOk(subnet, '192.0.2.0/24\n2001:db8::/64')).toBe(true);
	expect(fieldOk(subnet, '192.0.2.0/33')).toBe(false);
});
