<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Multi-line text, optionally bound to a uci option. Without `uci`, use
	bind:value. Monospaced: on a router this is a file, a key or a list.
-->
<script lang="ts">
	import Field from './Field.svelte';
	import { uid } from './form.svelte';
	import { textInput } from './text-input.svelte';
	import type { Validator } from './validators';

	interface Props {
		label: string;
		uci?: string;
		value?: string;
		description?: string;
		placeholder?: string;
		rows?: number;
		validate?: Validator;
		readonly?: boolean;
		maxlength?: number;
		/** Wrap long lines (off for files where columns matter). */
		wrap?: boolean;
		id?: string;
		testid?: string;
		onchange?: (value: string) => void;
	}
	let {
		label,
		uci,
		value = $bindable(''),
		description,
		placeholder,
		rows = 8,
		validate,
		readonly = false,
		maxlength,
		wrap = true,
		id = uid('textarea'),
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
		const v = (e.currentTarget as HTMLTextAreaElement).value;
		field.input(v);
		onchange?.(v);
	}
</script>

<Field {id} {label} {description} error={field.error} wide>
	<textarea
		{id}
		class="textarea w-full font-mono text-xs leading-relaxed"
		class:textarea-error={!!field.error}
		class:overflow-x-auto={!wrap}
		wrap={wrap ? 'soft' : 'off'}
		{rows}
		{placeholder}
		{maxlength}
		spellcheck="false"
		autocapitalize="off"
		value={field.text}
		readonly={field.locked}
		data-uci={uci}
		aria-invalid={!!field.error}
		aria-describedby={field.error ? `${id}-error` : description ? `${id}-desc` : undefined}
		data-testid={testid}
		{oninput}
		onblur={field.blur}></textarea>
</Field>
