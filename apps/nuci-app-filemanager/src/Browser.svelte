<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Section,
		TextField,
		Select,
		Modal,
		ResizePanel,
		ResizeHeader,
		formatBytes,
	} from '@nuci/ui';
	import {
		filemanagerApi,
		base64,
		decode,
		CHUNK,
		MAX_FILE,
		type Entry,
		type Listing,
	} from './api';
	import { name, path, join, mode } from './validate';
	let {
		host,
		prefs,
		onedit,
		refresh,
	}: {
		host: HostContext;
		prefs: import('./editor').Layout;
		onedit: (file: string, asHex: boolean) => void;
		refresh: number;
	} = $props();
	const api = $derived(filemanagerApi(host)),
		canWrite = $derived(host.hasAccess('nuci-filemanager-write', 'write'));
	let listing = $state<Listing | null>(null),
		location = $state('/'),
		error = $state(''),
		busy = $state(false),
		selection = $state<File[]>([]),
		replace = $state(false),
		newMode = $state(''),
		progress = $state(''),
		cancelled = $state(false),
		activeId = $state('');
	let dialog = $state<
			'mkdir' | 'rename' | 'remove' | 'properties' | 'duplicate' | 'newfile' | 'batch' | null
		>(null),
		selected = $state<Entry | null>(null),
		newName = $state(''),
		confirm = $state(false);
	let selectedNames = $state<string[]>([]),
		sort = $state('name'),
		descending = $state(false),
		propMode = $state('600'),
		uid = $state('0'),
		gid = $state('0'),
		copyId = $state(''),
		copyBusy = $state(false),
		accounts = $state<{
			users: { name: string; id: number }[];
			groups: { name: string; id: number }[];
		}>({ users: [], groups: [] });
	let picker: HTMLInputElement | undefined = $state();
	let mounted = true;
	let currentCursor = $state('');
	let cursors = $state<string[]>([]);
	const rows = $derived(
		(listing?.entries ?? [])
			.filter((e) => prefs.hidden || !e.name.startsWith('.'))
			.toSorted(
				(a, b) =>
					Number(b.directory) - Number(a.directory) ||
					(descending ? -1 : 1) *
						(sort === 'size'
							? a.size - b.size
							: sort === 'modified'
								? a.mtime - b.mtime
								: a.name.localeCompare(b.name, host.locale)),
			),
	);
	async function load(destination: string, cursor = '') {
		if (path(destination)) {
			error = t('filemanager.invalid_path');
			return;
		}
		busy = true;
		try {
			listing = await api.list(destination, cursor);
			selectedNames = [];
			currentCursor = cursor;
			if (!cursor) cursors = [];
			location = listing.path;
			error = '';
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	$effect(() => {
		if (refresh) untrack(() => void load(listing?.path ?? '/'));
	});
	onMount(() => {
		void load('/');
		void api
			.accounts()
			.then((v) => (accounts = v))
			.catch(() => {});
		return () => {
			cancelled = true;
			mounted = false;
		};
	});
	function openDialog(
		kind: 'mkdir' | 'rename' | 'remove' | 'properties' | 'duplicate' | 'newfile' | 'batch',
		entry: Entry | null = null,
	) {
		dialog = kind;
		error = '';
		selected = entry;
		newName =
			kind === 'rename'
				? (entry?.name ?? '')
				: kind === 'duplicate'
					? (entry?.name ?? '') + '.copy'
					: '';
		propMode = entry ? mode(entry.mode & 511) : '600';
		uid = String(entry?.uid ?? 0);
		gid = String(entry?.gid ?? 0);
		confirm = false;
	}
	async function mutate() {
		if (!listing || !canWrite) return;
		busy = true;
		try {
			if (dialog === 'properties' && selected)
				await api.properties(
					join(listing.path, selected.name),
					selected.version,
					propMode,
					Number(uid),
					Number(gid),
				);
			else if (dialog === 'newfile') {
				const u = await api.begin(join(listing.path, newName), 0, false, '600');
				await api.finish(u.id);
			} else if (dialog === 'batch' && confirm) {
				for (const entry of rows.filter((v) => selectedNames.includes(v.name)))
					await api.remove(join(listing.path, entry.name), entry.version);
			} else if (dialog === 'duplicate' && selected) {
				const u = await api.duplicate(
					join(listing.path, selected.name),
					join(listing.path, newName),
					selected.version,
				);
				copyId = u.id;
				copyBusy = true;
				progress = t('filemanager.copy_pending');
				dialog = null;
				await waitCopy();
			} else if (dialog === 'mkdir') await api.mkdir(join(listing.path, newName));
			else if (selected && dialog === 'rename')
				await api.rename(
					join(listing.path, selected.name),
					join(listing.path, newName),
					selected.version,
				);
			else if (selected && dialog === 'remove' && confirm)
				await api.remove(join(listing.path, selected.name), selected.version);
			dialog = null;
			await load(listing.path);
			error = '';
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function upload() {
		if (!listing || !canWrite || !selection.length) return;
		const destination = listing.path;
		busy = true;
		cancelled = false;
		error = '';
		try {
			for (const file of selection) {
				if (cancelled) break;
				if (name(file.name) || file.size > MAX_FILE)
					throw Error(t('filemanager.upload_limit'));
				if (!replace && listing.entries.some((e) => e.name === file.name))
					throw Error(t('filemanager.exists', { name: file.name }));
				const begun = await api.begin(
					join(destination, file.name),
					file.size,
					replace,
					newMode,
				);
				activeId = begun.id;
				let offset = 0;
				while (offset < file.size && !cancelled) {
					const bytes = new Uint8Array(
						await file.slice(offset, offset + CHUNK).arrayBuffer(),
					);
					const result = await api.chunk(activeId, offset, base64(bytes));
					if (result.offset !== offset + bytes.length)
						throw Error(t('filemanager.transfer_failed'));
					offset = result.offset;
					progress = t('filemanager.progress', {
						name: file.name,
						done: formatBytes(offset),
						size: formatBytes(file.size),
					});
				}
				if (cancelled) {
					await api.abort(activeId);
					activeId = '';
					break;
				}
				await api.finish(activeId);
				activeId = '';
			}
			selection = [];
			if (picker) picker.value = '';
			await load(destination);
			progress = cancelled ? t('filemanager.cancelled') : t('filemanager.complete');
		} catch (e) {
			if (activeId) await api.abort(activeId).catch(() => {});
			activeId = '';
			error = String(e);
			await load(destination).catch(() => {});
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function download(entry: Entry) {
		if (!listing) return;
		busy = true;
		cancelled = false;
		error = '';
		try {
			const metadata = await api.stat(join(listing.path, entry.name));
			if (metadata.type !== 'file' || metadata.size > MAX_FILE)
				throw Error(t('filemanager.upload_limit'));
			const chunks: Uint8Array<ArrayBuffer>[] = [];
			let offset = 0;
			do {
				if (cancelled) break;
				const result = await api.read(metadata.path, offset, metadata.version),
					bytes = decode(result.data);
				if (
					result.offset !== offset + bytes.length ||
					result.size !== metadata.size ||
					(!bytes.length && offset < metadata.size)
				)
					throw Error(t('filemanager.transfer_failed'));
				chunks.push(Uint8Array.from(bytes));
				offset = result.offset;
				progress = t('filemanager.progress', {
					name: entry.name,
					done: formatBytes(offset),
					size: formatBytes(metadata.size),
				});
				if (result.done) break;
			} while (offset < metadata.size);
			if (cancelled) {
				progress = t('filemanager.cancelled');
				return;
			}
			if (offset !== metadata.size) throw Error(t('filemanager.transfer_failed'));
			const url = URL.createObjectURL(new Blob(chunks, { type: 'application/octet-stream' })),
				a = document.createElement('a');
			a.href = url;
			a.download = entry.name;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 30000);
			progress = t('filemanager.complete');
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function waitCopy() {
		try {
			while (copyId && mounted) {
				await new Promise((resolve) => setTimeout(resolve, 400));
				const result = await api.copyStatus(copyId);
				if (result.finished) {
					progress = t(
						result.cancelled
							? 'filemanager.cancelled'
							: result.ok
								? 'filemanager.copy_complete'
								: 'filemanager.copy_failed',
					);
					copyId = '';
					break;
				}
			}
		} finally {
			copyBusy = false;
		}
	}
	const validDialog = () =>
		dialog === 'properties'
			? !/^[0-7]{3}$/.test(propMode) ||
				![uid, gid].every((v) => /^[0-9]{1,10}$/.test(v) && Number(v) <= 2147483647)
			: dialog === 'remove' || dialog === 'batch'
				? !confirm
				: !!name(newName);
	const date = (seconds: number) =>
		new Intl.DateTimeFormat(host.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
			new Date(seconds * 1000),
		);
</script>

<Section title={t('filemanager.nav')} description={t('filemanager.browser_help')}>
	<p>{t('filemanager.privileged')}</p>
	<p>{t('filemanager.protected')}</p>
	{#if !canWrite}<p data-testid="filemanager-read-only">{t('filemanager.read_only')}</p>{/if}
	{#if error}<p role="alert" class="text-error" data-testid="filemanager-error">{error}</p>{/if}
	<form
		onsubmit={(e) => {
			e.preventDefault();
			void load(location);
		}}
	>
		<TextField
			label={t('filemanager.path')}
			bind:value={location}
			validate={path}
			testid="filemanager-path"
		/><button class="btn btn-sm" disabled={busy || !!path(location)}
			>{t('filemanager.go')}</button
		>
	</form>
	<div class="flex flex-wrap gap-2 my-3">
		<button
			class="btn btn-sm"
			disabled={busy || !listing || listing.path === '/'}
			onclick={() => load(listing?.parent ?? '/')}>{t('filemanager.parent')}</button
		><button class="btn btn-sm" disabled={busy} onclick={() => load(listing?.path ?? '/')}
			>{t('filemanager.refresh')}</button
		><button
			class="btn btn-sm"
			data-testid="filemanager-mkdir"
			disabled={busy || !canWrite || !listing?.writable}
			onclick={() => openDialog('mkdir')}>{t('filemanager.mkdir')}</button
		>
	</div>
	<div class="flex gap-2 flex-wrap my-3">
		<button
			class="btn btn-sm"
			disabled={busy || !canWrite || !listing?.writable}
			onclick={() => openDialog('newfile')}
			data-testid="filemanager-newfile">{t('filemanager.newfile')}</button
		><button
			class="btn btn-sm"
			disabled={busy || !canWrite || !selectedNames.length}
			onclick={() => openDialog('batch')}
			data-testid="filemanager-batch">{t('filemanager.batch')}</button
		><button
			class="btn btn-sm"
			disabled={busy}
			onclick={() => (selectedNames = rows.filter((e) => e.writable).map((e) => e.name))}
			>{t('filemanager.select_all')}</button
		><button
			class="btn btn-sm"
			disabled={busy}
			onclick={() =>
				(selectedNames = rows
					.filter((e) => e.writable && !selectedNames.includes(e.name))
					.map((e) => e.name))}>{t('filemanager.invert')}</button
		>
	</div>
	<div class="flex gap-3">
		<Select
			label={t('filemanager.sort')}
			bind:value={sort}
			options={['name', 'size', 'modified'].map((value) => ({
				value,
				label: t(`filemanager.column.${value}`),
			}))}
		/><label class="flex gap-2 items-center"
			><input type="checkbox" class="checkbox" bind:checked={descending} />{t(
				'filemanager.descending',
			)}</label
		>
	</div>
	<label class="flex gap-2 items-center my-3"
		><input class="checkbox" type="checkbox" bind:checked={prefs.hidden} />{t(
			'filemanager.hidden',
		)}</label
	>
	<p role="status" aria-live="polite" data-testid="filemanager-progress">{progress}</p>
	{#if busy}<button
			class="btn btn-sm"
			onclick={() => {
				cancelled = true;
			}}>{t('filemanager.cancel')}</button
		>{/if}
	{#if copyBusy}<button class="btn btn-sm" onclick={() => api.copyCancel(copyId)}
			>{t('filemanager.cancel_copy')}</button
		>{/if}
	{#if listing}<p data-testid="filemanager-ready">{listing.path}</p>
		<ResizePanel bind:height={prefs.height} label={t('filemanager.browser_height')}>
			<!-- Scrollable table: focusable so keyboard users can scroll it. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				role="region"
				aria-label={t('ui.table.region')}
				tabindex="0"
				class="overflow-x-auto"
			>
				<table class="table" data-testid="filemanager-table">
					<caption class="sr-only">{t('filemanager.files')}</caption><thead
						><tr
							><th scope="col">{t('filemanager.selection')}</th><ResizeHeader
								bind:width={prefs.nameWidth}
								label={t('filemanager.name_width')}
								>{t('filemanager.column.name')}</ResizeHeader
							><th scope="col">{t('filemanager.column.type')}</th><ResizeHeader
								bind:width={prefs.sizeWidth}
								label={t('filemanager.size_width')}
								>{t('filemanager.column.size')}</ResizeHeader
							>{#each ['modified', 'mode', 'actions'] as column (column)}<th
									scope="col">{t(`filemanager.column.${column}`)}</th
								>{/each}</tr
						></thead
					><tbody>
						{#each rows as entry (entry.name)}<tr
								data-testid={`filemanager-row-${entry.name}`}
								><td
									><input
										type="checkbox"
										class="checkbox checkbox-sm"
										aria-label={t('filemanager.select_entry', {
											name: entry.name,
										})}
										value={entry.name}
										bind:group={selectedNames}
										disabled={busy || !canWrite || !entry.writable}
									/></td
								><th scope="row"
									>{#if entry.directory}<button
											class="link"
											disabled={busy || !entry.readable}
											onclick={() =>
												load(join(listing?.path ?? '/', entry.name))}
											>{entry.name}</button
										>{:else}{entry.name}{/if}</th
								><td>{t(`filemanager.type.${entry.type}`)}</td><td
									>{entry.type === 'file' ? formatBytes(entry.size) : '—'}</td
								><td>{date(entry.mtime)}</td><td><code>{mode(entry.mode)}</code></td
								><td
									><div class="flex gap-2 flex-wrap">
										<button
											class="btn btn-xs"
											disabled={busy ||
												entry.directory ||
												!entry.readable ||
												entry.size > 1048576}
											onclick={(e) =>
												onedit(
													join(listing?.path ?? '/', entry.name),
													e.altKey,
												)}>{t('filemanager.edit')}</button
										><button
											class="btn btn-xs"
											disabled={busy ||
												!canWrite ||
												!entry.writable ||
												entry.type === 'link'}
											onclick={() => openDialog('properties', entry)}
											>{t('filemanager.properties')}</button
										><button
											class="btn btn-xs"
											disabled={busy ||
												copyBusy ||
												!canWrite ||
												!entry.writable ||
												!listing?.writable}
											onclick={() => openDialog('duplicate', entry)}
											>{t('filemanager.duplicate')}</button
										>
										{#if !entry.directory}<button
												class="btn btn-xs"
												disabled={busy || !entry.readable}
												onclick={() => download(entry)}
												>{t('filemanager.download')}</button
											>{/if}<button
											class="btn btn-xs"
											disabled={busy || !canWrite || !entry.writable}
											onclick={() => openDialog('rename', entry)}
											>{t('filemanager.rename')}</button
										><button
											class="btn btn-xs"
											disabled={busy || !canWrite || !entry.writable}
											onclick={() => openDialog('remove', entry)}
											>{t('filemanager.remove')}</button
										>
									</div></td
								></tr
							>{/each}
					</tbody>
				</table>
			</div>
		</ResizePanel>
		<div class="flex gap-2 my-3">
			<button
				class="btn btn-sm"
				disabled={busy || !cursors.length}
				onclick={() => {
					const previous = cursors.pop() ?? '';
					void load(listing?.path ?? '/', previous);
				}}>{t('filemanager.previous_entries')}</button
			><button
				class="btn btn-sm"
				disabled={busy || !listing.next}
				onclick={() => {
					if (listing?.next) {
						cursors.push(currentCursor);
						void load(listing.path, listing.next);
					}
				}}>{t('filemanager.next_entries')}</button
			>
		</div>
		{#if !rows.length}<p>{t('filemanager.empty')}</p>{/if}{#if listing.truncated}<p
				role="status"
			>
				{t('filemanager.truncated')}
			</p>{/if}
	{/if}
</Section>
<Section title={t('filemanager.upload')} description={t('filemanager.upload_help')}>
	<div
		role="region"
		aria-label={t('filemanager.drop')}
		ondragover={(e) => e.preventDefault()}
		ondrop={(e) => {
			e.preventDefault();
			if (canWrite && !busy) selection = Array.from(e.dataTransfer?.files ?? []);
		}}
		class="border border-dashed border-base-300 rounded-box p-3"
	>
		<p>{t('filemanager.drop')}</p>
		<label class="block my-3"
			><span class="label text-base-content">{t('filemanager.choose')}</span><input
				bind:this={picker}
				class="file-input w-full"
				type="file"
				multiple
				disabled={busy || !canWrite || !listing?.writable}
				data-testid="filemanager-files"
				onchange={(e) => {
					selection = Array.from(e.currentTarget.files ?? []);
				}}
			/></label
		>
	</div>
	<p>{selection.map((f) => f.name).join(', ')}</p>
	<Select
		label={t('filemanager.new_mode')}
		bind:value={newMode}
		readonly={busy || !canWrite}
		options={['', '600', '644', '755'].map((value) => ({
			value,
			label: t(`filemanager.permissions.${value || 'preserve'}`),
		}))}
	/>
	<label class="flex gap-2 items-center my-3"
		><input
			class="checkbox"
			type="checkbox"
			disabled={busy || !canWrite}
			bind:checked={replace}
			data-testid="filemanager-replace"
		/>{t('filemanager.replace')}</label
	>
	<button
		class="btn btn-sm"
		disabled={busy || !canWrite || !listing?.writable || !selection.length}
		data-testid="filemanager-upload"
		onclick={upload}>{t('filemanager.upload')}</button
	>
</Section>
<Modal
	open={dialog !== null}
	onclose={() => {
		if (!busy) dialog = null;
	}}
	title={dialog ? t(`filemanager.${dialog}`) : ''}
>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if dialog === 'remove' || dialog === 'batch'}<p>
			{t('filemanager.remove_help', {
				name: dialog === 'batch' ? selectedNames.join(', ') : (selected?.name ?? ''),
			})}
		</p>
		<label class="flex gap-2 my-3"
			><input class="checkbox" type="checkbox" bind:checked={confirm} />{t(
				'filemanager.confirm_remove',
			)}</label
		>
	{:else if dialog === 'properties'}<TextField
			label={t('filemanager.permissions')}
			bind:value={propMode}
			testid="filemanager-prop-mode"
		/><TextField
			label={t('filemanager.uid')}
			bind:value={uid}
			testid="filemanager-prop-uid"
		/><TextField label={t('filemanager.gid')} bind:value={gid} testid="filemanager-prop-gid" />
		<p>{accounts.users.map((v) => v.name + ': ' + v.id).join(', ')}</p>
		<p>{accounts.groups.map((v) => v.name + ': ' + v.id).join(', ')}</p>{:else}<TextField
			label={t('filemanager.new_name')}
			bind:value={newName}
			validate={name}
			testid="filemanager-new-name"
		/>{/if}
	{#snippet actions()}<button
			class="btn"
			disabled={busy}
			onclick={() => {
				dialog = null;
			}}>{t('filemanager.cancel')}</button
		><button
			class="btn btn-primary"
			data-testid="filemanager-confirm"
			disabled={busy || !canWrite || validDialog()}
			onclick={mutate}>{t('filemanager.confirm')}</button
		>{/snippet}
</Modal>
