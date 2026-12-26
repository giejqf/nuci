<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The directory view. Every change takes effect at once; nothing is staged. -->
<script lang="ts">
	import {
		ChevronLeft,
		ChevronRight,
		Copy,
		CornerLeftUp,
		Download,
		File as FileIcon,
		FilePlus,
		FileSymlink,
		Folder,
		FolderOpen,
		FolderPlus,
		FolderSymlink,
		PencilLine,
		RefreshCw,
		SlidersHorizontal,
		SquarePen,
		Trash2,
		Upload,
	} from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		formatBytes,
		Loading,
		ResizeHeader,
		ResizePanel,
		Section,
		Select,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { filemanagerApi, type Entry, type Listing } from './api';
	import { EDIT_MAX, type Layout } from './editor';
	import EntryDialog from './EntryDialog.svelte';
	import { saveAs, Transfer } from './transfer.svelte';
	import TransferDialog from './TransferDialog.svelte';
	import UploadDialog from './UploadDialog.svelte';
	import { compare, folder, join, mode, path, SORTS } from './validate';

	interface Props {
		host: HostContext;
		prefs: Layout;
		onedit: (file: string) => void;
	}
	let { host, prefs = $bindable(), onedit }: Props = $props();
	const api = $derived(filemanagerApi(host));
	const canWrite = $derived(host.hasAccess('nuci-filemanager-write', 'write'));
	const transfer = new Transfer();
	/** Below this width rows are stacked: then the page scrolls, not a panel inside it. */
	const wide = new MediaQuery('width >= 75rem', true);

	// Raw: up to a thousand entries that never change in place.
	let listing = $state.raw<Listing | null>(null);
	let location = $state('/');
	let error = $state('');
	let loading = $state(false);
	let uploading = $state(false);
	let sort = $state('name');
	let selected = $state<string[]>([]);
	/** Where the shown page and the pages before it start. */
	let cursor = $state('');
	let previous = $state<string[]>([]);
	/** A listing holds up to a thousand entries: too many rows for a phone. */
	const PART = 200;
	let part = $state(0);
	let region: HTMLElement | undefined = $state();
	let dialog: EntryDialog | undefined = $state();

	const busy = $derived(loading || transfer.running);
	const rows = $derived(
		(listing?.entries ?? [])
			.filter((e) => prefs.hidden || !e.name.startsWith('.'))
			.toSorted(compare(sort, host.locale)),
	);
	const lastPart = $derived(Math.max(0, Math.ceil(rows.length / PART) - 1));
	const at = $derived(Math.min(part, lastPart));
	const shown = $derived(rows.slice(at * PART, (at + 1) * PART));
	const selectable = $derived(canWrite ? shown.filter((e) => e.writable) : []);
	const chosen = $derived(selectable.filter((e) => selected.includes(e.name)));
	const text = (e: unknown) => String((e as Error)?.message ?? e);

	async function load(directory: string, from = '', before: string[] = [], end = false) {
		loading = true;
		try {
			listing = await api.list(directory, from);
			location = listing.path;
			cursor = from;
			previous = before;
			part = end ? Infinity : 0;
			selected = [];
			error = '';
		} catch (e) {
			error = text(e);
		} finally {
			loading = false;
		}
	}
	export const reload = () => load(listing?.path ?? '/');
	/** The next or previous rows, from this listing or another request. */
	async function turn(step: 1 | -1) {
		const path = listing?.path ?? '/';
		if (at + step >= 0 && at + step <= lastPart) {
			part = at + step;
			selected = [];
		} else if (step > 0) await load(path, listing?.next ?? '', [...previous, cursor]);
		else await load(path, previous.at(-1), previous.slice(0, -1), true);
		await tick();
		region?.scrollIntoView({ block: 'start' });
	}

	onMount(() => {
		void load('/');
		return transfer.leave;
	});

	async function download(e: Entry) {
		if (!listing) return;
		const from = join(listing.path, e.name);
		try {
			const blob = await transfer.run(() => transfer.fetch(api, from, e.name));
			if (blob) saveAs(blob, e.name);
			else toasts.info(t('filemanager.cancelled'));
		} catch (failure) {
			toasts.error(text(failure));
		}
	}
	function copied(failure: string | null) {
		if (failure) toasts.error(failure);
		else if (transfer.cancelled) toasts.info(t('filemanager.cancelled'));
		else toasts.success(t('filemanager.copy_complete'));
	}

	const icon = (e: Entry) =>
		e.type === 'link'
			? folder(e)
				? FolderSymlink
				: FileSymlink
			: folder(e)
				? Folder
				: FileIcon;
	const dates = new Intl.DateTimeFormat(
		untrack(() => host.locale),
		{
			dateStyle: 'medium',
			timeStyle: 'short',
		},
	);
	const date = (seconds: number) => dates.format(new Date(seconds * 1000));
	const column = (key: string) => t(`filemanager.column.${key}`);
</script>

{#snippet rowActions(e: Entry)}
	{#if !e.directory && e.readable}
		{#if e.size <= EDIT_MAX}
			<Button
				kind="ghost"
				size="xs"
				icon={SquarePen}
				label={t(canWrite && e.writable ? 'ui.edit_entry' : 'ui.view_entry', {
					name: e.name,
				})}
				disabled={busy}
				onclick={() => onedit(join(listing?.path ?? '/', e.name))}
			/>
		{/if}
		<Button
			kind="ghost"
			size="xs"
			icon={Download}
			label={t('filemanager.download_entry', { name: e.name })}
			disabled={busy}
			onclick={() => download(e)}
		/>
	{/if}
	{#if canWrite && e.writable}
		<Button
			kind="ghost"
			size="xs"
			icon={PencilLine}
			label={t('filemanager.rename_entry', { name: e.name })}
			disabled={busy}
			onclick={() => dialog?.ask('rename', [e])}
		/>
		{#if listing?.writable && ['file', 'directory', 'link'].includes(e.type)}
			<Button
				kind="ghost"
				size="xs"
				icon={Copy}
				label={t('filemanager.duplicate_entry', { name: e.name })}
				disabled={busy}
				onclick={() => dialog?.ask('duplicate', [e])}
			/>
		{/if}
		{#if e.type === 'file' || e.type === 'directory'}
			<Button
				kind="ghost"
				size="xs"
				icon={SlidersHorizontal}
				label={t('filemanager.properties_entry', { name: e.name })}
				disabled={busy}
				onclick={() => dialog?.ask('properties', [e])}
			/>
		{/if}
		<Button
			kind="ghost-danger"
			size="xs"
			icon={Trash2}
			label={t('ui.delete_entry', { name: e.name })}
			disabled={busy}
			onclick={() => dialog?.ask('remove', [e])}
		/>
	{/if}
{/snippet}

{#snippet table()}
	<!-- Scrollable table: focusable so keyboard users can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		bind:this={region}
		class="scroll-mt-20 overflow-x-auto {wide.current ? 'px-3' : ''}"
		role="region"
		aria-label={t('ui.table.region')}
		tabindex="0"
	>
		<!-- eslint-disable-next-line nuci/no-raw-elements, nuci/no-component-classes -- DataTable has no resizable columns or row selection -->
		<table class="table-sm nuci-stack table" data-testid="filemanager-table">
			<caption class="sr-only">{t('filemanager.files')}</caption>
			<thead>
				<tr>
					<ResizeHeader bind:width={prefs.nameWidth} label={t('filemanager.name_width')}
						>{column('name')}</ResizeHeader
					>
					<ResizeHeader bind:width={prefs.sizeWidth} label={t('filemanager.size_width')}
						>{column('size')}</ResizeHeader
					>
					<th scope="col">{column('modified')}</th>
					<th scope="col">{column('mode')}</th>
					<th scope="col"><span class="sr-only">{column('actions')}</span></th>
				</tr>
			</thead>
			<tbody>
				{#each shown as e (e.name)}
					{@const Icon = icon(e)}
					<tr data-testid={`filemanager-row-${e.name}`}>
						<td data-label={column('name')}>
							<span class="inline-flex min-w-0 items-baseline gap-2">
								{#if canWrite}
									<!-- eslint-disable nuci/no-raw-elements, nuci/no-component-classes -- marks a row; Toggle is a switch with its own label -->
									<input
										type="checkbox"
										class="checkbox checkbox-sm self-start"
										aria-label={t('filemanager.select_entry', { name: e.name })}
										value={e.name}
										bind:group={selected}
										disabled={busy || !e.writable}
									/>
									<!-- eslint-enable nuci/no-raw-elements, nuci/no-component-classes -->
								{/if}
								<Icon
									size={16}
									class="mt-0.5 shrink-0 self-start opacity-70"
									aria-hidden="true"
								/>
								{#if e.directory && e.readable}
									<!-- eslint-disable-next-line nuci/no-raw-elements -- a name wraps like text, a button cannot -->
									<button
										type="button"
										class="link link-hover text-left font-medium wrap-anywhere"
										disabled={busy}
										onclick={() => load(join(listing?.path ?? '/', e.name))}
										>{e.name}</button
									>
								{:else}
									<span class="wrap-anywhere">{e.name}</span>
								{/if}
							</span>
						</td>
						<td data-label={column('size')}
							>{e.type === 'file'
								? formatBytes(e.size)
								: t(`filemanager.type.${e.type}`)}</td
						>
						<td class="whitespace-nowrap" data-label={column('modified')}
							>{date(e.mtime)}</td
						>
						<td data-label={column('mode')}><code>{mode(e.mode)}</code></td>
						<td class="text-right {wide.current ? 'whitespace-nowrap' : ''}"
							><div>{@render rowActions(e)}</div></td
						>
					</tr>
				{:else}
					<tr>
						<td colspan="5" class="text-base-content/70 py-6 text-center"
							>{t('filemanager.empty')}</td
						>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/snippet}

{#if !canWrite}
	<Alert testid="filemanager-read-only">{t('filemanager.read_only')}</Alert>
{/if}
{#if error}<Alert kind="error" testid="filemanager-error">{error}</Alert>{/if}

<Section title={listing?.path ?? '/'} description={t('filemanager.browser_help')}>
	{#snippet actions()}
		<Button kind="ghost" icon={RefreshCw} busy={loading} disabled={busy} onclick={reload}
			>{t('ui.refresh')}</Button
		>
		{#if canWrite}
			<Button
				icon={Upload}
				disabled={busy || !listing?.writable}
				onclick={() => (uploading = true)}
				testid="filemanager-upload-open">{t('filemanager.upload')}</Button
			>
			<Button
				icon={FilePlus}
				disabled={busy || !listing?.writable}
				onclick={() => dialog?.ask('newfile')}
				testid="filemanager-newfile">{t('filemanager.newfile')}</Button
			>
			<Button
				icon={FolderPlus}
				disabled={busy || !listing?.writable}
				onclick={() => dialog?.ask('mkdir')}
				testid="filemanager-mkdir">{t('filemanager.mkdir')}</Button
			>
		{/if}
	{/snippet}
	<form
		class="flex flex-wrap items-end gap-2"
		onsubmit={(e) => {
			e.preventDefault();
			if (!path(location)) void load(location);
		}}
	>
		<div class="min-w-0 flex-1 basis-56">
			<TextField
				label={t('filemanager.path')}
				bind:value={location}
				validate={path}
				autocomplete="off"
				testid="filemanager-path"
			/>
		</div>
		<div class="flex gap-2 pb-2">
			<Button
				type="submit"
				icon={FolderOpen}
				disabled={busy || !!path(location)}
				testid="filemanager-open">{t('filemanager.go')}</Button
			>
			<Button
				icon={CornerLeftUp}
				disabled={busy || !listing || listing.path === '/'}
				onclick={() => load(listing?.parent ?? '/')}
				testid="filemanager-parent">{t('filemanager.parent')}</Button
			>
		</div>
	</form>
	{#if listing}
		{#if canWrite && !listing.writable}
			<Alert testid="filemanager-protected">{t('filemanager.protected')}</Alert>
		{/if}
		<div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
			<div class="flex flex-wrap items-end gap-x-6 gap-y-2">
				<div class="w-52">
					<Select
						label={t('filemanager.sort')}
						bind:value={sort}
						options={SORTS.map((value) => ({
							value,
							label: t(`filemanager.sort.${value}`),
						}))}
						testid="filemanager-sort"
					/>
				</div>
				<div class="pb-2">
					<Toggle label={t('filemanager.hidden')} bind:checked={prefs.hidden} />
				</div>
			</div>
			{#if selectable.length}
				<div class="flex flex-wrap gap-2 pb-2">
					<Button
						kind="ghost"
						disabled={busy}
						onclick={() =>
							(selected =
								chosen.length === selectable.length
									? []
									: selectable.map((e) => e.name))}
						>{t(
							chosen.length === selectable.length
								? 'filemanager.select_none'
								: 'filemanager.select_all',
						)}</Button
					>
					<Button
						kind="ghost"
						disabled={busy}
						onclick={() =>
							(selected = selectable
								.filter((e) => !selected.includes(e.name))
								.map((e) => e.name))}>{t('filemanager.invert')}</Button
					>
					<Button
						kind="ghost-danger"
						icon={Trash2}
						disabled={busy || !chosen.length}
						onclick={() => dialog?.ask('remove', chosen)}
						testid="filemanager-batch">{t('filemanager.batch')}</Button
					>
				</div>
			{/if}
		</div>
		{#if wide.current}
			<div>
				<ResizePanel bind:height={prefs.height} label={t('filemanager.browser_height')}>
					{@render table()}
				</ResizePanel>
			</div>
		{:else}
			{@render table()}
		{/if}
		{#if previous.length || listing.next || lastPart}
			<div class="flex flex-wrap items-center gap-2">
				<Button
					icon={ChevronLeft}
					disabled={busy || (!at && !previous.length)}
					onclick={() => turn(-1)}>{t('filemanager.previous_entries')}</Button
				>
				<Button
					icon={ChevronRight}
					disabled={busy || (at === lastPart && !listing.next)}
					onclick={() => turn(1)}>{t('filemanager.next_entries')}</Button
				>
				<span class="text-base-content/70 text-sm">{t('filemanager.paged')}</span>
			</div>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if canWrite}
	{#if listing}<UploadDialog
			bind:open={uploading}
			{api}
			{listing}
			{transfer}
			onuploaded={reload}
		/>{/if}
	<EntryDialog
		bind:this={dialog}
		{api}
		{listing}
		{transfer}
		onchanged={reload}
		oncopied={copied}
	/>
{/if}

<TransferDialog {transfer} />
