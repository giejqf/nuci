<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Keepalived: VRRP failover and load balancing (uci keepalived). -->
<script lang="ts">
	import { RefreshCw } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Fields,
		formatDateTime,
		formatNumber,
		getNuciContext,
		Loading,
		poll,
		Section,
		ServiceControls,
		Tabs,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { keepalivedApi, type Status } from './api';
	import Entries from './Entries.svelte';
	import Files from './Files.svelte';
	import { groups, tabs } from './layout';
	import SchemaField from './SchemaField.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(keepalivedApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-keepalived', 'write'));

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);

	const globals = $derived(uci.getSection('keepalived', 'globals'));
	const missingSync = $derived(
		status?.sync_available === false &&
			uci.sections('keepalived', 'peer').some((s) => s.sync === '1'),
	);
	const message = (e: unknown) => String((e as Error).message ?? e);
	const count = (n: number | null) => (n === null ? '—' : formatNumber(n));
	const KINDS = { MASTER: 'success', FAULT: 'error' } as const;

	/** The plugin names the uci section; people know the entry by its name. */
	const entry = (section: string) => {
		const s = uci.getSection('keepalived', section);
		return s
			? `${t(`keepalived.kind_${s['.type']}`)}: ${String(s.name ?? section)}`
			: section || t('keepalived.nav');
	};

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('keepalived').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function act(what: () => Promise<unknown>) {
		busy = true;
		try {
			await what();
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction) => act(() => api.service(action));
</script>

{#if !host.uci.canWrite('keepalived')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section
	title={t('ui.service.title')}
	description={t('keepalived.help')}
	testid={status ? 'keepalived-ready' : undefined}
>
	{#if status}
		<ServiceControls
			testid="keepalived"
			running={status.running}
			enabled={status.boot}
			canControl={canRun}
			busy={busy || uci.busy || status.job.running}
			reload
			blocked={!status.enabled || status.issues.length > 0}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if !status.enabled}<Alert>{t('keepalived.switched_off')}</Alert>{/if}
		{#if status.alternative}
			<Alert kind="warning">{t('keepalived.alternative_active')}</Alert>
		{/if}
		{#if missingSync}<Alert kind="warning">{t('keepalived.sync_missing')}</Alert>{/if}
		{#if status.issues.length}
			<Alert kind="error" testid="keepalived-issues">
				<p>{t('keepalived.issues')}</p>
				<ul class="list-disc pl-5">
					{#each status.issues as issue, i (i)}
						<li>{entry(issue.section)} – {t(`keepalived.field_${issue.field}`)}</li>
					{/each}
				</ul>
			</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if status && uci.isLoaded('keepalived')}
	{@const st = status}
	<Tabs
		tabs={['status', ...Object.keys(tabs), 'files'].map((id) => ({
			id,
			label: t(`keepalived.tab_${id}`),
		}))}
	>
		{#snippet children(tab)}
			{#if tab === 'status'}
				{@render runtime(st)}
			{:else if tab === 'files'}
				<Files {host} />
			{:else if tab !== 'general'}
				{#each tabs[tab]! as kind (kind)}<Entries {kind} />{/each}
			{:else if globals}
				<Section
					title={t('keepalived.kind_globals')}
					description={t('keepalived.help_globals')}
				>
					{#each groups.globals!.filter((g) => !g.id) as group (group.fields[0])}
						{@render globalFields(group.fields)}
					{/each}
				</Section>
				{#each groups.globals!.filter((g) => g.id) as group (group.id)}
					<Section
						title={t(`keepalived.group_${group.id}`)}
						description={t(`keepalived.help_${group.id}`)}
					>
						{@render globalFields(group.fields)}
					</Section>
				{/each}
			{:else}
				<Section
					title={t('keepalived.kind_globals')}
					description={t('keepalived.no_globals')}
				>
					<div>
						<Button
							disabled={!host.uci.canWrite('keepalived')}
							onclick={() =>
								uci.add('keepalived', 'globals', 'globals', { enabled: '0' })}
							testid="keepalived-globals-add">{t('keepalived.add_globals')}</Button
						>
					</div>
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet runtime(status: Status)}
	<Section title={t('keepalived.runtime')} description={t('keepalived.runtime_help')}>
		{#snippet actions()}
			<Button
				icon={RefreshCw}
				disabled={!status.running}
				busy={status.snapshot_job.running}
				onclick={() => act(() => api.snapshot())}
				testid="keepalived-snapshot">{t('keepalived.snapshot')}</Button
			>
		{/snippet}
		<DataTable
			rows={status.instances}
			rowKey={(row) => row.name}
			rowTestid={(row) => `keepalived-instance-${row.name}`}
			empty={t('keepalived.no_instances')}
			columns={[
				{ key: 'name', label: t('keepalived.field_name') },
				{ key: 'state', label: t('keepalived.column_state') },
				{ key: 'transition', label: t('keepalived.column_transition') },
				{ key: 'sent', label: t('keepalived.column_sent'), align: 'right' },
				{ key: 'received', label: t('keepalived.column_received'), align: 'right' },
			]}
		>
			{#snippet cell(row, column)}
				{#if column.key === 'state'}
					<Badge kind={KINDS[row.state as keyof typeof KINDS] ?? 'neutral'}
						>{t(`keepalived.state_${row.state}`)}</Badge
					>
				{:else if column.key === 'transition'}
					{formatDateTime(row.transition ?? row.event)}
				{:else if column.key === 'sent' || column.key === 'received'}
					{count(row[column.key])}
				{:else}
					<span class="flex flex-col">
						<span class="wrap-anywhere">{row.name}</span>
						<span class="text-base-content/70 font-mono text-xs">{row.device}</span>
					</span>
				{/if}
			{/snippet}
		</DataTable>
		{#if status.groups.length}
			<DataTable
				rows={status.groups}
				rowKey={(row) => row.name}
				columns={[
					{ key: 'name', label: t('keepalived.kind_vrrp_sync_group') },
					{ key: 'state', label: t('keepalived.column_state') },
					{ key: 'event', label: t('keepalived.column_transition') },
				]}
			>
				{#snippet cell(row, column)}
					{#if column.key === 'state'}
						<Badge kind={KINDS[row.state as keyof typeof KINDS] ?? 'neutral'}
							>{t(`keepalived.state_${row.state}`)}</Badge
						>
					{:else if column.key === 'event'}
						{formatDateTime(row.event)}
					{:else}
						{row.name}
					{/if}
				{/snippet}
			</DataTable>
		{/if}
		{#if status.snapshot_time}
			<p class="text-base-content/70 text-sm">
				{t('keepalived.snapshot_time', { time: formatDateTime(status.snapshot_time) })}
			</p>
		{/if}
		{#if status.truncated}<Alert kind="warning">{t('keepalived.truncated')}</Alert>{/if}
	</Section>
{/snippet}

{#snippet globalFields(names: string[])}
	<Fields>
		{#each names as name (name)}<SchemaField kind="globals" id="globals" {name} />{/each}
	</Fields>
{/snippet}
