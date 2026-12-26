<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → File browser: list, download, upload, rename and delete files.
	Every change takes effect at once; nothing here is staged.
-->
<script lang="ts">
	import {
		ChevronLeft,
		ChevronRight,
		CornerLeftUp,
		Download,
		File as FileIcon,
		FileSymlink,
		Folder,
		FolderOpen,
		FolderPlus,
		FolderSymlink,
		PencilLine,
		RefreshCw,
		Trash2,
		Upload,
	} from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		formatBytes,
		Loading,
		Modal,
		Section,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount, tick, untrack } from 'svelte';
	import { filebrowserApi, type Entry, type Listing } from './api';
	import { saveAs, Transfer } from './transfer.svelte';
	import TransferDialog from './TransferDialog.svelte';
	import UploadDialog from './UploadDialog.svelte';
	import { folder, join, mode, name, path } from './validate';

	let { host }: { host: HostContext } = $props();
	const api = $derived(filebrowserApi(host));
	const canWrite = $derived(host.hasAccess('nuci-filebrowser-write', 'write'));
	const transfer = new Transfer();

	// Raw: up to a thousand entries that never change in place.
	let listing = $state.raw<Listing | null>(null);
	let location = $state('/');
	let error = $state('');
	let loading = $state(false);
	let uploading = $state(false);
	let hidden = $state(true);
	/** Where the shown page and the pages before it start. */
	let cursor = $state('');
	let previous = $state<string[]>([]);
	/** A listing holds up to a thousand entries: too many rows for a phone. */
	const PART = 200;
	let part = $state(0);
	let region: HTMLElement | undefined = $state();

	type Action = 'mkdir' | 'rename' | 'remove';
	let action = $state<Action>('mkdir');
	let entry = $state<Entry | null>(null);
	let newName = $state('');
	let open = $state(false);
	let saving = $state(false);
	let dialogError = $state('');
	/** Counts dialogs: each starts with fields nobody has touched yet. */
	let round = $state(0);

	const text = (e: unknown) => String((e as Error)?.message ?? e);
	const busy = $derived(loading || saving || transfer.running);
	const rows = $derived(
		(listing?.entries ?? [])
			.filter((e) => hidden || !e.name.startsWith('.'))
			.toSorted(
				(a, b) =>
					Number(folder(b)) - Number(folder(a)) ||
					a.name.localeCompare(b.name, host.locale),
			),
	);
	const lastPart = $derived(Math.max(0, Math.ceil(rows.length / PART) - 1));
	const at = $derived(Math.min(part, lastPart));
	const shown = $derived(rows.slice(at * PART, (at + 1) * PART));

	async function load(directory: string, from = '', before: string[] = [], end = false) {
		loading = true;
		try {
			listing = await api.list(directory, from);
			location = listing.path;
			cursor = from;
			previous = before;
			part = end ? Infinity : 0;
			error = '';
		} catch (e) {
			error = text(e);
		} finally {
			loading = false;
		}
	}
	const reload = () => load(listing?.path ?? '/');
	/** The next or previous rows, from this listing or another request. */
	async function turn(step: 1 | -1) {
		const path = listing?.path ?? '/';
		if (at + step >= 0 && at + step <= lastPart) {
			part = at + step;
		} else if (step > 0) await load(path, listing?.next ?? '', [...previous, cursor]);
		else await load(path, previous.at(-1), previous.slice(0, -1), true);
		await tick();
		region?.scrollIntoView({ block: 'start' });
	}
	const enter = (e: Entry) => load(join(listing?.path ?? '/', e.name));

	onMount(() => {
		void load('/');
		return transfer.cancel;
	});

	function ask(what: Action, about: Entry | null = null) {
		action = what;
		entry = about;
		newName = what === 'rename' ? (about?.name ?? '') : '';
		dialogError = '';
		round++;
		open = true;
	}

	async function confirm() {
		if (!listing) return;
		saving = true;
		try {
			const at = join(listing.path, entry?.name ?? newName);
			if (action === 'mkdir') await api.mkdir(at);
			else if (entry && action === 'rename')
				await api.rename(at, join(listing.path, newName), entry.version);
			else if (entry) await api.remove(at, entry.version);
			open = false;
			await reload();
		} catch (e) {
			dialogError = text(e);
		} finally {
			saving = false;
		}
	}

	async function download(e: Entry) {
		if (!listing) return;
		const from = join(listing.path, e.name);
		try {
			const blob = await transfer.run(() => transfer.fetch(api, from, e.name));
			if (blob) saveAs(blob, e.name);
			else toasts.info(t('filebrowser.cancelled'));
		} catch (failure) {
			toasts.error(text(failure));
		}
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
</script>

{#if !canWrite}
	<Alert testid="filebrowser-read-only">{t('filebrowser.read_only')}</Alert>
{/if}
{#if error}<Alert kind="error" testid="filebrowser-error">{error}</Alert>{/if}

<Section title={listing?.path ?? '/'} description={t('filebrowser.help')}>
	{#snippet actions()}
		<Button kind="ghost" icon={RefreshCw} busy={loading} disabled={busy} onclick={reload}
			>{t('ui.refresh')}</Button
		>
		{#if canWrite}
			<Button
				icon={Upload}
				disabled={busy || !listing?.writable}
				onclick={() => (uploading = true)}
				testid="filebrowser-upload-open">{t('filebrowser.upload')}</Button
			>
			<Button
				icon={FolderPlus}
				disabled={busy || !listing?.writable}
				onclick={() => ask('mkdir')}
				testid="filebrowser-mkdir">{t('filebrowser.mkdir')}</Button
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
				label={t('filebrowser.path')}
				bind:value={location}
				validate={path}
				autocomplete="off"
				testid="filebrowser-path"
			/>
		</div>
		<div class="flex gap-2 pb-2">
			<Button
				type="submit"
				icon={FolderOpen}
				disabled={busy || !!path(location)}
				testid="filebrowser-open">{t('filebrowser.go')}</Button
			>
			<Button
				icon={CornerLeftUp}
				disabled={busy || !listing || listing.path === '/'}
				onclick={() => load(listing?.parent ?? '/')}
				testid="filebrowser-parent">{t('filebrowser.parent')}</Button
			>
		</div>
	</form>
	{#if listing}
		{#if canWrite && !listing.writable}
			<Alert testid="filebrowser-protected">{t('filebrowser.protected')}</Alert>
		{/if}
		<Toggle label={t('filebrowser.hidden')} bind:checked={hidden} testid="filebrowser-hidden" />
		<div bind:this={region} class="scroll-mt-20">
			<DataTable
				testid="filebrowser-table"
				caption={t('filebrowser.files')}
				rows={shown}
				rowKey={(e) => e.name}
				rowTestid={(e) => `filebrowser-row-${e.name}`}
				empty={t('filebrowser.empty')}
				columns={[
					{ key: 'name', label: t('filebrowser.column.name') },
					{ key: 'size', label: t('filebrowser.column.size'), align: 'right' },
					{
						key: 'mtime',
						label: t('filebrowser.column.modified'),
						class: 'whitespace-nowrap',
					},
					{ key: 'mode', label: t('filebrowser.column.mode') },
					{ key: 'actions', label: '', align: 'right' },
				]}
			>
				{#snippet cell(e, col)}
					{#if col.key === 'name'}
						{@const Icon = icon(e)}
						<span class="inline-flex min-w-0 items-baseline gap-2">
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
									onclick={() => enter(e)}>{e.name}</button
								>
							{:else}
								<span class="wrap-anywhere">{e.name}</span>
							{/if}
						</span>
					{:else if col.key === 'size'}
						{e.type === 'file' ? formatBytes(e.size) : t(`filebrowser.type.${e.type}`)}
					{:else if col.key === 'mtime'}
						{date(e.mtime)}
					{:else if col.key === 'mode'}
						<code>{mode(e.mode)}</code>
					{:else}
						{#if !e.directory && e.readable}
							<Button
								kind="ghost"
								size="xs"
								icon={Download}
								label={t('filebrowser.download_entry', { name: e.name })}
								disabled={busy}
								onclick={() => download(e)}
							/>
						{/if}
						{#if canWrite && e.writable}
							<Button
								kind="ghost"
								size="xs"
								icon={PencilLine}
								label={t('filebrowser.rename_entry', { name: e.name })}
								disabled={busy}
								onclick={() => ask('rename', e)}
							/>
							<Button
								kind="ghost-danger"
								size="xs"
								icon={Trash2}
								label={t('ui.delete_entry', { name: e.name })}
								disabled={busy}
								onclick={() => ask('remove', e)}
							/>
						{/if}
					{/if}
				{/snippet}
			</DataTable>
		</div>
		{#if previous.length || listing.next || lastPart}
			<div class="flex flex-wrap items-center gap-2">
				<Button
					icon={ChevronLeft}
					disabled={busy || (!at && !previous.length)}
					onclick={() => turn(-1)}>{t('filebrowser.previous_entries')}</Button
				>
				<Button
					icon={ChevronRight}
					disabled={busy || (at === lastPart && !listing.next)}
					onclick={() => turn(1)}>{t('filebrowser.next_entries')}</Button
				>
				<span class="text-base-content/70 text-sm">{t('filebrowser.paged')}</span>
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
{/if}

<TransferDialog {transfer} />

<Modal
	bind:open
	locked={saving}
	title={t(`filebrowser.${action}_title`)}
	testid="filebrowser-dialog"
>
	{#if dialogError}<Alert kind="error">{dialogError}</Alert>{/if}
	{#if action === 'remove'}
		<p>
			{t(
				entry?.type === 'directory'
					? 'filebrowser.remove_directory'
					: 'filebrowser.remove_help',
				{
					name: entry?.name ?? '',
				},
			)}
		</p>
	{:else}
		{#key round}
			<TextField
				label={t('filebrowser.new_name')}
				bind:value={newName}
				validate={name}
				testid="filebrowser-new-name"
			/>
		{/key}
	{/if}
	{#snippet actions()}
		<Button kind="ghost" disabled={saving} onclick={() => (open = false)}
			>{t('ui.cancel')}</Button
		>
		<Button
			kind={action === 'remove' ? 'danger' : 'primary'}
			busy={saving}
			disabled={action !== 'remove' && !!name(newName)}
			onclick={confirm}
			testid="filebrowser-confirm">{t(`filebrowser.${action}_confirm`)}</Button
		>
	{/snippet}
</Modal>
