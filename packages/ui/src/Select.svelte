<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { asString, bindUci } from './binding.svelte';
	import Field from './Field.svelte';
	import { getFormContext, uid } from './form.svelte';
	import type { SelectOption } from './types';
	import type { Validator } from './validators';

	interface Props {
		label: string;
		options: SelectOption[];
		uci?: string;
		value?: string;
		description?: string;
		/** Shown while the option is unset (the backend's default). */
		placeholder?: string;
		/** The option that applies while the uci option is unset; choosing it unsets it. */
		default?: string;
		validate?: Validator;
		readonly?: boolean;
		/** Small control beside its label, for toolbars. */
		inline?: boolean;
		id?: string;
		testid?: string;
		onchange?: (value: string) => void;
	}
	let {
		label,
		options,
		uci,
		value = $bindable(''),
		description,
		placeholder,
		default: dflt,
		validate,
		readonly = false,
		inline = false,
		id = uid('select'),
		testid,
		onchange,
	}: Props = $props();

	const binding = bindUci(() => uci);
	const form = getFormContext();
	let touched = $state(false);
	const current = $derived((binding && uci ? asString(binding.value) : value) || (dflt ?? ''));
	const locked = $derived(
		readonly || (binding && uci ? !binding.writable || !binding.ready : false),
	);

	const problem = $derived(validate ? validate(current) : null);
	const error = $derived(touched || current !== '' || form?.revealed ? problem : null);
	$effect(() => {
		form?.report(id, problem);
		return () => form?.report(id, null);
	});

	const optional = $derived(!!uci && !!placeholder && !validate?.(''));

	function change(e: Event) {
		const v = (e.currentTarget as HTMLSelectElement).value;
		if (binding && uci)
			binding.set(v === '' || (v === dflt && binding.baseValue === undefined) ? null : v);
		else value = v;
		onchange?.(v);
	}
</script>

<Field {id} {label} {description} {error} {inline}>
	<select
		{id}
		class="select {inline ? 'select-sm w-auto min-w-0' : 'w-full'}"
		class:select-error={!!error}
		value={current}
		disabled={locked}
		data-uci={uci}
		data-testid={testid}
		aria-invalid={!!error}
		aria-describedby={error ? `${id}-error` : description ? `${id}-desc` : undefined}
		onchange={change}
		onblur={() => (touched = true)}
	>
		{#if !options.some((o) => o.value === '')}
			<!-- Unset. An optional uci option can go back to it. -->
			{#if current === ''}<option value="" disabled={!optional}>{placeholder ?? ''}</option>
			{:else if optional}<option value="">{placeholder}</option>{/if}
		{/if}
		{#if current !== '' && !options.some((o) => o.value === current)}
			<!-- A value this list does not know: show it, never hide it. -->
			<option value={current}>{current}</option>
		{/if}
		{#each options as o (o.value)}
			<option value={o.value}>{o.label}</option>
		{/each}
	</select>
</Field>
