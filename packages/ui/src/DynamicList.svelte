<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Editable list of strings, e.g. a uci `list server`. -->
<script lang="ts">
	import { Plus, X } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { asList, bindUci } from './binding.svelte';
	import { getFormContext, uid } from './form.svelte';
	import type { Validator } from './validators';

	interface Props {
		label: string;
		uci?: string;
		values?: string[];
		description?: string;
		placeholder?: string;
		validate?: Validator;
		readonly?: boolean;
		id?: string;
		testid?: string;
	}
	let {
		label,
		uci,
		values = $bindable([]),
		description,
		placeholder,
		validate,
		readonly = false,
		id = uid('list'),
		testid,
	}: Props = $props();

	const binding = bindUci(() => uci);
	const form = getFormContext();
	const stored = $derived(binding && uci ? asList(binding.value) : values);
	/** An edited entry that is not valid stays here and is not staged. */
	let rejected = $state<{ ref?: string; index: number; text: string } | null>(null);
	const kept = $derived(rejected && rejected.ref === uci ? rejected : null);
	const items = $derived(stored.map((v, i) => (kept?.index === i ? kept.text : v)));
	const locked = $derived(
		readonly || (binding && uci ? !binding.writable || !binding.ready : false),
	);
	let draft = $state('');
	const draftError = $derived(draft.trim() && validate ? validate(draft.trim()) : null);
	const itemErrors = $derived(items.map((v) => (validate ? validate(v) : null)));

	const error = $derived(draftError ?? itemErrors.find((e) => e) ?? null);

	$effect(() => {
		form?.report(id, error);
		return () => form?.report(id, null);
	});

	function write(next: string[]) {
		rejected = null;
		if (binding && uci) binding.set(next);
		else values = next;
	}

	function change(index: number, text: string) {
		const v = text.trim();
		if (v && validate?.(v)) rejected = { ref: uci, index, text: v };
		else write(stored.map((x, i) => (i === index ? v : x)).filter((x) => x !== ''));
	}

	/**
	 * An entry that was typed but not added would be lost. The new row moves what
	 * is below it, so if a click took the focus, wait until it reached its target.
	 */
	let pressed = false;
	function leave() {
		if (pressed) window.addEventListener('click', add, { once: true, capture: true });
		else add();
	}

	function add() {
		const v = draft.trim();
		if (!v || draftError) return;
		write([...stored, v]);
		draft = '';
	}
</script>

<svelte:window
	onpointerdowncapture={() => (pressed = true)}
	onpointerupcapture={() => (pressed = false)}
	onpointercancelcapture={() => (pressed = false)}
/>

<div class="fieldset" role="group" aria-labelledby="{id}-label" data-testid={testid}>
	<span class="fieldset-legend" id="{id}-label">{label}</span>
	<div class="nuci-control">
		<ul class="flex flex-col gap-1">
			{#each items as item, i (i)}
				<li class="join w-full">
					<input
						class="input join-item w-full"
						class:input-error={!!itemErrors[i]}
						value={item}
						readonly={locked}
						data-uci={uci}
						aria-label="{label} {i + 1}"
						aria-invalid={!!itemErrors[i]}
						onchange={(e) => change(i, (e.currentTarget as HTMLInputElement).value)}
					/>
					<button
						type="button"
						class="btn join-item"
						disabled={locked}
						aria-label={t('ui.list.remove', { item })}
						onclick={() => write(stored.filter((_, j) => j !== i))}
					>
						<X size={16} aria-hidden="true" />
					</button>
				</li>
			{/each}
			{#if !locked}
				<li class="join w-full">
					<input
						{id}
						class="input join-item w-full"
						class:input-error={!!draftError}
						{placeholder}
						aria-label={t('ui.list.new', { label })}
						aria-invalid={!!draftError}
						bind:value={draft}
						onblur={leave}
						onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), add())}
					/>
					<button
						type="button"
						class="btn join-item"
						aria-label={t('ui.list.add')}
						disabled={!draft.trim() || !!draftError}
						onclick={add}
					>
						<Plus size={16} aria-hidden="true" />
					</button>
				</li>
			{/if}
		</ul>
		{#if error}
			<p class="label text-error whitespace-normal" role="alert">{t(error)}</p>
		{:else if description}
			<p class="label whitespace-normal">{description}</p>
		{/if}
	</div>
</div>
