<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Table of uci sections of one type with add / edit (in a modal) / delete.
	Everything is staged through the uci store; cancelling discards a new entry
	and undoes the edits of an existing one. `editor` renders the fields for a
	section name. With `named`, a new entry first gets the name that other
	sections refer to it by.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ArrowDown, ArrowUp, Eye, Pencil, Plus, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import type { UciValue } from '@nuci/uci';
	import { asString } from './binding.svelte';
	import Button from './Button.svelte';
	import { getNuciContext } from './context';
	import { hasLongWord } from './format';
	import Form from './Form.svelte';
	import Modal from './Modal.svelte';
	import Select from './Select.svelte';
	import TextField from './TextField.svelte';
	import { toasts } from './toast.svelte';
	import type { SelectOption } from './types';
	import { all, required, type Validator } from './validators';

	interface Column {
		option: string;
		/** Unique key when two columns read the same option. */
		key?: string;
		label: string;
		format?: (value: UciValue | undefined, section: string) => string;
		/** Monospaced, for addresses, ports, paths and keys. */
		mono?: boolean;
	}

	interface NamedSections {
		label: string;
		description?: string;
		placeholder?: string;
		validate?: Validator;
		/** Choose from these (e.g. the network interfaces) instead of typing. */
		options?: SelectOption[];
		/** A free name to start with. */
		suggest?: () => string;
	}

	interface Props {
		config: string;
		type: string;
		columns: Column[];
		editor: Snippet<[string]>;
		/** Renders a cell (column, section, its text) in place of the text, e.g. as a <Badge>. */
		cell?: Snippet<[Column, string, string]>;
		/** Extra buttons per row (before edit and delete). */
		rowActions?: Snippet<[string]>;
		/** Values for a new section (e.g. defaults). */
		defaults?: Record<string, UciValue>;
		addLabel?: string;
		editTitle?: string;
		empty?: string;
		/** Hide sections (e.g. ones managed elsewhere). */
		filter?: (section: string) => boolean;
		/** Sections are created with a name chosen in the dialog, not anonymously. */
		named?: NamedSections;
		/** Offer to move entries, where their order matters. */
		movable?: boolean;
		/** Text to show instead of deleting, e.g. because the entry is in use. */
		canRemove?: (section: string) => string | null;
		/** Called after a delete, to drop references to the entry. */
		onremove?: (section: string) => void;
		/** Called first when a dialog is cancelled, to undo what else it staged. */
		oncancel?: (section: string) => void;
		testid?: string;
	}
	let {
		config,
		type,
		columns,
		editor,
		cell,
		rowActions,
		defaults,
		addLabel,
		editTitle,
		empty,
		filter,
		named,
		movable = false,
		canRemove,
		onremove,
		oncancel,
		testid,
	}: Props = $props();

	const ctx = getNuciContext();
	const uci = ctx.uci;
	let editing = $state<string | null>(null);
	let isNew = $state(false);
	let open = $state(false);
	let name = $state('');
	let form = $state<{ reveal(): boolean }>();
	/** An existing entry as it was when its dialog opened. */
	let before: Record<string, UciValue> = {};

	const writable = $derived(ctx.canWrite?.(config) ?? true);
	const rows = $derived(uci.sections(config, type).filter((s) => !filter || filter(s['.name'])));

	const validName: Validator = (v) =>
		!/^[A-Za-z0-9_]+$/.test(v)
			? 'validate.section_name'
			: uci.getSection(config, v)
				? 'validate.name_taken'
				: null;
	const nameRule = $derived(
		all(required, ...(named?.validate ? [named.validate] : []), validName),
	);

	const options = (section: string) =>
		Object.fromEntries(
			Object.entries(uci.getSection(config, section) ?? {}).filter(
				([key]) => !key.startsWith('.'),
			),
		) as Record<string, UciValue>;

	// A new entry is a draft until Done: the dialog stages nothing before.
	function add() {
		editing = uci.add(config, type, undefined, defaults ?? {}, { draft: true });
		name = named?.suggest?.() ?? '';
		isNew = true;
		open = true;
	}

	function done() {
		if (form && !form.reveal()) return;
		if (isNew && editing) {
			if (named) {
				const values = options(editing);
				uci.remove(config, editing);
				uci.add(config, type, name, values);
			} else uci.confirmDraft?.(config, editing);
		}
		close();
	}

	// Leaving the page with the dialog open discards the draft.
	$effect(() => () => {
		if (isNew && editing) uci.remove(config, editing);
	});

	function edit(section: string) {
		before = options(section);
		editing = section;
		isNew = false;
		open = true;
	}

	function cancel() {
		if (editing) oncancel?.(editing);
		if (isNew && editing) uci.remove(config, editing);
		else if (editing && writable) {
			const now = options(editing);
			for (const key of new Set([...Object.keys(before), ...Object.keys(now)]))
				// Not as strings: ['a b'] and ['a', 'b'] differ.
				if (JSON.stringify(now[key]) !== JSON.stringify(before[key]))
					uci.set(config, editing, key, before[key] ?? null);
		}
		close();
	}

	function close() {
		open = false;
		editing = null;
		isNew = false;
	}

	function remove(section: string) {
		const reason = canRemove?.(section);
		if (reason) return toasts.error(reason);
		uci.remove(config, section);
		onremove?.(section);
	}

	function move(index: number, by: 1 | -1) {
		// Swap the two in the order of the whole config: sections of other types stay put.
		const order = uci.sections(config).map((s) => s['.name']);
		const a = order.indexOf(rows[index]!['.name']);
		const b = order.indexOf(rows[index + by]!['.name']);
		[order[a], order[b]] = [order[b]!, order[a]!];
		uci.order(config, order);
	}

	function textOf(c: Column, section: string): string {
		const v = c.option === '.name' ? section : uci.get(config, section, c.option);
		return c.format ? c.format(v, section) : asString(v) || '—';
	}
</script>

<div class="flex flex-col gap-2" data-testid={testid}>
	<!-- Scrollable region: focusable so keyboard users can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="overflow-x-auto" role="region" tabindex="0" aria-label={t('ui.table.region')}>
		<table class="table-sm nuci-stack table">
			<thead>
				<tr>
					{#each columns as c (c.key ?? c.option)}<th>{c.label}</th>{/each}
					<th class="text-right"><span class="sr-only">{t('ui.actions')}</span></th>
				</tr>
			</thead>
			<tbody>
				{#each rows as s, i (s['.name'])}
					{@const title = textOf(columns[0]!, s['.name'])}
					<tr data-section={s['.name']}>
						{#each columns as c (c.key ?? c.option)}
							{@const text = textOf(c, s['.name'])}
							<td
								class={c.mono ? 'font-mono' : ''}
								class:nuci-break={hasLongWord(text)}
								data-label={c.label}
							>
								<div>
									{#if cell}{@render cell(c, s['.name'], text)}{:else}{text}{/if}
								</div></td
							>
						{/each}
						<td class="text-right whitespace-nowrap">
							{@render rowActions?.(s['.name'])}
							{#if movable && writable && rows.length > 1}
								<Button
									kind="ghost"
									size="xs"
									icon={ArrowUp}
									label={t('ui.move_up', { name: title })}
									disabled={i === 0}
									onclick={() => move(i, -1)}
								/>
								<Button
									kind="ghost"
									size="xs"
									icon={ArrowDown}
									label={t('ui.move_down', { name: title })}
									disabled={i === rows.length - 1}
									onclick={() => move(i, 1)}
								/>
							{/if}
							<Button
								kind="ghost"
								size="xs"
								icon={writable ? Pencil : Eye}
								label={t(writable ? 'ui.edit_entry' : 'ui.view_entry', {
									name: title,
								})}
								testid={testid ? `${testid}-edit-${s['.name']}` : undefined}
								onclick={() => edit(s['.name'])}
							/>
							{#if writable}
								<Button
									kind="ghost-danger"
									size="xs"
									icon={Trash2}
									label={t('ui.delete_entry', { name: title })}
									testid={testid ? `${testid}-remove-${s['.name']}` : undefined}
									onclick={() => remove(s['.name'])}
								/>
							{/if}
						</td>
					</tr>
				{:else}
					<tr
						><td
							colspan={columns.length + 1}
							class="text-base-content/70 py-4 text-center"
							>{empty ?? t('ui.table.empty')}</td
						></tr
					>
				{/each}
			</tbody>
		</table>
	</div>
	{#if writable}
		<div>
			<Button icon={Plus} onclick={add} testid={testid ? `${testid}-add` : undefined}
				>{addLabel ?? t('ui.add')}</Button
			>
		</div>
	{/if}
</div>

<Modal
	bind:open
	title={isNew
		? (addLabel ?? t('ui.add'))
		: `${editTitle ?? t('ui.edit')}${named && editing ? `: ${editing}` : ''}`}
	onclose={cancel}
	testid={testid ? `${testid}-editor` : undefined}
>
	{#if editing}
		<Form bind:this={form}>
			{#if named && isNew}
				{#if named.options}
					<Select
						label={named.label}
						description={named.description}
						options={named.options.filter((o) => !uci.getSection(config, o.value))}
						bind:value={name}
						validate={nameRule}
						testid={testid ? `${testid}-name` : undefined}
					/>
				{:else}
					<TextField
						label={named.label}
						description={named.description}
						placeholder={named.placeholder}
						bind:value={name}
						validate={nameRule}
						testid={testid ? `${testid}-name` : undefined}
					/>
				{/if}
			{/if}
			{@render editor(editing)}
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={cancel}>{t(writable ? 'ui.cancel' : 'ui.close')}</Button>
		{#if writable}
			<Button kind="primary" onclick={done} testid={testid ? `${testid}-done` : undefined}
				>{t('ui.done')}</Button
			>
		{/if}
	{/snippet}
</Modal>
