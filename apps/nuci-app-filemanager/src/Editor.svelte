<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, Select, TextField, ResizePanel } from '@nuci/ui';
	import { filemanagerApi, base64, decode, CHUNK, type FileInfo } from './api';
	import { EDIT_MAX, hex, unhex, text, encode, type Layout } from './editor';
	import SearchWorker from './search.worker?worker&inline';
	import type { SearchResult } from './search.worker';
	let {
		host,
		file,
		asHex = false,
		prefs,
		onclose,
		ondirty,
		onsaved,
	}: {
		host: HostContext;
		file: string;
		asHex?: boolean;
		prefs: Layout;
		onclose: () => void;
		ondirty: (dirty: boolean) => void;
		onsaved: () => void;
	} = $props();
	const api = $derived(filemanagerApi(host)),
		canWrite = $derived(host.hasAccess('nuci-filemanager-write', 'write'));
	let metadata = $state<FileInfo | null>(null),
		value = $state(''),
		hexMode = $state(false),
		bom = $state(false),
		busy = $state(false),
		error = $state(''),
		saved = $state(false),
		dirty = $state(false),
		pattern = $state(''),
		searchKind = $state('text'),
		matches = $state<number[]>([]),
		searching = $state(false),
		activeId = '';
	let worker: Worker | undefined,
		timer: ReturnType<typeof setTimeout> | undefined,
		alive = true;
	const lines = $derived(value.split('\n').length),
		offsets = $derived(
			Array.from({ length: lines }, (_, i) =>
				hexMode ? (i * 16).toString(16).padStart(8, '0') : String(i + 1),
			).join('\n'),
		);
	$effect(() => ondirty(dirty));
	function bytes() {
		try {
			return hexMode ? unhex(value) : encode(value, bom);
		} catch {
			throw Error(t('filemanager.invalid_hex'));
		}
	}
	function stopSearch() {
		worker?.terminate();
		worker = undefined;
		clearTimeout(timer);
		searching = false;
	}
	async function load() {
		busy = true;
		error = '';
		try {
			metadata = await api.stat(file);
			if (metadata.type !== 'file' || metadata.size > EDIT_MAX)
				throw Error(t('filemanager.editor_limit'));
			let offset = 0;
			const out = new Uint8Array(metadata.size);
			while (offset < metadata.size) {
				const r = await api.read(metadata.path, offset, metadata.version),
					part = decode(r.data);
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
				value = hex(out);
				bom = false;
			}
			dirty = false;
			saved = false;
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	onMount(() => {
		hexMode = asHex;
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
			matches = [];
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
			const begun = await api.editBegin(metadata.path, metadata.version, data.length);
			activeId = begun.id;
			let offset = 0;
			while (offset < data.length) {
				if (!alive) throw Error(t('filemanager.cancelled'));
				const part = data.slice(offset, offset + CHUNK),
					r = await api.chunk(activeId, offset, base64(part));
				if (r.offset !== offset + part.length)
					throw Error(t('filemanager.transfer_failed'));
				offset = r.offset;
			}
			if (!alive) throw Error(t('filemanager.cancelled'));
			await api.finish(activeId);
			activeId = '';
			metadata = await api.stat(metadata.path);
			onsaved();
			dirty = false;
			saved = true;
		} catch (e) {
			if (activeId) await api.abort(activeId).catch(() => {});
			activeId = '';
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function search() {
		stopSearch();
		error = '';
		matches = [];
		try {
			const data = bytes();
			worker = new SearchWorker();
			searching = true;
			worker.onmessage = (e: MessageEvent<SearchResult>) => {
				if (e.data.error) error = t('filemanager.search_invalid');
				else matches = e.data.matches;
				stopSearch();
			};
			worker.onerror = () => {
				error = t('filemanager.search_invalid');
				stopSearch();
			};
			worker.postMessage({ kind: searchKind, pattern, data });
			timer = setTimeout(() => {
				stopSearch();
				error = t('filemanager.search_timeout');
			}, 500);
		} catch {
			error = t('filemanager.invalid_hex');
		}
	}
</script>

<Section title={t('filemanager.editor')} description={t('filemanager.editor_help')}>
	<p data-testid="filemanager-editor-path">{file}</p>
	{#if error}<p role="alert" class="text-error" data-testid="filemanager-editor-error">
			{error}
		</p>{/if}
	<div class="flex flex-wrap gap-2 my-3">
		<button
			class="btn btn-sm"
			disabled={busy}
			onclick={switchMode}
			data-testid="filemanager-editor-mode"
			>{hexMode ? t('filemanager.to_text') : t('filemanager.to_hex')}</button
		><button
			class="btn btn-sm btn-primary"
			disabled={busy || !canWrite || !metadata?.writable || !dirty}
			onclick={save}
			data-testid="filemanager-editor-save">{t('filemanager.save')}</button
		><button class="btn btn-sm" disabled={busy || dirty} onclick={onclose}
			>{t('filemanager.close_editor')}</button
		><button class="btn btn-sm" disabled={busy} onclick={load}
			>{t('filemanager.discard')}</button
		>
	</div>
	<p role="status" data-testid="filemanager-editor-status">
		{busy
			? t('filemanager.working')
			: dirty
				? t('filemanager.unsaved')
				: saved
					? t('filemanager.saved')
					: ''}
	</p>
	<ResizePanel bind:height={prefs.editorHeight} label={t('filemanager.editor_height')}>
		<div class="flex h-full min-w-0">
			{#if prefs.lineNumbers}<pre
					class="font-mono text-sm leading-6 p-3 bg-base-200 select-none"
					aria-hidden="true">{offsets}</pre>{/if}
			<textarea
				class="textarea font-mono text-sm leading-6 flex-1 rounded-none resize-none h-full min-w-0"
				aria-label={hexMode ? t('filemanager.hex_content') : t('filemanager.text_content')}
				bind:value
				readonly={busy || !canWrite || !metadata?.writable}
				wrap="off"
				spellcheck="false"
				data-testid="filemanager-editor-content"
				oninput={() => {
					dirty = true;
					saved = false;
					matches = [];
				}}></textarea>
		</div>
	</ResizePanel>
	<p>{hexMode ? t('filemanager.hex_hint') : t('filemanager.utf8_hint')}</p>
	<div class="flex flex-wrap items-end gap-3">
		<TextField
			label={t('filemanager.search')}
			bind:value={pattern}
			testid="filemanager-search"
		/><Select
			label={t('filemanager.search_kind')}
			bind:value={searchKind}
			options={['text', 'hex', 'regexp'].map((value) => ({
				value,
				label: t(`filemanager.search_${value}`),
			}))}
		/><button class="btn btn-sm" disabled={busy || searching || !pattern} onclick={search}
			>{t('filemanager.find')}</button
		>
	</div>
	<p role="status" data-testid="filemanager-search-results">
		{t('filemanager.matches', { count: matches.length })}
	</p>
	{#if matches.length}<p class="font-mono break-all">
			{matches.map((n) => n.toString(16).padStart(8, '0')).join(', ')}
		</p>{/if}
</Section>
