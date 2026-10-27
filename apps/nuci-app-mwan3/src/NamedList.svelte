<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Table of the named uci sections of one type with add / edit (in a modal) /
	delete. SectionList creates anonymous sections, but mwan3 refers to its
	sections by name (an interface section must carry the netifd interface's
	name; members and policies are looked up by name), so a new entry first
	asks for its name. Nothing is staged until the editor is confirmed.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ArrowDown, ArrowUp, Eye, Pencil, Plus, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import type { UciValue } from '@nuci/app-sdk';
	import { Form, getNuciContext, Modal, Select, TextField, type SelectOption } from '@nuci/ui';

	interface Column {
		key: string;
		label: string;
		format: (name: string) => string;
	}

	interface Props {
		config: string;
		type: string;
		columns: Column[];
		editor: Snippet<[string]>;
		/** A free name typed by the user, or one of `choices` (a netifd interface). */
		nameKind: 'text' | 'choice';
		/** Validator for typed names (returns an i18n key) and the dialog texts. */
		validateName?: (name: string) => string | null;
		choices?: SelectOption[];
		nameLabel: string;
		nameHelp?: string;
		addLabel: string;
		editTitle: string;
		empty: string;
		/** Values for a new section, given its name. */
		defaults?: (name: string) => Record<string, UciValue>;
		/** Suggested name for the add dialog. */
		suggest?: () => string;
		/** Called after a section was removed (clean up references). */
		onremove?: (name: string) => void;
		/** Offer move up / down (the order of the sections matters). */
		movable?: boolean;
		testid: string;
	}
	let {
		config,
		type,
		columns,
		editor,
		nameKind,
		validateName,
		choices = [],
		nameLabel,
		nameHelp,
		addLabel,
		editTitle,
		empty,
		defaults,
		suggest,
		onremove,
		movable = false,
		testid,
	}: Props = $props();

	const uci = getNuciContext().uci;
	const writable = $derived(getNuciContext().canWrite?.(config) ?? true);
	const rows = $derived(uci.sections(config, type).map((s) => s['.name']));

	let asking = $state(false);
	let newName = $state('');
	let nameForm = $state<{ reveal(): boolean }>();
	let nameValid = $state(true);

	let editing = $state<string | null>(null);
	let isNew = $state(false);
	let open = $state(false);
	let form = $state<{ reveal(): boolean }>();

	function ask() {
		newName = nameKind === 'choice' ? (choices[0]?.value ?? '') : (suggest?.() ?? '');
		asking = true;
	}

	function create() {
		if (nameForm && !nameForm.reveal()) return;
		if (!newName) return;
		editing = uci.add(config, type, newName, defaults?.(newName) ?? {}, { draft: true });
		isNew = true;
		asking = false;
		open = true;
	}

	function done() {
		if (form && !form.reveal()) return;
		if (isNew && editing) uci.confirmDraft?.(config, editing);
		close();
	}

	// Leaving the page with the dialog open discards the draft.
	$effect(() => () => {
		if (isNew && editing) uci.remove(config, editing);
	});

	function edit(name: string) {
		editing = name;
		isNew = false;
		open = true;
	}

	function cancel() {
		if (isNew && editing) uci.remove(config, editing);
		close();
	}

	function close() {
		open = false;
		editing = null;
		isNew = false;
	}

	function remove(name: string) {
		uci.remove(config, name);
		onremove?.(name);
	}

	// Swap with the neighbour of the same type; the order of the whole config is staged.
	function move(name: string, by: -1 | 1) {
		const i = rows.indexOf(name);
		const other = rows[i + by];
		if (!other) return;
		const all = uci.sections(config).map((s) => s['.name']);
		const a = all.indexOf(name);
		const b = all.indexOf(other);
		[all[a], all[b]] = [all[b]!, all[a]!];
		uci.order(config, all);
	}
</script>

<div class="flex flex-col gap-2" data-testid={testid}>
	<!-- Scrollable region: focusable so keyboard users can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="overflow-x-auto" role="region" tabindex="0" aria-label={t('ui.table.region')}>
		<table class="table-sm nuci-stack table">
			<thead>
				<tr>
					{#each columns as c (c.key)}<th>{c.label}</th>{/each}
					<th class="text-right"><span class="sr-only">{t('ui.actions')}</span></th>
				</tr>
			</thead>
			<tbody>
				{#each rows as name, i (name)}
					<tr data-section={name}>
						{#each columns as c (c.key)}<td
								class="font-mono text-xs"
								data-label={c.label}>{c.format(name)}</td
							>{/each}
						<td class="text-right whitespace-nowrap">
							{#if movable && writable}
								<button
									type="button"
									class="btn btn-ghost btn-xs"
									disabled={i === 0}
									aria-label={t('mwan3.move_up', { name })}
									onclick={() => move(name, -1)}
								>
									<ArrowUp size={14} aria-hidden="true" />
								</button>
								<button
									type="button"
									class="btn btn-ghost btn-xs"
									disabled={i === rows.length - 1}
									aria-label={t('mwan3.move_down', { name })}
									onclick={() => move(name, 1)}
								>
									<ArrowDown size={14} aria-hidden="true" />
								</button>
							{/if}
							<button
								type="button"
								class="btn btn-ghost btn-xs"
								aria-label={t(writable ? 'ui.edit_entry' : 'ui.view_entry', {
									name,
								})}
								onclick={() => edit(name)}
							>
								{#if writable}<Pencil size={14} aria-hidden="true" />{:else}<Eye
										size={14}
										aria-hidden="true"
									/>{/if}
							</button>
							{#if writable}
								<button
									type="button"
									class="btn btn-ghost btn-xs"
									aria-label={t('ui.delete_entry', { name })}
									onclick={() => remove(name)}
								>
									<Trash2 size={14} aria-hidden="true" />
								</button>
							{/if}
						</td>
					</tr>
				{:else}
					<tr
						><td
							colspan={columns.length + 1}
							class="text-base-content/70 py-4 text-center">{empty}</td
						></tr
					>
				{/each}
			</tbody>
		</table>
	</div>
	{#if writable}
		<div>
			<button type="button" class="btn btn-sm" onclick={ask} data-testid="{testid}-add">
				<Plus size={16} aria-hidden="true" />{addLabel}
			</button>
		</div>
	{/if}
</div>

<Modal bind:open={asking} title={addLabel} testid="{testid}-name-dialog">
	<Form bind:valid={nameValid} bind:this={nameForm} onsubmit={create}>
		{#if nameKind === 'choice'}
			<Select
				label={nameLabel}
				description={nameHelp}
				options={choices}
				bind:value={newName}
				testid="{testid}-name"
			/>
		{:else}
			<TextField
				label={nameLabel}
				description={nameHelp}
				bind:value={newName}
				validate={validateName}
				testid="{testid}-name"
			/>
		{/if}
	</Form>
	{#snippet actions()}
		<button type="button" class="btn btn-ghost" onclick={() => (asking = false)}
			>{t('ui.cancel')}</button
		>
		<button
			type="button"
			class="btn btn-primary"
			disabled={!nameValid || !newName}
			onclick={create}
			data-testid="{testid}-create">{t('mwan3.next')}</button
		>
	{/snippet}
</Modal>

<Modal bind:open title={editTitle} onclose={cancel} testid="{testid}-editor">
	{#if editing}
		<Form bind:this={form}>
			{@render editor(editing)}
		</Form>
	{/if}
	{#snippet actions()}
		<button type="button" class="btn btn-ghost" onclick={cancel}
			>{isNew ? t('ui.cancel') : t('ui.close')}</button
		>
		<button type="button" class="btn btn-primary" onclick={done} data-testid="{testid}-done"
			>{t('ui.done')}</button
		>
	{/snippet}
</Modal>
