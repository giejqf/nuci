<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Multi-choice from a fixed set of options, stored as a uci list. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { asList, bindUci } from './binding.svelte';
	import { getFormContext, uid } from './form.svelte';
	import type { SelectOption } from './types';

	interface Props {
		label: string;
		options: SelectOption[];
		uci?: string;
		values?: string[];
		description?: string;
		/** Returns an i18n key when the selection is not acceptable (e.g. empty). */
		validate?: (values: string[]) => string | null;
		readonly?: boolean;
		testid?: string;
		/** Called with the new selection (also without uci binding). */
		onchange?: (values: string[]) => void;
	}
	let {
		label,
		options,
		uci,
		values = $bindable([]),
		description,
		validate,
		readonly = false,
		testid,
		onchange,
	}: Props = $props();

	const binding = bindUci(() => uci);
	const form = getFormContext();
	const labelId = uid('options');
	let touched = $state(false);
	const selected = $derived(binding && uci ? asList(binding.value) : values);
	const locked = $derived(
		readonly || (binding && uci ? !binding.writable || !binding.ready : false),
	);

	/** With stored values that are not on offer (any more): they can be unticked, not lost. */
	const shown = $derived([
		...options,
		...selected
			.filter((v) => !options.some((o) => o.value === v))
			.map((v) => ({ value: v, label: v })),
	]);
	/** Many options line up in columns as wide as the longest label (CJK counts double). */
	const columnWidth = $derived(
		6 + Math.max(0, ...shown.map((o) => o.label.replace(/[\u2e80-\uffff]/g, 'xx').length)),
	);
	const problem = $derived(validate ? validate(selected) : null);
	const error = $derived(touched || form?.revealed ? problem : null);
	$effect(() => {
		form?.report(labelId, problem);
		return () => form?.report(labelId, null);
	});

	function toggle(v: string, on: boolean) {
		touched = true;
		const next = on ? [...selected, v] : selected.filter((x) => x !== v);
		const ordered = shown.map((o) => o.value).filter((x) => next.includes(x));
		if (binding && uci) binding.set(ordered);
		else values = ordered;
		onchange?.(ordered);
	}
</script>

<div class="fieldset" role="group" aria-labelledby={labelId} data-testid={testid}>
	<span class="fieldset-legend" id={labelId}>{label}</span>
	<div class="nuci-control">
		<div
			class="gap-x-4 gap-y-1 {shown.length > 4 ? 'grid' : 'flex flex-wrap'}"
			style:grid-template-columns="repeat(auto-fill, minmax(min(100%, {columnWidth}ch), 1fr))"
		>
			{#each shown as o (o.value)}
				<label class="label cursor-pointer gap-2">
					<input
						type="checkbox"
						class="checkbox checkbox-sm"
						checked={selected.includes(o.value)}
						disabled={locked}
						data-uci={uci}
						aria-invalid={!!error}
						onchange={(e) =>
							toggle(o.value, (e.currentTarget as HTMLInputElement).checked)}
					/>
					<span class="text-base-content">{o.label}</span>
				</label>
			{/each}
		</div>
		{#if error}<p class="label text-error whitespace-normal" role="alert">{t(error)}</p>
		{:else if description}<p class="label whitespace-normal">{description}</p>{/if}
	</div>
</div>
