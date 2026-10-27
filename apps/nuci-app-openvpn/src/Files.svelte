<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Files in /etc/openvpn: .ovpn/.conf configurations can be shown and edited
	(inline keys and passwords are hidden and kept as they are); certificates,
	keys and similar files can only be written, replaced and deleted, never
	read back. Files are saved at once (they are not uci); the router checks
	every name and writes only below /etc/openvpn.
-->
<script lang="ts">
	import { FilePlus, KeyRound, Pencil, Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DataTable,
		Field,
		formatBytes,
		formatDateTime,
		Modal,
		Section,
		Select,
		TextField,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { FILE_RE, openvpnApi, type VpnFile } from './api';

	let { host, onchange }: { host: HostContext; onchange?: () => void } = $props();
	const api = $derived(openvpnApi(host));
	const canWrite = $derived(host.hasAccess('nuci-app-openvpn', 'write'));

	let files = $state<VpnFile[] | null>(null);
	let busy = $state(false);

	// Editor: show/edit a configuration, replace a credential file, or create a file.
	let editor = $state<{ mode: 'edit' | 'replace' | 'new'; name: string } | null>(null);
	let content = $state('');
	let newName = $state('');
	let loading = $state(false);
	let hasSecrets = $state(false);

	// Static key generation
	let keyOpen = $state(false);
	let keyName = $state('ta.key');
	let keyKind = $state<'tls-crypt' | 'secret'>('tls-crypt');

	let removing = $state<string | null>(null);

	const existing = $derived(new Set((files ?? []).map((f) => f.name)));
	const nameError = (v: string) =>
		v === '' || FILE_RE.test(v) ? null : 'openvpn.file_name_invalid';
	const newError = $derived(
		nameError(newName) ?? (newName && existing.has(newName) ? 'openvpn.file_exists' : null),
	);
	const keyError = $derived(
		keyName === ''
			? null
			: !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}\.key$/.test(keyName)
				? 'openvpn.key_name_invalid'
				: existing.has(keyName)
					? 'openvpn.file_exists'
					: null,
	);

	async function load() {
		try {
			files = (await api.files()).files;
		} catch (e) {
			files = files ?? [];
			toasts.error(String((e as Error)?.message ?? e));
		}
	}
	onMount(() => void load());

	async function open(mode: 'edit' | 'replace' | 'new', name = '') {
		editor = { mode, name };
		content = '';
		newName = '';
		hasSecrets = false;
		if (mode !== 'edit') return;
		loading = true;
		try {
			const r = await api.readFile(name);
			content = r.content;
			hasSecrets = r.secrets;
		} catch (e) {
			editor = null;
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			loading = false;
		}
	}

	async function save() {
		if (!editor) return;
		const name = editor.mode === 'new' ? newName : editor.name;
		busy = true;
		try {
			await api.writeFile(name, content);
			toasts.success(t('openvpn.file_saved', { name }));
			editor = null;
			content = '';
			await load();
			onchange?.();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}

	async function genkey() {
		busy = true;
		try {
			await api.genkey(keyName, keyKind);
			toasts.success(t('openvpn.key_generated', { name: keyName }));
			keyOpen = false;
			await load();
			onchange?.();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}

	async function remove() {
		if (!removing) return;
		const name = removing;
		busy = true;
		try {
			await api.deleteFile(name);
			toasts.success(t('openvpn.file_deleted', { name }));
			removing = null;
			await load();
			onchange?.();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}

	const saveDisabled = $derived(
		busy ||
			loading ||
			content.trim() === '' ||
			(editor?.mode === 'new' && (!newName || !!newError)),
	);
</script>

<Section title={t('openvpn.files')} description={t('openvpn.files_help')} testid="openvpn-files">
	{#if files}
		<DataTable
			testid="openvpn-files-table"
			caption={t('openvpn.files')}
			rows={files}
			rowKey={(f) => f.name}
			empty={t('openvpn.files_empty')}
			columns={[
				{ key: 'name', label: t('openvpn.file_name') },
				{ key: 'kind', label: t('openvpn.file_kind') },
				{ key: 'size', label: t('openvpn.file_size'), align: 'right' },
				{ key: 'mtime', label: t('openvpn.file_modified') },
				{ key: 'actions', label: t('ui.actions'), align: 'right' },
			]}
		>
			{#snippet cell(f, c)}
				{#if c.key === 'name'}
					<span class="font-mono text-xs" data-testid="openvpn-file-{f.name}"
						>{f.name}</span
					>
				{:else if c.key === 'kind'}
					{f.kind === 'config' ? t('openvpn.kind_config') : t('openvpn.kind_credential')}
					{#if f.secrets}<span class="badge badge-ghost badge-sm ml-1"
							>{t('openvpn.has_secrets')}</span
						>{/if}
				{:else if c.key === 'size'}
					{formatBytes(f.size)}
				{:else if c.key === 'mtime'}
					{formatDateTime(f.mtime)}
				{:else}
					<div class="flex justify-end gap-1">
						<button
							type="button"
							class="btn btn-ghost btn-xs"
							aria-label={t(
								f.kind === 'config'
									? 'openvpn.file_edit_of'
									: 'openvpn.file_replace_of',
								{ name: f.name },
							)}
							disabled={!canWrite && f.kind !== 'config'}
							onclick={() => open(f.kind === 'config' ? 'edit' : 'replace', f.name)}
							data-testid="openvpn-file-edit-{f.name}"
							><Pencil size={14} aria-hidden="true" /></button
						>
						{#if canWrite}
							<button
								type="button"
								class="btn btn-ghost btn-xs"
								aria-label={t('openvpn.file_delete_of', { name: f.name })}
								onclick={() => (removing = f.name)}
								data-testid="openvpn-file-delete-{f.name}"
								><Trash2 size={14} aria-hidden="true" /></button
							>
						{/if}
					</div>
				{/if}
			{/snippet}
		</DataTable>
	{:else}
		<span class="loading loading-spinner" role="status" aria-label={t('openvpn.loading')}
		></span>
	{/if}
	{#if canWrite}
		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm"
				onclick={() => open('new')}
				data-testid="openvpn-file-new"
				><FilePlus size={16} aria-hidden="true" />{t('openvpn.file_new')}</button
			>
			<button
				type="button"
				class="btn btn-sm"
				onclick={() => (keyOpen = true)}
				data-testid="openvpn-genkey"
				><KeyRound size={16} aria-hidden="true" />{t('openvpn.genkey')}</button
			>
		</div>
	{/if}
</Section>

<Modal
	open={editor !== null}
	title={editor?.mode === 'edit'
		? t('openvpn.file_edit', { name: editor.name })
		: editor?.mode === 'replace'
			? t('openvpn.file_replace', { name: editor.name })
			: t('openvpn.file_new')}
	onclose={() => (editor = null)}
	locked={busy}
	testid="openvpn-file-editor"
>
	{#if editor?.mode === 'new'}
		<TextField
			label={t('openvpn.file_name')}
			bind:value={newName}
			validate={() => newError}
			description={t('openvpn.file_name_help')}
			testid="openvpn-file-name"
		/>
	{/if}
	{#if editor?.mode === 'replace'}
		<p class="text-sm">{t('openvpn.replace_help')}</p>
	{:else if hasSecrets}
		<p class="text-sm" data-testid="openvpn-file-hidden">{t('openvpn.hidden_help')}</p>
	{/if}
	{#if loading}
		<span class="loading loading-spinner" role="status" aria-label={t('openvpn.loading')}
		></span>
	{:else}
		<Field
			id="openvpn-file-content"
			label={t('openvpn.file_content')}
			description={editor?.mode === 'new' ? t('openvpn.file_content_help') : undefined}
		>
			<textarea
				id="openvpn-file-content"
				class="textarea w-full font-mono text-xs"
				rows="14"
				spellcheck="false"
				autocomplete="off"
				readonly={!canWrite}
				bind:value={content}
				data-testid="openvpn-file-content"></textarea>
		</Field>
	{/if}
	{#snippet actions()}
		<button type="button" class="btn btn-ghost" onclick={() => (editor = null)}
			>{canWrite ? t('ui.cancel') : t('ui.close')}</button
		>
		{#if canWrite}
			<button
				type="button"
				class="btn btn-primary"
				disabled={saveDisabled}
				onclick={save}
				data-testid="openvpn-file-save">{t('openvpn.file_save')}</button
			>
		{/if}
	{/snippet}
</Modal>

<Modal bind:open={keyOpen} title={t('openvpn.genkey')} locked={busy} testid="openvpn-genkey-modal">
	<p class="text-sm">{t('openvpn.genkey_help')}</p>
	<TextField
		label={t('openvpn.file_name')}
		bind:value={keyName}
		validate={() => keyError}
		testid="openvpn-genkey-name"
	/>
	<Select
		label={t('openvpn.genkey_kind')}
		value={keyKind}
		options={[
			{ value: 'tls-crypt', label: t('openvpn.genkey_tls_crypt') },
			{ value: 'secret', label: t('openvpn.genkey_secret') },
		]}
		testid="openvpn-genkey-kind"
		onchange={(v) => (keyKind = v as 'tls-crypt' | 'secret')}
	/>
	{#snippet actions()}
		<button type="button" class="btn btn-ghost" onclick={() => (keyOpen = false)}
			>{t('ui.cancel')}</button
		>
		<button
			type="button"
			class="btn btn-primary"
			disabled={busy || !keyName || !!keyError}
			onclick={genkey}
			data-testid="openvpn-genkey-create">{t('openvpn.genkey_create')}</button
		>
	{/snippet}
</Modal>

<Modal
	open={removing !== null}
	title={t('openvpn.file_delete')}
	onclose={() => (removing = null)}
	locked={busy}
	testid="openvpn-file-delete-modal"
>
	<p>{t('openvpn.file_delete_confirm', { name: removing ?? '' })}</p>
	{#snippet actions()}
		<button type="button" class="btn btn-ghost" onclick={() => (removing = null)}
			>{t('ui.cancel')}</button
		>
		<button
			type="button"
			class="btn btn-error"
			disabled={busy}
			onclick={remove}
			data-testid="openvpn-file-delete-confirm">{t('openvpn.file_delete')}</button
		>
	{/snippet}
</Modal>
