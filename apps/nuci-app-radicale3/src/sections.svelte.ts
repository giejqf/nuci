// SPDX-License-Identifier: Apache-2.0
//
// The stock /etc/config/radicale3 has no sections at all, and a field can only
// be bound to a section that exists. A draft stands in for each missing one:
// editable, but not a change until its first value is set.

import { getNuciContext } from '@nuci/ui';
import { onDestroy, untrack } from 'svelte';

const hasOptions = (section: object) => Object.keys(section).some((key) => !key.startsWith('.'));

/** Call while the component initialises. */
export function draftSections(config: string, type: string, names: readonly string[]): void {
	const ctx = getNuciContext();
	const uci = ctx.uci;
	let drafts: string[] = [];

	$effect(() => {
		if (!uci.isLoaded(config) || uci.busy || !(ctx.canWrite?.(config) ?? true)) return;
		for (const name of names) {
			const section = uci.getSection(config, name);
			if (!section) {
				drafts.push(name);
				untrack(() => uci.add(config, type, name, {}, { draft: true }));
			} else if (drafts.includes(name) && hasOptions(section)) {
				drafts = drafts.filter((n) => n !== name);
				untrack(() => uci.confirmDraft?.(config, name));
			}
		}
	});
	onDestroy(() => {
		for (const name of drafts) uci.remove(config, name);
	});
}
