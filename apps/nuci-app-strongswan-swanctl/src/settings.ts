// SPDX-License-Identifier: Apache-2.0
import type { getNuciContext, SelectOption } from '@nuci/ui';
import { t } from '@nuci/i18n';
import { isInsecure, type Proposal } from './algorithms';

type Uci = ReturnType<typeof getNuciContext>['uci'];

export const list = (v: unknown): string[] =>
	Array.isArray(v)
		? v.map(String)
		: String(v ?? '')
				.split(/\s+/)
				.filter(Boolean);

export function proposalOf(uci: Uci, id: string): Proposal {
	const text = (option: string) => String(uci.get('ipsec', id, option) ?? '');
	return {
		esp: text('is_esp') === '1',
		encryption: text('encryption_algorithm'),
		hash: text('hash_algorithm'),
		group: text('dh_group'),
		prf: text('prf_algorithm'),
	};
}

export const proposalText = (p: Proposal) =>
	[p.encryption, p.hash, p.esp ? '' : p.prf, p.group].filter(Boolean).join(' · ') || '—';

/** Proposals for connections (IKE) or tunnels (ESP), to choose from. */
export const proposalOptions = (uci: Uci, esp: boolean): SelectOption[] =>
	uci
		.sections('ipsec', 'crypto_proposal')
		.map((s) => ({ name: s['.name'], proposal: proposalOf(uci, s['.name']) }))
		.filter(({ proposal }) => proposal.esp === esp)
		.map(({ name, proposal }) => ({
			value: name,
			label: `${name} (${proposalText(proposal)})`,
		}));

export const algorithms = (names: string[]): SelectOption[] =>
	names.map((name) => ({
		value: name,
		label: isInsecure(name) ? t('app.strongswan.insecure', { name }) : name,
	}));
