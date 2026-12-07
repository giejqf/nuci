// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest';
vi.mock('@nuci/ui', async () => ({
	validators: await import('../../../packages/ui/src/validators.ts'),
}));
import { schema, valueOf, rowOf, validate, fieldOk } from './validate';
const values = (group: string) =>
	Object.fromEntries(
		schema.filter((f) => f.group === group).map((f) => [f.key, valueOf(f, undefined)]),
	);
const proposal = () => rowOf('modern', 'crypto_proposal', values('crypto_proposal'));
it('shares all 34 native fields and normalizes stock boolean/debug forms', () => {
	expect(schema).toHaveLength(34);
	expect(
		valueOf(
			schema.find((f) => f.key === 'uniqueids')!,
			'yes',
		),
	).toBe('1');
	expect(
		valueOf(
			schema.find((f) => f.key === 'debug')!,
			'0',
		),
	).toBe('none');
	expect(validate('globals', 'globals', values('globals'), [], [])).toBeNull();
});
it('requires safe credentials and concrete initiation endpoints', () => {
	const v = { ...values('tunnel'), psk: 'local-test-credential', right: '192.0.2.2' };
	expect(validate('peer', 'tunnel', v, [proposal()], [])).toBeNull();
	for (const psk of ['short', 'bad"quote', 'bad\\escape', 'bad\nline'])
		expect(validate('peer', 'tunnel', { ...v, psk }, [proposal()], [])).toBe('psk');
	expect(
		validate('peer', 'tunnel', { ...v, auto: 'start', right: '%any' }, [proposal()], []),
	).toBe('right');
});
it('keeps native proposal transfer semantics and rejects unresolved references', () => {
	const v = {
		...values('tunnel'),
		psk: 'local-test-credential',
		ike: 'modern',
		phase2alg: 'modern',
	};
	expect(validate('peer', 'tunnel', v, [proposal()], [])).toBeNull();
	expect(validate('peer', 'tunnel', { ...v, ike: 'missing' }, [proposal()], [])).toBe('ike');
	expect(
		validate('peer', 'tunnel', { ...v, phase2alg: 'modern\nmodern' }, [proposal()], []),
	).toBe('phase2alg');
	const p = proposal();
	p.values.encryption_algorithm = ['aes128', 'aes256'];
	expect(validate('peer', 'tunnel', v, [p], [])).toBe('ike');
});
it('guards referenced proposal edits and accepts multi-choice phase2-only proposals', () => {
	const v = { ...values('crypto_proposal'), encryption_algorithm: 'aes128\naes256' };
	expect(validate('modern', 'crypto_proposal', v, [], [])).toBeNull();
	const peer = rowOf('peer', 'tunnel', { ...values('tunnel'), ike: 'modern' });
	expect(validate('modern', 'crypto_proposal', v, [peer], [])).toBe('encryption_algorithm');
});
it('validates interface bindings, IKEv1 timing and safe selector forms', () => {
	const v = { ...values('tunnel'), psk: 'local-test-credential', interface: 'ipsec7' };
	expect(validate('peer', 'tunnel', v, [], [])).toBe('interface');
	expect(validate('peer', 'tunnel', v, [], ['ipsec7'])).toBeNull();
	expect(
		validate(
			'peer',
			'tunnel',
			{ ...v, ikev2: '0', dpdaction: 'restart', dpddelay: '30', dpdtimeout: '20' },
			[],
			['ipsec7'],
		),
	).toBe('dpdtimeout');
	const subnet = schema.find((f) => f.key === 'leftsubnets')!;
	expect(fieldOk(subnet, '192.0.2.0/24\n2001:db8::/64')).toBe(true);
	expect(fieldOk(subnet, '192.0.2.0/33')).toBe(false);
});
