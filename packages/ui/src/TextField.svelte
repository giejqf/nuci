<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Text input, optionally bound to a uci option: <TextField uci="network.lan.ipaddr" />.
	Without `uci`, use bind:value.
-->
<script lang="ts">
	import Field from './Field.svelte';
	import { uid } from './form.svelte';
	import { textInput } from './text-input.svelte';
	import type { SelectOption } from './types';
	import type { Validator } from './validators';

	interface Props {
		label: string;
		uci?: string;
		value?: string;
		description?: string;
		placeholder?: string;
		type?: 'text' | 'password' | 'number' | 'email' | 'url' | 'search';
		validate?: Validator;
		readonly?: boolean;
		/** Small control beside its label, for toolbars. */
		inline?: boolean;
		/** The whole width of <Fields>, for lists of addresses and other long values. */
		wide?: boolean;
		autocomplete?: HTMLInputElement['autocomplete'];
		maxlength?: number;
		/** Known values to pick from; anything else can still be typed. */
		suggestions?: SelectOption[];
		id?: string;
		testid?: string;
		/** Called with every new value (also without uci binding). */
		onchange?: (value: string) => void;
	}
	let {
		label,
		uci,
		value = $bindable(''),
		description,
		placeholder,
		type = 'text',
		validate,
		readonly = false,
		inline = false,
		wide = false,
		autocomplete,
		maxlength,
		suggestions = [],
		id = uid('field'),
		testid,
		onchange,
	}: Props = $props();

	const field = textInput({
		id: () => id,
		ref: () => uci,
		validate: () => validate,
		readonly: () => readonly,
		get: () => value,
		set: (v) => (value = v),
	});

	function oninput(e: Event) {
		const v = (e.currentTarget as HTMLInputElement).value;
		field.input(v);
		onchange?.(v);
	}
</script>

<Field {id} {label} {description} error={field.error} {inline} {wide}>
	<input
		{id}
		class="input {inline ? 'input-sm w-full sm:w-64' : 'w-full'}"
		class:input-error={!!field.error}
		{type}
		{placeholder}
		{autocomplete}
		{maxlength}
		list={suggestions.length ? `${id}-list` : undefined}
		value={field.text}
		readonly={field.locked}
		data-uci={uci}
		aria-invalid={!!field.error}
		aria-describedby={field.error ? `${id}-error` : description ? `${id}-desc` : undefined}
		data-testid={testid}
		{oninput}
		onblur={field.blur}
	/>
	{#if suggestions.length}
		<datalist id="{id}-list">
			{#each suggestions as s (s.value)}<option value={s.value}>{s.label}</option>{/each}
		</datalist>
	{/if}
</Field>
