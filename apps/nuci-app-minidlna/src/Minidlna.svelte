<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Media server: minidlna's state, library counts and connected
	players (from its status page), its settings and media folders (staged in
	the host; an apply restarts it), and a full rescan (nuci.minidlna, a job).
-->
<script lang="ts">
	import { FolderSync, Pencil, Plus, Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Fields,
		Form,
		getNuciContext,
		ListField,
		Loading,
		Modal,
		poll,
		Section,
		Select,
		ServiceControls,
		Stat,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { minidlnaApi, type Action, type Status } from './api';
	import {
		folderEntry,
		folderPath,
		KINDS,
		parseFolder,
		requiredDevices,
		requiredPort,
		type Folder,
		type Kind,
	} from './folders';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(minidlnaApi(host));
	const S = 'config';

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	const writable = $derived(host.uci.canWrite('minidlna'));
	const canControl = $derived(host.hasAccess('nuci-app-minidlna', 'write'));
	const loaded = $derived(uci.isLoaded('minidlna') && !!uci.getSection('minidlna', S));
	const num = $derived(new Intl.NumberFormat(host.locale));
	const message = (e: unknown) => String((e as Error)?.message ?? e);

	// A single `option media_dir` is one path, also with spaces in it.
	const entries = $derived.by(() => {
		const v = loaded ? uci.get('minidlna', S, 'media_dir') : undefined;
		return Array.isArray(v) ? v : v ? [v] : [];
	});
	const folders = $derived(entries.map((e, index) => ({ index, ...parseFolder(e) })));
	const kindLabel: Record<Kind, string> = {
		A: t('dlna.kind.audio'),
		V: t('dlna.kind.video'),
		P: t('dlna.kind.pictures'),
	};
	const kindOptions = KINDS.map((k) => ({ value: k, label: kindLabel[k] }));
	const kindsText = (f: Folder) =>
		f.kinds.length ? f.kinds.map((k) => kindLabel[k]).join(', ') : t('dlna.kind.all');

	/** The folder in the dialog; index -1 is a new one. */
	let editing = $state<{ index: number; kinds: string[]; path: string } | null>(null);
	let form = $state<{ reveal(): boolean }>();

	const setEntries = (list: string[]) =>
		uci.set('minidlna', S, 'media_dir', list.length ? list : null);
	const unusedPath = (v: string) =>
		folders.some((f) => f.index !== editing?.index && f.path === v) ? 'dlna.path_used' : null;

	function folderDone() {
		if (!editing || !form?.reveal()) return;
		const entry = folderEntry({ kinds: editing.kinds as Kind[], path: editing.path });
		const i = editing.index;
		setEntries(i < 0 ? [...entries, entry] : entries.map((e, j) => (j === i ? entry : e)));
		editing = null;
	}

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('minidlna').catch((e: unknown) => (error = message(e)));
		return poll(refresh, 5000);
	});

	async function act(call: () => Promise<unknown>) {
		busy = true;
		try {
			await call();
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction) => act(() => api.service(action as Action));
	const rescan = () =>
		act(async () => {
			await api.rescan();
			toasts.success(t('dlna.rescan_started'));
		});
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('dlna.help')}>
	{#if st}
		<ServiceControls
			testid="dlna"
			running={st.running}
			enabled={st.boot}
			{canControl}
			busy={busy || uci.busy || st.job.running}
			blocked={!st.ready}
			rc={st.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if st?.library?.version}<Badge mono>MiniDLNA {st.library.version}</Badge>{/if}
			{/snippet}
			<Button
				icon={FolderSync}
				disabled={busy || uci.busy || st.job.running || !st.running}
				onclick={rescan}
				testid="dlna-rescan">{t('dlna.rescan')}</Button
			>
		</ServiceControls>
		{#if !st.ready}<Alert testid="dlna-off">{t('dlna.off')}</Alert>{/if}
		{#if st.library}
			<dl class="grid gap-x-8 sm:grid-cols-3" data-testid="dlna-library">
				<Stat label={t('dlna.audio')} value={num.format(st.library.audio ?? 0)} />
				<Stat label={t('dlna.video')} value={num.format(st.library.video ?? 0)} />
				<Stat
					label={t('dlna.pictures')}
					value={num.format(st.library.image ?? 0)}
					testid="dlna-pictures"
				/>
			</dl>
		{:else if st.running}
			<p class="text-base-content/70 text-sm">{t('dlna.no_library')}</p>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if st?.library}
	<Section title={t('dlna.clients')}>
		<DataTable
			testid="dlna-clients"
			columns={[
				{ key: 'type', label: t('dlna.client_type') },
				{ key: 'ip', label: t('dlna.client_ip'), mono: true },
				{ key: 'mac', label: t('dlna.client_mac'), mono: true },
				{ key: 'connections', label: t('dlna.client_conns'), align: 'right' },
			]}
			rows={st.library.clients}
			rowKey={(c) => c.mac + c.ip}
			empty={t('dlna.no_clients')}
		>
			{#snippet cell(c, col)}
				{#if col.key === 'type'}{c.type}
				{:else if col.key === 'connections'}{num.format(c.connections)}
				{:else}{col.key === 'ip' ? c.ip : c.mac}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

{#if loaded}
	<Section title={t('dlna.folders')} description={t('dlna.folders_help')}>
		<DataTable
			testid="dlna-folders"
			columns={[
				{ key: 'path', label: t('dlna.path'), mono: true },
				{ key: 'kinds', label: t('dlna.kind') },
				...(writable ? [{ key: 'actions', label: '', align: 'right' as const }] : []),
			]}
			rows={folders}
			rowKey={(f) => f.index}
			empty={t('dlna.no_folders')}
		>
			{#snippet cell(f, col)}
				{#if col.key === 'path'}{f.path}
				{:else if col.key === 'kinds'}{kindsText(f)}
				{:else}
					<Button
						kind="ghost"
						size="xs"
						icon={Pencil}
						label={t('ui.edit_entry', { name: f.path })}
						onclick={() =>
							(editing = { index: f.index, kinds: [...f.kinds], path: f.path })}
					/>
					<Button
						kind="ghost-danger"
						size="xs"
						icon={Trash2}
						label={t('ui.delete_entry', { name: f.path })}
						onclick={() => setEntries(entries.filter((_, j) => j !== f.index))}
					/>
				{/if}
			{/snippet}
		</DataTable>
		{#if writable}
			<div>
				<Button
					icon={Plus}
					onclick={() => (editing = { index: -1, kinds: [], path: '' })}
					testid="dlna-folder-add">{t('dlna.add_folder')}</Button
				>
			</div>
		{/if}
	</Section>

	<Section title={t('dlna.settings')}>
		<Fields>
			<Toggle
				label={t('dlna.enabled')}
				uci="minidlna.{S}.enabled"
				description={t('dlna.enabled_help')}
				testid="dlna-enabled"
			/>
			<TextField
				label={t('dlna.name')}
				uci="minidlna.{S}.friendly_name"
				description={t('dlna.name_help')}
				testid="dlna-name"
			/>
			<TextField
				label={t('dlna.interface')}
				uci="minidlna.{S}.interface"
				validate={requiredDevices}
				placeholder="br-lan"
				description={t('dlna.interface_help')}
				testid="dlna-interface"
			/>
			<TextField
				label={t('dlna.port')}
				uci="minidlna.{S}.port"
				validate={requiredPort}
				placeholder="8200"
				testid="dlna-port"
			/>
			<Select
				label={t('dlna.root')}
				uci="minidlna.{S}.root_container"
				options={[
					{ value: '.', label: t('dlna.root.standard') },
					{ value: 'B', label: t('dlna.root.folders') },
					{ value: 'M', label: t('dlna.root.music') },
					{ value: 'V', label: t('dlna.root.video') },
					{ value: 'P', label: t('dlna.root.pictures') },
				]}
				placeholder={t('dlna.root.standard')}
			/>
			<Toggle
				label={t('dlna.inotify')}
				uci="minidlna.{S}.inotify"
				default={true}
				description={t('dlna.inotify_help')}
			/>
			<Toggle
				label={t('dlna.strict')}
				uci="minidlna.{S}.strict_dlna"
				description={t('dlna.strict_help')}
			/>
			<Toggle
				label={t('dlna.tivo')}
				uci="minidlna.{S}.enable_tivo"
				description={t('dlna.tivo_help')}
			/>
		</Fields>
	</Section>
{/if}

<Modal
	open={!!editing}
	title={t(editing && editing.index >= 0 ? 'dlna.edit_folder' : 'dlna.add_folder')}
	onclose={() => (editing = null)}
	testid="dlna-folder-editor"
>
	{#if editing}
		<Form bind:this={form} onsubmit={folderDone}>
			<TextField
				label={t('dlna.path')}
				bind:value={editing.path}
				validate={validators.all(validators.required, folderPath, unusedPath)}
				placeholder="/mnt/sda1/media"
				description={t('dlna.path_help')}
				testid="dlna-folder-path"
			/>
			<ListField
				label={t('dlna.kind')}
				options={kindOptions}
				bind:values={editing.kinds}
				description={t('dlna.kind_help')}
				testid="dlna-folder-kind"
			/>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (editing = null)}>{t('ui.cancel')}</Button>
		<Button kind="primary" onclick={folderDone} testid="dlna-folder-done">{t('ui.done')}</Button
		>
	{/snippet}
</Modal>
