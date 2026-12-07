<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, TextField, Select, Modal, formatBytes } from '@nuci/ui';
	import {
		filebrowserApi,
		base64,
		decode,
		CHUNK,
		MAX_FILE,
		type Entry,
		type Listing,
	} from './api';
	import { name, path, join, mode } from './validate';
	let { host }: { host: HostContext } = $props();
	const api = $derived(filebrowserApi(host)),
		canWrite = $derived(host.hasAccess('nuci-filebrowser-write', 'write'));
	let listing = $state<Listing | null>(null),
		location = $state('/'),
		error = $state(''),
		busy = $state(false),
		hidden = $state(true),
		selection = $state<File[]>([]),
		replace = $state(false),
		newMode = $state(''),
		progress = $state(''),
		cancelled = $state(false),
		activeId = $state('');
	let dialog = $state<'mkdir' | 'rename' | 'remove' | null>(null),
		selected = $state<Entry | null>(null),
		newName = $state(''),
		confirm = $state(false);
	let picker: HTMLInputElement | undefined = $state();
	let currentCursor = $state('');
	let cursors = $state<string[]>([]);
	const rows = $derived(
		(listing?.entries ?? [])
			.filter((e) => hidden || !e.name.startsWith('.'))
			.toSorted(
				(a, b) =>
					Number(b.directory) - Number(a.directory) ||
					a.name.localeCompare(b.name, host.locale),
			),
	);
	async function load(destination: string, cursor = '') {
		if (path(destination)) {
			error = t('filebrowser.invalid_path');
			return;
		}
		busy = true;
		try {
			listing = await api.list(destination, cursor);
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
	onMount(() => {
		void load('/');
		return () => {
			cancelled = true;
		};
	});
	function openDialog(kind: 'mkdir' | 'rename' | 'remove', entry: Entry | null = null) {
		dialog = kind;
		error = '';
		selected = entry;
		newName = kind === 'rename' ? (entry?.name ?? '') : '';
		confirm = false;
	}
	async function mutate() {
		if (!listing || !canWrite) return;
		busy = true;
		try {
			if (dialog === 'mkdir') await api.mkdir(join(listing.path, newName));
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
					throw Error(t('filebrowser.upload_limit'));
				if (!replace && listing.entries.some((e) => e.name === file.name))
					throw Error(t('filebrowser.exists', { name: file.name }));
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
						throw Error(t('filebrowser.transfer_failed'));
					offset = result.offset;
					progress = t('filebrowser.progress', {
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
			progress = cancelled ? t('filebrowser.cancelled') : t('filebrowser.complete');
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
				throw Error(t('filebrowser.upload_limit'));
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
					throw Error(t('filebrowser.transfer_failed'));
				chunks.push(Uint8Array.from(bytes));
				offset = result.offset;
				progress = t('filebrowser.progress', {
					name: entry.name,
					done: formatBytes(offset),
					size: formatBytes(metadata.size),
				});
				if (result.done) break;
			} while (offset < metadata.size);
			if (cancelled) {
				progress = t('filebrowser.cancelled');
				return;
			}
			if (offset !== metadata.size) throw Error(t('filebrowser.transfer_failed'));
			const url = URL.createObjectURL(new Blob(chunks, { type: 'application/octet-stream' })),
				a = document.createElement('a');
			a.href = url;
			a.download = entry.name;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 30000);
			progress = t('filebrowser.complete');
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	const date = (seconds: number) =>
		new Intl.DateTimeFormat(host.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
			new Date(seconds * 1000),
		);
</script>

<Section title={t('filebrowser.nav')} description={t('filebrowser.help')}>
	<p>{t('filebrowser.privileged')}</p>
	<p>{t('filebrowser.protected')}</p>
	{#if !canWrite}<p data-testid="filebrowser-read-only">{t('filebrowser.read_only')}</p>{/if}
	{#if error}<p role="alert" class="text-error" data-testid="filebrowser-error">{error}</p>{/if}
	<form
		onsubmit={(e) => {
			e.preventDefault();
			void load(location);
		}}
	>
		<TextField
			label={t('filebrowser.path')}
			bind:value={location}
			validate={path}
			testid="filebrowser-path"
		/><button class="btn btn-sm" disabled={busy || !!path(location)}
			>{t('filebrowser.go')}</button
		>
	</form>
	<div class="flex flex-wrap gap-2 my-3">
		<button
			class="btn btn-sm"
			disabled={busy || !listing || listing.path === '/'}
			onclick={() => load(listing?.parent ?? '/')}>{t('filebrowser.parent')}</button
		><button class="btn btn-sm" disabled={busy} onclick={() => load(listing?.path ?? '/')}
			>{t('filebrowser.refresh')}</button
		><button
			class="btn btn-sm"
			data-testid="filebrowser-mkdir"
			disabled={busy || !canWrite || !listing?.writable}
			onclick={() => openDialog('mkdir')}>{t('filebrowser.mkdir')}</button
		>
	</div>
	<label class="flex gap-2 items-center my-3"
		><input class="checkbox" type="checkbox" bind:checked={hidden} />{t(
			'filebrowser.hidden',
		)}</label
	>
	<p role="status" aria-live="polite" data-testid="filebrowser-progress">{progress}</p>
	{#if busy}<button
			class="btn btn-sm"
			onclick={() => {
				cancelled = true;
			}}>{t('filebrowser.cancel')}</button
		>{/if}
	{#if listing}<p data-testid="filebrowser-ready">{listing.path}</p>
		<!-- Scrollable table: focusable so keyboard users can scroll it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div role="region" aria-label={t('ui.table.region')} tabindex="0" class="overflow-x-auto">
			<table class="table" data-testid="filebrowser-table">
				<caption class="sr-only">{t('filebrowser.files')}</caption><thead
					><tr
						>{#each ['name', 'type', 'size', 'modified', 'mode', 'actions'] as column (column)}<th
								scope="col">{t(`filebrowser.column.${column}`)}</th
							>{/each}</tr
					></thead
				><tbody>
					{#each rows as entry (entry.name)}<tr
							data-testid={`filebrowser-row-${entry.name}`}
							><th scope="row"
								>{#if entry.directory}<button
										class="link"
										disabled={busy || !entry.readable}
										onclick={() => load(join(listing?.path ?? '/', entry.name))}
										>{entry.name}</button
									>{:else}{entry.name}{/if}</th
							><td>{t(`filebrowser.type.${entry.type}`)}</td><td
								>{entry.type === 'file' ? formatBytes(entry.size) : '—'}</td
							><td>{date(entry.mtime)}</td><td><code>{mode(entry.mode)}</code></td><td
								><div class="flex gap-2">
									{#if !entry.directory}<button
											class="btn btn-xs"
											disabled={busy || !entry.readable}
											onclick={() => download(entry)}
											>{t('filebrowser.download')}</button
										>{/if}<button
										class="btn btn-xs"
										disabled={busy || !canWrite || !entry.writable}
										onclick={() => openDialog('rename', entry)}
										>{t('filebrowser.rename')}</button
									><button
										class="btn btn-xs"
										disabled={busy || !canWrite || !entry.writable}
										onclick={() => openDialog('remove', entry)}
										>{t('filebrowser.remove')}</button
									>
								</div></td
							></tr
						>{/each}
				</tbody>
			</table>
		</div>
		<div class="flex gap-2 my-3">
			<button
				class="btn btn-sm"
				disabled={busy || !cursors.length}
				onclick={() => {
					const previous = cursors.pop() ?? '';
					void load(listing?.path ?? '/', previous);
				}}>{t('filebrowser.previous_entries')}</button
			><button
				class="btn btn-sm"
				disabled={busy || !listing.next}
				onclick={() => {
					if (listing?.next) {
						cursors.push(currentCursor);
						void load(listing.path, listing.next);
					}
				}}>{t('filebrowser.next_entries')}</button
			>
		</div>
		{#if !rows.length}<p>{t('filebrowser.empty')}</p>{/if}{#if listing.truncated}<p
				role="status"
			>
				{t('filebrowser.truncated')}
			</p>{/if}
	{/if}
</Section>
<Section title={t('filebrowser.upload')} description={t('filebrowser.upload_help')}>
	<label class="block my-3"
		><span class="label text-base-content">{t('filebrowser.choose')}</span><input
			bind:this={picker}
			class="file-input w-full"
			type="file"
			multiple
			disabled={busy || !canWrite || !listing?.writable}
			data-testid="filebrowser-files"
			onchange={(e) => {
				selection = Array.from(e.currentTarget.files ?? []);
			}}
		/></label
	>
	<Select
		label={t('filebrowser.new_mode')}
		bind:value={newMode}
		readonly={busy || !canWrite}
		options={['', '600', '644', '755'].map((value) => ({
			value,
			label: t(`filebrowser.permissions.${value || 'preserve'}`),
		}))}
	/>
	<label class="flex gap-2 items-center my-3"
		><input
			class="checkbox"
			type="checkbox"
			disabled={busy || !canWrite}
			bind:checked={replace}
			data-testid="filebrowser-replace"
		/>{t('filebrowser.replace')}</label
	>
	<button
		class="btn btn-sm"
		disabled={busy || !canWrite || !listing?.writable || !selection.length}
		data-testid="filebrowser-upload"
		onclick={upload}>{t('filebrowser.upload')}</button
	>
</Section>
<Modal
	open={dialog !== null}
	onclose={() => {
		if (!busy) dialog = null;
	}}
	title={dialog ? t(`filebrowser.${dialog}`) : ''}
>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if dialog === 'remove'}<p>{t('filebrowser.remove_help', { name: selected?.name ?? '' })}</p>
		<label class="flex gap-2 my-3"
			><input class="checkbox" type="checkbox" bind:checked={confirm} />{t(
				'filebrowser.confirm_remove',
			)}</label
		>
	{:else}<TextField
			label={t('filebrowser.new_name')}
			bind:value={newName}
			validate={name}
			testid="filebrowser-new-name"
		/>{/if}
	{#snippet actions()}<button
			class="btn"
			disabled={busy}
			onclick={() => {
				dialog = null;
			}}>{t('filebrowser.cancel')}</button
		><button
			class="btn btn-primary"
			data-testid="filebrowser-confirm"
			disabled={busy || !canWrite || (dialog === 'remove' ? !confirm : !!name(newName))}
			onclick={mutate}>{t('filebrowser.confirm')}</button
		>{/snippet}
</Modal>
