<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → OpenVPN: the service, its instances (sections of
	/etc/config/openvpn, staged in the host and applied with rollback), their
	state from procd and the log, and the files in /etc/openvpn. Private keys
	are never shown: options hold paths only.
-->
<script lang="ts">
	import { Play, RotateCw, ScrollText, Square } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		formatBytes,
		formatDateTime,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		ServiceControls,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { openvpnApi, type Action, type Instance, type Status, type VpnFile } from './api';
	import Files from './Files.svelte';
	import { endpoint, isEnabled, newInstance, roleOf } from './instance';
	import InstanceEditor from './InstanceEditor.svelte';
	import { instanceName } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(openvpnApi(host));

	let st = $state<Status | null>(null);
	let files = $state<VpnFile[] | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');
	let logOf = $state<string | null>(null);
	let log = $state<string | null>(null);

	const canRun = $derived(host.hasAccess('nuci-app-openvpn', 'write'));
	const loaded = $derived(uci.isLoaded('openvpn'));
	const working = $derived(busy || uci.busy || !!st?.job.running);

	const getter = (name: string) => (option: string) => uci.get('openvpn', name, option);
	const infoOf = (name: string): Instance | undefined =>
		st?.instances.find((i) => i.name === name);
	/** Files the init script starts on its own. */
	const unlisted = $derived((st?.instances ?? []).filter((i) => !i.uci));
	const clients = $derived(
		(st?.instances ?? []).flatMap((i) => i.clients.map((c) => ({ instance: i.name, ...c }))),
	);
	const waiting = $derived(!!st && !st.running && st.instances.some((i) => i.uci && i.enabled));

	/** The status file has the router's local time as "2026-10-27 00:52:59"; it stays that time. */
	function localTime(text: string): string {
		const ms = Date.parse(text.replace(' ', 'T'));
		return Number.isNaN(ms) ? text : formatDateTime(ms / 1000);
	}
	const message = (e: unknown) => String((e as Error)?.message ?? e);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}
	async function loadFiles() {
		try {
			files = (await api.files()).files;
		} catch (e) {
			files ??= [];
			toasts.error(message(e));
		}
	}

	onMount(() => {
		host.uci.load('openvpn').catch((e) => (loadError = message(e)));
		void loadFiles();
		return poll(refresh, 4000);
	});

	async function run(action: Action, name?: string) {
		busy = true;
		try {
			await api.service(action, name);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	$effect(() => {
		const name = logOf;
		log = null;
		if (!name) return;
		return poll(async () => {
			try {
				const { lines } = await api.log(name);
				if (logOf === name) log = lines.map((l) => `${l.time}  ${l.text}`).join('\n');
			} catch (e) {
				log ??= '';
				toasts.error(message(e));
			}
		}, 4000);
	});
</script>

{#if !host.uci.canWrite('openvpn')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('openvpn.help')}>
	{#if st}
		<ServiceControls
			testid="openvpn"
			running={st.running}
			enabled={st.enabled}
			canControl={canRun}
			busy={working}
			rc={st.job.rc}
			onaction={(action) => run(action as Action)}
		/>
		{#if waiting}<Alert testid="openvpn-not-started">{t('openvpn.not_started')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Section title={t('openvpn.instances')} description={t('openvpn.instances_help')}>
	{#if loaded}
		<SectionList
			config="openvpn"
			type="openvpn"
			testid="openvpn-instances"
			columns={[
				{ option: '.name', label: t('openvpn.name') },
				{ option: 'client', label: t('openvpn.role') },
				{ option: 'remote', label: t('openvpn.endpoint'), mono: true },
				{ option: 'enabled', label: t('openvpn.state') },
			]}
			defaults={newInstance()}
			named={{
				label: t('openvpn.name'),
				description: t('openvpn.name_help'),
				validate: instanceName,
			}}
			addLabel={t('openvpn.add')}
			editTitle={t('openvpn.instance')}
			empty={t('openvpn.instances_empty')}
		>
			{#snippet cell(c, name)}
				{#if c.option === '.name'}{name}
				{:else if c.option === 'client'}{t(`openvpn.role_${roleOf(getter(name))}`)}
				{:else if c.option === 'remote'}{endpoint(getter(name))}
				{:else}{@render state(name, isEnabled(getter(name)))}{/if}
			{/snippet}
			{#snippet rowActions(name)}
				{@render controls(name, !!infoOf(name)?.enabled)}
			{/snippet}
			{#snippet editor(name)}
				<InstanceEditor
					{name}
					missing={infoOf(name)?.missing ?? []}
					configs={(files ?? []).filter((f) => f.kind === 'config').map((f) => f.name)}
				/>
			{/snippet}
		</SectionList>
	{:else if !loadError}
		<Loading />
	{/if}
</Section>

{#if unlisted.length}
	<Section title={t('openvpn.unlisted')} description={t('openvpn.unlisted_help')}>
		{#if st && !st.autostart}<Alert>{t('openvpn.autostart_off')}</Alert>{/if}
		<DataTable
			testid="openvpn-unlisted"
			rows={unlisted}
			rowKey={(i) => i.name}
			columns={[
				{ key: 'name', label: t('openvpn.file_name'), mono: true },
				{ key: 'state', label: t('openvpn.state') },
				{ key: 'actions', label: t('ui.actions'), align: 'right' },
			]}
		>
			{#snippet cell(i, c)}
				{#if c.key === 'name'}{i.name}.conf
				{:else if c.key === 'state'}{@render state(i.name, true)}
				{:else}{@render controls(i.name, true)}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

{#if clients.length}
	<Section title={t('openvpn.clients')} description={t('openvpn.clients_help')}>
		<DataTable
			testid="openvpn-clients-table"
			rows={clients}
			rowKey={(c) => `${c.instance}/${c.name}/${c.address}`}
			filter={clients.length > 10}
			columns={[
				{ key: 'name', label: t('openvpn.client_name'), sortable: true },
				{ key: 'instance', label: t('openvpn.instance'), sortable: true },
				{ key: 'address', label: t('openvpn.client_address'), mono: true },
				{ key: 'virtual_address', label: t('openvpn.client_virtual'), mono: true },
				{ key: 'rx', label: t('openvpn.client_rx'), align: 'right', sortable: true },
				{ key: 'tx', label: t('openvpn.client_tx'), align: 'right', sortable: true },
				{ key: 'since', label: t('openvpn.client_since'), sortable: true },
			]}
		>
			{#snippet cell(c, col)}
				{#if col.key === 'rx'}{formatBytes(c.rx)}
				{:else if col.key === 'tx'}{formatBytes(c.tx)}
				{:else if col.key === 'address'}{c.address}
				{:else if col.key === 'virtual_address'}{c.virtual_address ?? '—'}
				{:else if col.key === 'since'}{localTime(c.since)}
				{:else}{c[col.key as 'instance' | 'name']}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

<Files {host} {files} onchange={() => void Promise.all([loadFiles(), refresh()])} />

<Modal
	open={logOf !== null}
	title={t('openvpn.log_of', { name: logOf ?? '' })}
	onclose={() => (logOf = null)}
	testid="openvpn-log-modal"
>
	{#if logOf === null}<!-- closed -->
	{:else if log === null}
		<Loading />
	{:else}
		<Output
			text={log}
			label={t('openvpn.log_of', { name: logOf ?? '' })}
			empty={t('openvpn.log_empty')}
			testid="openvpn-log-text"
		/>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (logOf = null)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>

{#snippet state(name: string, enabled: boolean)}
	{@const i = infoOf(name)}
	{@const s = i?.state ?? 'stopped'}
	<div class="flex flex-col items-start gap-1 max-md:items-end">
		<Badge
			kind={s === 'up' ? 'success' : s === 'stopped' ? 'neutral' : 'warning'}
			testid="openvpn-state-{name}"
			>{t(
				s === 'stopped' && !enabled
					? 'openvpn.state.disabled'
					: s === 'up' && roleOf(getter(name)) === 'server'
						? 'openvpn.state.listening'
						: `openvpn.state.${s}`,
			)}</Badge
		>
		{#if i?.running && (i.device || i.address)}
			<span class="font-mono text-xs" data-testid="openvpn-tunnel-{name}"
				>{[i.device, i.address].filter(Boolean).join(' ')}</span
			>
		{/if}
		{#if i?.error}
			<span class="text-error text-xs" data-testid="openvpn-error-{name}">{i.error}</span>
		{/if}
		{#if i?.uci && enabled && i.missing.length}
			<span class="text-error text-xs" data-testid="openvpn-missing-{name}"
				>{t('openvpn.missing_files', {
					options: i.missing.map((o) => t(`openvpn.${o}`)).join(', '),
				})}</span
			>
		{/if}
	</div>
{/snippet}

{#snippet controls(name: string, enabled: boolean)}
	{@const running = !!infoOf(name)?.running}
	{#if canRun}
		<Button
			kind="ghost"
			size="xs"
			icon={running ? Square : Play}
			label={t(running ? 'openvpn.stop_of' : 'openvpn.start_of', { name })}
			disabled={working || (!running && !enabled)}
			onclick={() => run(running ? 'stop' : 'start', name)}
			testid="openvpn-{running ? 'stop' : 'start'}-{name}"
		/>
		<Button
			kind="ghost"
			size="xs"
			icon={RotateCw}
			label={t('openvpn.restart_of', { name })}
			disabled={working || !running}
			onclick={() => run('restart', name)}
			testid="openvpn-restart-{name}"
		/>
	{/if}
	<Button
		kind="ghost"
		size="xs"
		icon={ScrollText}
		label={t('openvpn.log_of', { name })}
		onclick={() => (logOf = name)}
		testid="openvpn-log-{name}"
	/>
{/snippet}
