<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- File chooser. The chosen files go to `onfiles`; nothing is uploaded here. -->
<script lang="ts">
	import Field from './Field.svelte';
	import { uid } from './form.svelte';

	interface Props {
		label: string;
		accept?: string;
		multiple?: boolean;
		description?: string;
		error?: string | null;
		disabled?: boolean;
		id?: string;
		testid?: string;
		onfiles: (files: File[]) => void;
	}
	let {
		label,
		accept,
		multiple = false,
		description,
		error = null,
		disabled = false,
		id = uid('file'),
		testid,
		onfiles,
	}: Props = $props();
	let input: HTMLInputElement | undefined = $state();

	/** Forget the chosen file, so choosing it again reports it again. */
	export function reset() {
		if (input) input.value = '';
	}
</script>

<Field {id} {label} {description} {error}>
	<input
		bind:this={input}
		{id}
		type="file"
		class="file-input w-full"
		{accept}
		{multiple}
		{disabled}
		aria-describedby={error ? `${id}-error` : description ? `${id}-desc` : undefined}
		data-testid={testid}
		onchange={(e) => onfiles([...((e.currentTarget as HTMLInputElement).files ?? [])])}
	/>
</Field>
