// SPDX-License-Identifier: Apache-2.0
//
// Shared by TextField and TextArea. Text that fails its validator stays in the
// field and is never staged: an app page has its own copy of this package, so
// the host could not know that the staged value is wrong. The option goes back
// to what it was before the edit.

import type { UciValue } from '@nuci/uci';
import { asString, bindUci } from './binding.svelte';
import { getFormContext } from './form.svelte';
import type { Validator } from './validators';

interface Options {
	id: () => string;
	ref: () => string | undefined;
	validate: () => Validator | undefined;
	readonly: () => boolean;
	/** The bindable value used without a uci reference. */
	get: () => string;
	set: (value: string) => void;
}

export function textInput(o: Options) {
	const binding = bindUci(o.ref);
	const form = getFormContext();
	const bound = $derived(!!binding && !!o.ref());
	let touched = $state(false);
	/** The text that was not staged, for which option, and the value staged meanwhile. */
	let rejected = $state<{ ref?: string; text: string; staged: string } | null>(null);
	/** The value before this edit. */
	let before: { ref?: string; value: UciValue | undefined } | null = null;

	const staged = $derived(bound ? asString(binding?.value) : o.get());
	const kept = $derived(
		rejected && rejected.ref === o.ref() && rejected.staged === staged ? rejected.text : null,
	);
	const text = $derived(kept ?? staged);
	const error = $derived(o.validate()?.(text) ?? null);
	// Errors show once the field was used, has a value, or the form asked.
	const shown = $derived(touched || text !== '' || !!form?.revealed ? error : null);
	const locked = $derived(o.readonly() || (bound ? !binding?.writable || !binding.ready : false));

	$effect(() => {
		form?.report(o.id(), error);
		return () => form?.report(o.id(), null);
	});
	// The rule can change while the text stays (e.g. another type was chosen).
	$effect(() => {
		if (kept !== null && !error) stage(kept);
	});

	function stage(value: string) {
		rejected = null;
		binding?.set(value);
	}

	return {
		get text() {
			return text;
		},
		get error() {
			return shown;
		},
		get locked() {
			return locked;
		},
		input(value: string) {
			touched = true;
			if (!bound) return o.set(value);
			const ref = o.ref();
			if (before?.ref !== ref || !before) before = { ref, value: binding?.value };
			if (!o.validate()?.(value)) return stage(value);
			binding?.set(before.value ?? null);
			rejected = { ref, text: value, staged: asString(before.value) };
		},
		blur() {
			touched = true;
			before = null;
		},
	};
}
