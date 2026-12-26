// SPDX-License-Identifier: Apache-2.0
//
// Entries of /etc/config/keepalived refer to each other by their "name" option.
import type { SelectOption, getNuciContext } from '@nuci/ui';
import { schema } from './validate';

type Uci = ReturnType<typeof getNuciContext>['uci'];

export const list = (v: unknown): string[] =>
	Array.isArray(v)
		? v.map(String)
		: String(v ?? '')
				.split(/\s+/)
				.filter(Boolean);

/** "vip" alone says little: show the address it stands for, too. */
export function entryLabel(uci: Uci, kind: string, name: string): string {
	const entry = uci.sections('keepalived', kind).find((s) => s.name === name);
	const address = String(entry?.address ?? entry?.ipaddr ?? '');
	return address ? `${name} (${address})` : name;
}

export const entryNames = (uci: Uci, kind: string): SelectOption[] =>
	uci
		.sections('keepalived', kind)
		.map((s) => String(s.name ?? ''))
		.filter((name) => name !== '')
		.map((name) => ({ value: name, label: entryLabel(uci, kind, name) }));

/** Whether another entry names this one. */
export const inUse = (uci: Uci, kind: string, name: string): boolean =>
	name !== '' &&
	uci
		.sections('keepalived')
		.some((s) =>
			(schema[s['.type']] ?? []).some((f) => f.ref === kind && list(s[f.key]).includes(name)),
		);
