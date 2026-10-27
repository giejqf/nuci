<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → OpenVPN: the service, its instances (sections of
	/etc/config/openvpn, staged in the host and applied from its apply bar
	with rollback; an apply reloads the running service), their state from
	procd and the log, start/stop/restart as a job, and the files in
	/etc/openvpn. Private keys are never shown: options hold paths only.
-->
<script lang="ts">
	import { Pencil, Play, Plus, RotateCw, ScrollText, Square, Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DataTable,
		formatBytes,
		getNuciContext,
		Modal,
		poll,
		Section,
		Select,
		TextField,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		NAME_RE,
		openvpnApi,
		type Action,
		type Instance,
		type LogLine,
		type Status,
		type VpnFile,
	} from './api';
	import Files from './Files.svelte';
	import InstanceEditor from './InstanceEditor.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(openvpnApi(host));

	let st = $state<Status | null>(null);
	let files = $state<VpnFile[]>([]);
	let busy = $state(false);
	/** The job that was running before our action; its result is not ours. */
	let waitingFor = $state<{ started: number | null | undefined; label: string } | null>(null);

	const canRun = $derived(host.hasAccess('nuci-app-openvpn', 'write'));
	const writable = $derived(host.uci.canWrite('openvpn'));
	const loaded = $derived(uci.isLoaded('openvpn'));
	const working = $derived(busy || !!st?.job.running);

	const flag = (v: unknown) => ['1', 'true', 'yes', 'on', 'enabled'].includes(String(v ?? ''));
	const opt = (s: string, o: string) => uci.get('openvpn', s, o);
	const isEnabled = (s: string) => flag(opt(s, 'enabled')) || flag(opt(s, 'enable'));
	const roleOf = (s: string) =>
		opt(s, 'config')
			? 'file'
			: flag(opt(s, 'client'))
				? 'client'
				: opt(s, 'server') || opt(s, 'server_bridge')
					? 'server'
					: 'custom';
	const listOf = (v: unknown): string[] => (Array.isArray(v) ? v : v ? [String(v)] : []);

	interface Row {
		name: string;
		/** A uci section (else a /etc/openvpn/<name>.conf the init script runs on its own). */
		uci: boolean;
	}
	const rows = $derived.by(() => {
		const out: Row[] = loaded
			? uci.sections('openvpn', 'openvpn').map((s) => ({ name: s['.name'], uci: true }))
			: [];
		for (const i of st?.instances ?? [])
			if (!i.uci && !out.some((r) => r.name === i.name))
				out.push({ name: i.name, uci: false });
		return out;
	});
	const infoOf = (name: string): Instance | undefined =>
		st?.instances.find((i) => i.name === name);
	const allClients = $derived(
		(st?.instances ?? []).flatMap((i) => i.clients.map((c) => ({ instance: i.name, ...c }))),
	);
	const anyEnabled = $derived(rows.some((r) => r.uci && isEnabled(r.name)));
	const configFiles = $derived(files.filter((f) => f.kind === 'config').map((f) => f.name));

	async function refresh() {
		try {
			st = await api.status();
		} catch {
			// best effort: the configuration stays usable
		}
	}
	async function loadFiles() {
		try {
			files = (await api.files()).files;
		} catch {
			// best effort
		}
	}

	onMount(() => {
		void host.uci.load('openvpn');
		void loadFiles();
		return poll(refresh, 4000);
	});

	async function run(action: Action, name?: string) {
		busy = true;
		const label = name ? `${action} ${name}` : action;
		try {
			await refresh();
			waitingFor = { started: st?.job.started, label };
			await api.service(action, name);
			toasts.info(t(`openvpn.doing.${action}`, { name: name ?? '' }));
			await refresh();
		} catch (e) {
			waitingFor = null;
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}

	// Report how our job ended.
	$effect(() => {
		const job = st?.job;
		if (!waitingFor || !job || job.running || job.started === waitingFor.started) return;
		const done = waitingFor;
		waitingFor = null;
		if (job.rc === 0) toasts.success(t('openvpn.job_done'));
		else
			toasts.error(
				t('openvpn.job_failed', {
					action: done.label,
					log: (job.log ?? '').trim().slice(-300),
				}),
			);
	});

	// Edit / add / log dialogs
	let editing = $state<string | null>(null);
	let adding = $state(false);
	let newName = $state('');
	let newRole = $state('client');
	let logFor = $state<string | null>(null);
	let logLines = $state<LogLine[]>([]);
	let logLoading = $state(false);

	const nameError = $derived(
		!newName
			? null
			: !NAME_RE.test(newName)
				? 'openvpn.name_invalid'
				: rows.some((r) => r.name === newName) || uci.getSection('openvpn', newName)
					? 'openvpn.name_exists'
					: null,
	);

	function create() {
		const common = {
			enabled: '0',
			dev: 'tun',
			proto: 'udp',
			persist_key: '1',
			persist_tun: '1',
			verb: '3',
		};
		const roleDefaults: Record<string, Record<string, string>> = {
			client: {
				...common,
				client: '1',
				nobind: '1',
				resolv_retry: 'infinite',
				remote_cert_tls: 'server',
				ca: '/etc/openvpn/ca.crt',
				cert: '/etc/openvpn/client.crt',
				key: '/etc/openvpn/client.key',
				user: 'nobody',
			},
			server: {
				...common,
				port: '1194',
				server: '10.8.0.0 255.255.255.0',
				dh: 'none',
				keepalive: '10 120',
				ca: '/etc/openvpn/ca.crt',
				cert: '/etc/openvpn/server.crt',
				key: '/etc/openvpn/server.key',
				user: 'nobody',
			},
			file: {
				enabled: '0',
				config: configFiles[0]
					? `/etc/openvpn/${configFiles[0]}`
					: '/etc/openvpn/client.ovpn',
			},
		};
		uci.add('openvpn', 'openvpn', newName, roleDefaults[newRole] ?? common);
		adding = false;
		editing = newName;
		newName = '';
	}

	function setEnabled(name: string, on: boolean) {
		uci.set('openvpn', name, 'enabled', on ? '1' : '0');
		uci.set('openvpn', name, 'enable', null);
	}

	async function showLog(name: string) {
		logFor = name;
		logLines = [];
		logLoading = true;
		try {
			logLines = (await api.log(name)).lines;
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			logLoading = false;
		}
	}

	const endpoint = (name: string) => {
		const role = roleOf(name);
		if (role === 'file') return String(opt(name, 'config') ?? '').replace(/^.*\//, '');
		if (role === 'server')
			return `${String(opt(name, 'proto') ?? 'udp')}:${String(opt(name, 'port') ?? '1194')}`;
		return listOf(opt(name, 'remote')).join(', ') || '—';
	};
	const stateLabel = (row: Row) => {
		const i = infoOf(row.name);
		if (!i || i.state === 'stopped') return t('openvpn.state.stopped');
		if (i.state === 'up')
			return roleOf(row.name) === 'server'
				? t('openvpn.state.listening')
				: t('openvpn.state.up');
		if (i.state === 'starting') return t('openvpn.state.starting');
		return t('openvpn.state.running');
	};
	const stateClass = (row: Row) => {
		const s = infoOf(row.name)?.state;
		return s === 'up'
			? 'badge-success'
			: s === 'starting' || s === 'running'
				? 'badge-warning'
				: 'badge-ghost';
	};
</script>

<Section title={t('openvpn.service')} description={t('openvpn.help')}>
	{#if st}
		<div class="flex flex-wrap items-center gap-2">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="openvpn-running"
				>{st.running ? t('openvpn.running') : t('openvpn.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="openvpn-boot"
				>{st.enabled ? t('openvpn.boot_on') : t('openvpn.boot_off')}</span
			>
		</div>
		{#if !st.running && anyEnabled}
			<p class="text-sm" data-testid="openvpn-not-started">{t('openvpn.not_started')}</p>
		{/if}
		{#if !st.autostart}
			<p class="text-sm">{t('openvpn.autostart_off')}</p>
		{/if}
		{#if canRun}
			<div class="flex flex-wrap gap-2">
				{#if st.running}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run('stop')}
						data-testid="openvpn-stop"
						><Square size={16} aria-hidden="true" />{t('openvpn.stop')}</button
					>
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run('restart')}
						data-testid="openvpn-restart"
						><RotateCw size={16} aria-hidden="true" />{t('openvpn.restart')}</button
					>
				{:else}
					<button
						type="button"
						class="btn btn-sm btn-primary"
						disabled={working}
						onclick={() => run('start')}
						data-testid="openvpn-start"
						><Play size={16} aria-hidden="true" />{t('openvpn.start')}</button
					>
				{/if}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={() => run(st!.enabled ? 'disable' : 'enable')}
					data-testid="openvpn-boot-toggle"
					>{st.enabled ? t('openvpn.disable') : t('openvpn.enable')}</button
				>
			</div>
		{/if}
	{:else}
		<span class="loading loading-spinner" role="status" aria-label={t('openvpn.loading')}
		></span>
	{/if}
</Section>

<Section
	title={t('openvpn.instances')}
	description={t('openvpn.instances_help')}
	testid="openvpn-instances"
>
	{#if loaded}
		<DataTable
			testid="openvpn-table"
			caption={t('openvpn.instances')}
			{rows}
			rowKey={(r) => r.name}
			empty={t('openvpn.instances_empty')}
			columns={[
				{ key: 'name', label: t('openvpn.name') },
				{ key: 'role', label: t('openvpn.role') },
				{ key: 'enabled', label: t('openvpn.enabled') },
				{ key: 'endpoint', label: t('openvpn.endpoint') },
				{ key: 'state', label: t('openvpn.state') },
				{ key: 'actions', label: t('ui.actions'), align: 'right' },
			]}
		>
			{#snippet cell(r, c)}
				{@const info = infoOf(r.name)}
				{#if c.key === 'name'}
					<span class="font-mono text-xs" data-testid="openvpn-name">{r.name}</span>
				{:else if c.key === 'role'}
					{r.uci ? t(`openvpn.role_${roleOf(r.name)}`) : t('openvpn.role_conf')}
				{:else if c.key === 'enabled'}
					{#if r.uci}
						<input
							type="checkbox"
							class="toggle toggle-sm"
							checked={isEnabled(r.name)}
							disabled={!writable}
							aria-label={t('openvpn.enabled_of', { name: r.name })}
							onchange={(e) => setEnabled(r.name, e.currentTarget.checked)}
							data-testid="openvpn-enabled-{r.name}"
						/>
					{:else}
						<span class="text-sm">{t('openvpn.by_file')}</span>
					{/if}
				{:else if c.key === 'endpoint'}
					<span class="font-mono text-xs"
						>{r.uci ? endpoint(r.name) : `${r.name}.conf`}</span
					>
				{:else if c.key === 'state'}
					<div class="flex flex-col items-start gap-1">
						<span class="badge {stateClass(r)}" data-testid="openvpn-state-{r.name}"
							>{stateLabel(r)}</span
						>
						{#if info?.running && (info.device || info.address)}
							<span class="font-mono text-xs" data-testid="openvpn-tunnel-{r.name}"
								>{[info.device, info.address].filter(Boolean).join(' ')}</span
							>
						{/if}
						{#if info && info.clients.length}
							<span class="text-xs" data-testid="openvpn-clients-{r.name}"
								>{t('openvpn.clients_count', { count: info.clients.length })}</span
							>
						{/if}
						{#if info?.error}
							<span class="text-error text-xs" data-testid="openvpn-error-{r.name}"
								>{info.error}</span
							>
						{/if}
						{#if info?.missing.length && r.uci && isEnabled(r.name)}
							<span
								class="text-warning text-xs"
								data-testid="openvpn-missing-{r.name}"
								>{t('openvpn.missing_files', {
									options: info.missing.join(', '),
								})}</span
							>
						{/if}
					</div>
				{:else}
					<div class="flex justify-end gap-1">
						{#if canRun}
							{#if info?.running}
								<button
									type="button"
									class="btn btn-ghost btn-xs"
									disabled={working}
									aria-label={t('openvpn.stop_of', { name: r.name })}
									onclick={() => run('stop', r.name)}
									data-testid="openvpn-stop-{r.name}"
									><Square size={14} aria-hidden="true" /></button
								>
								<button
									type="button"
									class="btn btn-ghost btn-xs"
									disabled={working}
									aria-label={t('openvpn.restart_of', { name: r.name })}
									onclick={() => run('restart', r.name)}
									data-testid="openvpn-restart-{r.name}"
									><RotateCw size={14} aria-hidden="true" /></button
								>
							{:else}
								<button
									type="button"
									class="btn btn-ghost btn-xs"
									disabled={working}
									aria-label={t('openvpn.start_of', { name: r.name })}
									onclick={() => run('start', r.name)}
									data-testid="openvpn-start-{r.name}"
									><Play size={14} aria-hidden="true" /></button
								>
							{/if}
						{/if}
						<button
							type="button"
							class="btn btn-ghost btn-xs"
							aria-label={t('openvpn.log_of', { name: r.name })}
							onclick={() => showLog(r.name)}
							data-testid="openvpn-log-{r.name}"
							><ScrollText size={14} aria-hidden="true" /></button
						>
						{#if r.uci}
							<button
								type="button"
								class="btn btn-ghost btn-xs"
								aria-label={t(writable ? 'ui.edit_entry' : 'ui.view_entry', {
									name: r.name,
								})}
								onclick={() => (editing = r.name)}
								data-testid="openvpn-edit-{r.name}"
								><Pencil size={14} aria-hidden="true" /></button
							>
							{#if writable}
								<button
									type="button"
									class="btn btn-ghost btn-xs"
									aria-label={t('ui.delete_entry', { name: r.name })}
									onclick={() => uci.remove('openvpn', r.name)}
									data-testid="openvpn-delete-{r.name}"
									><Trash2 size={14} aria-hidden="true" /></button
								>
							{/if}
						{/if}
					</div>
				{/if}
			{/snippet}
		</DataTable>
		{#if writable}
			<div>
				<button
					type="button"
					class="btn btn-sm"
					onclick={() => {
						newName = '';
						newRole = 'client';
						adding = true;
					}}
					data-testid="openvpn-add"
					><Plus size={16} aria-hidden="true" />{t('openvpn.add')}</button
				>
			</div>
		{/if}
	{:else}
		<span class="loading loading-spinner" role="status" aria-label={t('openvpn.loading')}
		></span>
	{/if}
</Section>

{#if allClients.length}
	<Section
		title={t('openvpn.clients')}
		description={t('openvpn.clients_help')}
		testid="openvpn-clients"
	>
		<DataTable
			testid="openvpn-clients-table"
			caption={t('openvpn.clients')}
			rows={allClients}
			rowKey={(c) => `${c.instance}/${c.name}/${c.address}`}
			columns={[
				{ key: 'instance', label: t('openvpn.name') },
				{ key: 'name', label: t('openvpn.client_name') },
				{ key: 'address', label: t('openvpn.client_address') },
				{ key: 'virtual_address', label: t('openvpn.client_virtual') },
				{ key: 'rx', label: t('openvpn.client_rx'), align: 'right' },
				{ key: 'tx', label: t('openvpn.client_tx'), align: 'right' },
				{ key: 'since', label: t('openvpn.client_since') },
			]}
		>
			{#snippet cell(c, col)}
				{#if col.key === 'rx'}{formatBytes(c.rx)}
				{:else if col.key === 'tx'}{formatBytes(c.tx)}
				{:else if col.key === 'virtual_address'}{c.virtual_address ?? '—'}
				{:else}<span class="font-mono text-xs"
						>{c[col.key as 'instance' | 'name' | 'address' | 'since']}</span
					>{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

<Files {host} onchange={() => void Promise.all([loadFiles(), refresh()])} />

<Modal bind:open={adding} title={t('openvpn.add')} testid="openvpn-add-modal">
	<TextField
		label={t('openvpn.name')}
		bind:value={newName}
		validate={() => nameError}
		description={t('openvpn.name_help')}
		testid="openvpn-new-name"
	/>
	<Select
		label={t('openvpn.role')}
		bind:value={newRole}
		options={[
			{ value: 'client', label: t('openvpn.role_client') },
			{ value: 'server', label: t('openvpn.role_server') },
			{ value: 'file', label: t('openvpn.role_file') },
		]}
		description={t('openvpn.role_help')}
		testid="openvpn-new-role"
	/>
	{#snippet actions()}
		<button type="button" class="btn btn-ghost" onclick={() => (adding = false)}
			>{t('ui.cancel')}</button
		>
		<button
			type="button"
			class="btn btn-primary"
			disabled={!newName || !!nameError}
			onclick={create}
			data-testid="openvpn-new-create">{t('openvpn.create')}</button
		>
	{/snippet}
</Modal>

<Modal
	open={editing !== null}
	title={t('openvpn.instance_of', { name: editing ?? '' })}
	onclose={() => (editing = null)}
	testid="openvpn-editor"
>
	{#if editing}
		<InstanceEditor
			name={editing}
			missing={infoOf(editing)?.missing ?? []}
			configs={configFiles}
		/>
	{/if}
	{#snippet actions()}
		<button
			type="button"
			class="btn btn-primary"
			onclick={() => (editing = null)}
			data-testid="openvpn-editor-done">{t('ui.done')}</button
		>
	{/snippet}
</Modal>

<Modal
	open={logFor !== null}
	title={t('openvpn.log_title', { name: logFor ?? '' })}
	onclose={() => (logFor = null)}
	testid="openvpn-log-modal"
>
	{#if logLoading}
		<span class="loading loading-spinner" role="status" aria-label={t('openvpn.loading')}
		></span>
	{:else if logLines.length}
		<!-- Scrollable region: focusable so keyboard users can scroll it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<pre
			class="bg-base-200 max-h-96 overflow-auto rounded p-2 text-xs whitespace-pre-wrap"
			role="region"
			tabindex="0"
			aria-label={t('openvpn.log_title', { name: logFor ?? '' })}
			data-testid="openvpn-log-text">{logLines
				.map((l) => `${l.time}  ${l.text}`)
				.join('\n')}</pre>
	{:else}
		<p class="text-sm">{t('openvpn.log_empty')}</p>
	{/if}
	{#snippet actions()}
		<button
			type="button"
			class="btn btn-ghost"
			onclick={() => logFor && showLog(logFor)}
			disabled={logLoading}>{t('openvpn.refresh')}</button
		>
		<button type="button" class="btn btn-primary" onclick={() => (logFor = null)}
			>{t('ui.close')}</button
		>
	{/snippet}
</Modal>
