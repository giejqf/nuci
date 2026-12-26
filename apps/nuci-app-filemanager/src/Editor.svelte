<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Text and hex editor for one file; saving replaces the file at once. -->
<script lang="ts">
	import { Binary, Save, Search, Type, Undo2, X } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Modal,
		Output,
		ResizePanel,
		Section,
		Select,
		TextField,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { base64, CHUNK, decode, filemanagerApi, type FileInfo } from './api';
	import { EDIT_MAX, encode, hex, places, text, unhex, type Layout } from './editor';
	import SearchWorker from './search.worker?worker&inline';
	import type { SearchResult } from './search.worker';

	interface Props {
		host: HostContext;
		file: string;
		prefs: Layout;
		dirty: boolean;
		onclose: () => void;
		onsaved: () => void;
	}
	let {
		host,
		file,
		prefs = $bindable(),
		dirty = $bindable(false),
		onclose,
		onsaved,
	}: Props = $props();
	const api = $derived(filemanagerApi(host));

	let metadata = $state<FileInfo | null>(null);
	let value = $state('');
	let hexMode = $state(false);
	let bom = false;
	let busy = $state(false);
	let error = $state('');
	let asking = $state(false);
	let activeId = '';
	let alive = true;
	let gutter: HTMLDivElement | undefined = $state();

	const canWrite = $derived(
		host.hasAccess('nuci-filemanager-write', 'write') && !!metadata?.writable,
	);
	const numbers = $derived(
		Array.from({ length: value.split('\n').length }, (_, i) =>
			hexMode ? (i * 16).toString(16).padStart(8, '0') : String(i + 1),
		).join('\n'),
	);
	const message = (e: unknown) => String((e as Error)?.message ?? e);

	function bytes() {
		try {
			return hexMode ? unhex(value) : encode(value, bom);
		} catch {
			throw Error(t('filemanager.invalid_hex'));
		}
	}

	async function load() {
		busy = true;
		error = '';
		found = null;
		try {
			metadata = await api.stat(file);
			if (metadata.type !== 'file' || metadata.size > EDIT_MAX)
				throw Error(t('filemanager.editor_limit'));
			const out = new Uint8Array(metadata.size);
			let offset = 0;
			while (offset < metadata.size) {
				const r = await api.read(metadata.path, offset, metadata.version);
				const part = decode(r.data);
				if (
					!part.length ||
					r.offset !== offset + part.length ||
					r.size !== metadata.size ||
					r.offset > metadata.size
				)
					throw Error(t('filemanager.transfer_failed'));
				out.set(part, offset);
				offset = r.offset;
			}
			try {
				const decoded = text(out);
				bom = decoded.bom;
				value = hexMode ? hex(out) : decoded.value;
			} catch {
				hexMode = true;
				bom = false;
				value = hex(out);
			}
			dirty = false;
		} catch (e) {
			error = message(e);
		} finally {
			busy = false;
		}
	}
	onMount(() => {
		void load();
		return () => {
			alive = false;
			stopSearch();
			if (activeId) void api.abort(activeId).catch(() => {});
		};
	});

	function switchMode() {
		try {
			const data = bytes();
			if (hexMode) {
				const decoded = text(data);
				bom = decoded.bom;
				value = decoded.value;
			} else value = hex(data);
			hexMode = !hexMode;
			found = null;
			error = '';
		} catch {
			error = t('filemanager.binary');
		}
	}

	async function save() {
		if (!metadata || !canWrite) return;
		busy = true;
		error = '';
		try {
			const data = bytes();
			if (data.length > EDIT_MAX) throw Error(t('filemanager.editor_limit'));
			// Refused when the file changed since it was opened.
			activeId = (await api.editBegin(metadata.path, metadata.version, data.length)).id;
			let offset = 0;
			while (offset < data.length) {
				if (!alive) throw Error(t('filemanager.cancelled'));
				const part = data.slice(offset, offset + CHUNK);
				const r = await api.chunk(activeId, offset, base64(part));
				if (r.offset !== offset + part.length)
					throw Error(t('filemanager.transfer_failed'));
				offset = r.offset;
			}
			if (!alive) throw Error(t('filemanager.cancelled'));
			await api.finish(activeId);
			activeId = '';
			metadata = await api.stat(metadata.path);
			dirty = false;
			toasts.success(t('filemanager.saved'));
			onsaved();
		} catch (e) {
			if (activeId) await api.abort(activeId).catch(() => {});
			activeId = '';
			error = message(e);
		} finally {
			busy = false;
		}
	}

	// A pattern such as (a+)+$ can run for minutes, so a worker searches and is stopped in time.
	const SEARCH_MS = 2000;
	let pattern = $state('');
	let kind = $state('text');
	let searching = $state(false);
	let searchError = $state('');
	let found = $state<{ count: number; places: string } | null>(null);
	let worker: Worker | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function stopSearch(failed = '') {
		worker?.terminate();
		worker = undefined;
		clearTimeout(timer);
		searching = false;
		searchError = failed;
	}
	function search() {
		stopSearch();
		found = null;
		let data: Uint8Array;
		try {
			data = bytes();
		} catch (e) {
			searchError = message(e);
			return;
		}
		searching = true;
		worker = new SearchWorker();
		worker.onmessage = (e: MessageEvent<SearchResult>) => {
			stopSearch(e.data.error ? t('filemanager.search_invalid') : '');
			if (!e.data.error)
				found = {
					count: e.data.matches.length,
					places: places(data, e.data.matches, hexMode),
				};
		};
		worker.onerror = () => stopSearch(t('filemanager.search_invalid'));
		worker.postMessage({ kind, pattern, data });
		timer = setTimeout(() => stopSearch(t('filemanager.search_timeout')), SEARCH_MS);
	}
</script>

<Section title={file} description={t('filemanager.editor_help')} testid="filemanager-editor">
	{#snippet actions()}
		<Button
			icon={hexMode ? Type : Binary}
			disabled={busy}
			onclick={switchMode}
			testid="filemanager-editor-mode"
			>{t(hexMode ? 'filemanager.to_text' : 'filemanager.to_hex')}</Button
		>
		<Button
			kind="ghost"
			icon={X}
			disabled={busy}
			onclick={() => (dirty ? (asking = true) : onclose())}
			testid="filemanager-editor-close">{t('ui.close')}</Button
		>
	{/snippet}
	{#if error}<Alert kind="error" testid="filemanager-editor-error">{error}</Alert>{/if}
	{#if metadata && !canWrite}
		<Alert testid="filemanager-editor-read-only">{t('filemanager.editor_read_only')}</Alert>
	{/if}
	<div>
		<ResizePanel bind:height={prefs.editorHeight} label={t('filemanager.editor_height')}>
			<div class="flex h-full min-w-0 overflow-hidden">
				{#if prefs.lineNumbers}<div
						bind:this={gutter}
						class="whitespace-pre bg-base-200 text-base-content/70 h-full shrink-0 overflow-hidden px-3 pt-3 pb-10 text-right font-mono text-sm leading-6 select-none"
						aria-hidden="true"
					>
						{numbers}
					</div>{/if}
				<!-- eslint-disable-next-line nuci/no-raw-elements -- fills a panel of any height next to line numbers that scroll with it -->
				<textarea
					class="bg-base-100 h-full min-w-0 flex-1 resize-none px-3 pt-3 font-mono text-sm leading-6"
					aria-label={t(hexMode ? 'filemanager.hex_content' : 'filemanager.text_content')}
					bind:value
					readonly={busy || !canWrite}
					wrap="off"
					spellcheck="false"
					autocapitalize="off"
					data-testid="filemanager-editor-content"
					oninput={() => {
						dirty = true;
						found = null;
					}}
					onscroll={(e) => {
						if (gutter) gutter.scrollTop = e.currentTarget.scrollTop;
					}}></textarea>
			</div>
		</ResizePanel>
	</div>
	<div class="flex flex-wrap items-center justify-between gap-3">
		<p class="text-base-content/70 min-w-0 flex-1 basis-56 text-sm">
			{t(hexMode ? 'filemanager.hex_hint' : 'filemanager.utf8_hint')}
		</p>
		{#if canWrite}
			<div class="ml-auto flex flex-wrap justify-end gap-2">
				<Button
					kind="ghost"
					icon={Undo2}
					disabled={busy || (!dirty && !error)}
					onclick={load}
					testid="filemanager-editor-discard">{t('filemanager.discard')}</Button
				>
				<Button
					kind="primary"
					icon={Save}
					{busy}
					disabled={!dirty}
					onclick={save}
					testid="filemanager-editor-save">{t('filemanager.save')}</Button
				>
			</div>
		{/if}
	</div>
</Section>

<Section title={t('filemanager.find')}>
	<form
		class="flex flex-wrap items-end gap-3"
		onsubmit={(e) => {
			e.preventDefault();
			search();
		}}
	>
		<div class="min-w-0 flex-1 basis-56">
			<TextField
				label={t('filemanager.search')}
				bind:value={pattern}
				autocomplete="off"
				testid="filemanager-search"
			/>
		</div>
		<div class="min-w-0 flex-1 basis-44 sm:max-w-48">
			<Select
				label={t('filemanager.search_kind')}
				bind:value={kind}
				options={['text', 'hex', 'regexp'].map((v) => ({
					value: v,
					label: t(`filemanager.search_${v}`),
				}))}
				testid="filemanager-search-kind"
			/>
		</div>
		<div class="pb-2">
			<Button
				type="submit"
				icon={Search}
				busy={searching}
				disabled={busy || !pattern}
				testid="filemanager-find">{t('filemanager.find')}</Button
			>
		</div>
	</form>
	{#if searchError}
		<Alert kind="error" testid="filemanager-search-error">{searchError}</Alert>
	{/if}
	{#if found}
		<p role="status" class="text-sm" data-testid="filemanager-search-results">
			{found.count
				? t(hexMode ? 'filemanager.matches_hex' : 'filemanager.matches', {
						count: found.count,
					})
				: t('filemanager.no_matches')}
		</p>
		{#if found.count}<Output text={found.places} label={t('filemanager.find')} />{/if}
	{/if}
</Section>

<Modal bind:open={asking} title={t('filemanager.close_title')}>
	<p>{t('filemanager.close_help', { name: file })}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (asking = false)}>{t('ui.cancel')}</Button>
		<Button
			kind="danger"
			onclick={() => {
				asking = false;
				onclose();
			}}
			testid="filemanager-editor-abandon">{t('filemanager.close_confirm')}</Button
		>
	{/snippet}
</Modal>
