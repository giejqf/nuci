<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Files in /etc/openvpn: .ovpn/.conf configurations can be shown and edited
	(inline keys and passwords are hidden and kept as they are); certificates,
	keys and similar files can only be written, replaced and deleted, never
	read back. Files are saved at once (they are not uci); the router checks
	every name and writes only below /etc/openvpn.
-->
<script lang="ts">
	import { Eye, FilePlus, KeyRound, Pencil, Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		FileField,
		Form,
		formatBytes,
		formatDateTime,
		Loading,
		Modal,
		Section,
		Select,
		TextArea,
		TextField,
		toasts,
		validators,
	} from '@nuci/ui';
	import { openvpnApi, type VpnFile } from './api';
	import { fileContent, fileName, keyFileName } from './validate';

	let {
		host,
		files,
		onchange,
	}: { host: HostContext; files: VpnFile[] | null; onchange: () => void } = $props();
	const api = $derived(openvpnApi(host));
	const canWrite = $derived(host.hasAccess('nuci-app-openvpn', 'write'));

	let busy = $state(false);
	let form = $state<{ reveal(): boolean }>();

	/** Show or edit a configuration, replace a credential file, or add a file. */
	let editor = $state<{ mode: 'edit' | 'replace' | 'new'; name: string } | null>(null);
	let content = $state('');
	let loading = $state(false);
	let hasSecrets = $state(false);

	let keyOpen = $state(false);
	let keyName = $state('ta.key');
	let keyKind = $state('tls-crypt');
	let removing = $state<string | null>(null);

	const free = (v: string) =>
		(files ?? []).some((f) => f.name === v) ? 'openvpn.file_exists' : null;
	const fail = (e: unknown) => toasts.error(String((e as Error)?.message ?? e));

	async function open(mode: 'edit' | 'replace' | 'new', name = '') {
		editor = { mode, name };
		content = '';
		hasSecrets = false;
		if (mode !== 'edit') return;
		loading = true;
		try {
			const r = await api.readFile(name);
			content = r.content;
			hasSecrets = r.secrets;
		} catch (e) {
			editor = null;
			fail(e);
		} finally {
			loading = false;
		}
	}

	async function choose(chosen: File[]) {
		const file = chosen[0];
		if (!file || !editor) return;
		if (file.size > 48 * 1024) return toasts.error(t('openvpn.file_too_big'));
		content = await file.text();
		if (editor.mode === 'new' && !editor.name) editor.name = file.name;
	}

	/** Runs a change on the router and reads the list again. */
	async function change(work: () => Promise<unknown>, done: string, close: () => void) {
		busy = true;
		try {
			await work();
			toasts.success(done);
			close();
			onchange();
		} catch (e) {
			fail(e);
		} finally {
			busy = false;
		}
	}

	function save() {
		if (!editor || !form?.reveal()) return;
		const { name } = editor;
		void change(
			() => api.writeFile(name, content),
			t('openvpn.file_saved', { name }),
			() => {
				editor = null;
				content = '';
			},
		);
	}

	function genkey() {
		if (!form?.reveal()) return;
		void change(
			() => api.genkey(keyName, keyKind as 'tls-crypt' | 'secret'),
			t('openvpn.key_generated', { name: keyName }),
			() => (keyOpen = false),
		);
	}

	function remove() {
		const name = removing;
		if (!name) return;
		void change(
			() => api.deleteFile(name),
			t('openvpn.file_deleted', { name }),
			() => (removing = null),
		);
	}
</script>

<Section title={t('openvpn.files')} description={t('openvpn.files_help')}>
	{#if files}
		<DataTable
			testid="openvpn-files-table"
			rows={files}
			rowKey={(f) => f.name}
			filter={files.length > 10}
			empty={t('openvpn.files_empty')}
			columns={[
				{ key: 'name', label: t('openvpn.file_name'), sortable: true, mono: true },
				{ key: 'kind', label: t('openvpn.file_kind') },
				{ key: 'size', label: t('openvpn.file_size'), align: 'right' },
				{ key: 'mtime', label: t('openvpn.file_modified'), sortable: true },
				{ key: 'actions', label: t('ui.actions'), align: 'right' },
			]}
		>
			{#snippet cell(f, c)}
				{#if c.key === 'name'}{f.name}
				{:else if c.key === 'kind'}
					<span class="inline-flex flex-wrap items-center gap-2 max-md:justify-end">
						{t(f.kind === 'config' ? 'openvpn.config' : 'openvpn.kind_credential')}
						{#if f.secrets}<Badge>{t('openvpn.has_secrets')}</Badge>{/if}
					</span>
				{:else if c.key === 'size'}{formatBytes(f.size)}
				{:else if c.key === 'mtime'}{formatDateTime(f.mtime)}
				{:else}
					{#if canWrite || f.kind === 'config'}
						<Button
							kind="ghost"
							size="xs"
							icon={canWrite ? Pencil : Eye}
							label={t(
								!canWrite
									? 'ui.view_entry'
									: f.kind === 'config'
										? 'ui.edit_entry'
										: 'openvpn.file_replace',
								{ name: f.name },
							)}
							onclick={() => open(f.kind === 'config' ? 'edit' : 'replace', f.name)}
							testid="openvpn-file-edit-{f.name}"
						/>
					{/if}
					{#if canWrite}
						<Button
							kind="ghost-danger"
							size="xs"
							icon={Trash2}
							label={t('ui.delete_entry', { name: f.name })}
							onclick={() => (removing = f.name)}
							testid="openvpn-file-delete-{f.name}"
						/>
					{/if}
				{/if}
			{/snippet}
		</DataTable>
		{#if canWrite}
			<div class="flex flex-wrap gap-2">
				<Button icon={FilePlus} onclick={() => open('new')} testid="openvpn-file-new"
					>{t('openvpn.file_new')}</Button
				>
				<Button icon={KeyRound} onclick={() => (keyOpen = true)} testid="openvpn-genkey"
					>{t('openvpn.genkey')}</Button
				>
			</div>
		{/if}
	{:else}
		<Loading />
	{/if}
</Section>

<Modal
	open={editor !== null}
	title={editor?.mode === 'edit'
		? editor.name
		: editor?.mode === 'replace'
			? t('openvpn.file_replace', { name: editor.name })
			: t('openvpn.file_new')}
	onclose={() => (editor = null)}
	locked={busy}
	testid="openvpn-file-editor"
>
	{#if editor}
		<Form bind:this={form}>
			<div class="flex flex-col gap-2">
				{#if editor.mode === 'replace'}
					<Alert>{t('openvpn.replace_help')}</Alert>
				{:else if hasSecrets}
					<Alert testid="openvpn-file-hidden">{t('openvpn.hidden_help')}</Alert>
				{/if}
				{#if editor.mode !== 'edit'}
					<FileField
						label={t('openvpn.file_choose')}
						description={t('openvpn.file_choose_help')}
						onfiles={choose}
						testid="openvpn-file-choose"
					/>
				{/if}
				{#if editor.mode === 'new'}
					<TextField
						label={t('openvpn.file_name')}
						bind:value={editor.name}
						validate={validators.all(validators.required, fileName, free)}
						placeholder="office.ovpn"
						testid="openvpn-file-name"
					/>
				{/if}
				{#if loading}
					<Loading />
				{:else}
					<TextArea
						label={t('openvpn.file_content')}
						bind:value={content}
						rows={14}
						readonly={!canWrite}
						validate={fileContent}
						testid="openvpn-file-content"
					/>
				{/if}
			</div>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" disabled={busy} onclick={() => (editor = null)}
			>{t(canWrite ? 'ui.cancel' : 'ui.close')}</Button
		>
		{#if canWrite}
			<Button
				kind="primary"
				disabled={loading}
				{busy}
				onclick={save}
				testid="openvpn-file-save">{t('openvpn.file_save')}</Button
			>
		{/if}
	{/snippet}
</Modal>

<Modal bind:open={keyOpen} title={t('openvpn.genkey')} locked={busy} testid="openvpn-genkey-modal">
	{#if keyOpen}
		<Form bind:this={form}>
			<div class="flex flex-col gap-2">
				<p class="text-sm">{t('openvpn.genkey_help')}</p>
				<TextField
					label={t('openvpn.file_name')}
					bind:value={keyName}
					validate={validators.all(validators.required, keyFileName, free)}
					testid="openvpn-genkey-name"
				/>
				<Select
					label={t('openvpn.genkey_kind')}
					bind:value={keyKind}
					options={[
						{ value: 'tls-crypt', label: t('openvpn.genkey_tls_crypt') },
						{ value: 'secret', label: t('openvpn.genkey_secret') },
					]}
					testid="openvpn-genkey-kind"
				/>
			</div>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" disabled={busy} onclick={() => (keyOpen = false)}
			>{t('ui.cancel')}</Button
		>
		<Button kind="primary" {busy} onclick={genkey} testid="openvpn-genkey-create"
			>{t('openvpn.genkey_create')}</Button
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
	<p class="text-sm">{t('openvpn.file_delete_confirm', { name: removing ?? '' })}</p>
	{#snippet actions()}
		<Button kind="ghost" disabled={busy} onclick={() => (removing = null)}
			>{t('ui.cancel')}</Button
		>
		<Button kind="danger" {busy} onclick={remove} testid="openvpn-file-delete-confirm"
			>{t('ui.delete')}</Button
		>
	{/snippet}
</Modal>
