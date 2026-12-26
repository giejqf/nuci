<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What the daemon has set up now, from swanmon. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, Badge, DataTable, formatBytes, formatDuration, Section } from '@nuci/ui';
	import type { StrongSwanStatus } from './api';

	let { status }: { status: StrongSwanStatus } = $props();
	const tunnels = $derived(
		status.sas.flatMap((sa) => sa.children.map((child) => ({ ...child, connection: sa.name }))),
	);
	const empty = $derived(
		t(status.running ? 'app.strongswan.no_connections' : 'app.strongswan.not_running'),
	);
</script>

{#each status.swanmon_errors as line (line)}<Alert kind="warning">{line}</Alert>{/each}

<Section
	title={t('app.strongswan.connections')}
	description={t('app.strongswan.connections_help')}
	testid="strongswan-connections"
>
	<DataTable
		rows={status.sas}
		rowKey={(row) => status.sas.indexOf(row)}
		rowTestid={(row) => `strongswan-sa-${row.name}`}
		{empty}
		columns={[
			{ key: 'name', label: t('app.strongswan.remote') },
			{ key: 'state', label: t('app.strongswan.state') },
			{ key: 'host', label: t('app.strongswan.address') },
			{ key: 'version', label: t('app.strongswan.protocol') },
			{ key: 'established', label: t('app.strongswan.duration') },
		]}
	>
		{#snippet cell(row, column)}
			{#if column.key === 'state'}
				<Badge kind={row.state === 'ESTABLISHED' ? 'success' : 'neutral'}
					>{row.state === 'ESTABLISHED'
						? t('app.strongswan.connected')
						: row.state}</Badge
				>
			{:else if column.key === 'host'}
				<span class="flex flex-col">
					<span class="font-mono text-xs wrap-anywhere">{row.remote_host || '—'}</span>
					{#if row.remote_id && row.remote_id !== row.remote_host}
						<span class="text-base-content/70 text-xs wrap-anywhere"
							>{row.remote_id}</span
						>
					{/if}
				</span>
			{:else if column.key === 'version'}
				IKEv{row.version}
			{:else if column.key === 'established'}
				{row.established ? formatDuration(row.established) : '—'}
			{:else}
				{row.name}
			{/if}
		{/snippet}
	</DataTable>
</Section>

<Section title={t('app.strongswan.active_tunnels')} testid="strongswan-children">
	<DataTable
		rows={tunnels}
		rowKey={(row) => tunnels.indexOf(row)}
		{empty}
		columns={[
			{ key: 'name', label: t('app.strongswan.tunnel') },
			{ key: 'networks', label: t('app.strongswan.networks') },
			{ key: 'encr_alg', label: t('app.strongswan.encryption') },
			{ key: 'bytes_in', label: t('app.strongswan.received'), align: 'right' },
			{ key: 'bytes_out', label: t('app.strongswan.sent'), align: 'right' },
		]}
	>
		{#snippet cell(row, column)}
			{#if column.key === 'networks'}
				<span class="flex flex-col font-mono text-xs wrap-anywhere">
					<span>{row.local_ts.join(', ')}</span>
					<span>↔ {row.remote_ts.join(', ')}</span>
				</span>
			{:else if column.key === 'bytes_in' || column.key === 'bytes_out'}
				{formatBytes(row[column.key])}
			{:else if column.key === 'encr_alg'}
				{[row.encr_alg, row.encr_keysize].filter(Boolean).join(' ')}
			{:else}
				<span class="flex flex-col">
					<span class="wrap-anywhere">{row.name}</span>
					{#if row.state !== 'INSTALLED'}
						<span class="text-base-content/70 text-xs">{row.state}</span>
					{/if}
				</span>
			{/if}
		{/snippet}
	</DataTable>
</Section>
