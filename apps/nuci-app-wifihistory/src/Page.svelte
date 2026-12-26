<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Status → Wi-Fi history: the collector service and the stations it has seen. -->
<script lang="ts">
	import { Radar, Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		formatDateTime,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		Select,
		ServiceControls,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { wifiHistoryApi, type WifiHistoryStatus } from './api';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(wifiHistoryApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-wifihistory', 'write'));

	let status = $state<WifiHistoryStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let show = $state('all');
	let clearing = $state(false);

	const stations = $derived(
		(status?.history ?? []).filter(
			(s) => show === 'all' || s.connected === (show === 'connected'),
		),
	);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => poll(refresh, 3000));

	async function act(call: () => Promise<unknown>) {
		busy = true;
		try {
			await call();
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	async function clear() {
		await act(api.clear);
		clearing = false;
	}
</script>

{#if !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.wifihistory.subtitle')}>
	{#if status}
		<ServiceControls
			testid="wifihistory"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={(action: ServiceAction) => void act(() => api.service(action))}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if status}
	<Section title={t('app.wifihistory.stations')}>
		{#snippet actions()}
			<Select
				inline
				label={t('app.wifihistory.show')}
				bind:value={show}
				options={['all', 'connected', 'offline'].map((value) => ({
					value,
					label: t(`app.wifihistory.${value}`),
				}))}
				testid="wifihistory-show"
			/>
			{#if canControl}
				<Button
					icon={Radar}
					busy={status?.check.running}
					disabled={busy}
					onclick={() => void act(api.poll)}
					testid="wifihistory-poll">{t('app.wifihistory.check')}</Button
				>
				<Button
					kind="ghost-danger"
					icon={Trash2}
					disabled={busy || !status?.history.length}
					onclick={() => (clearing = true)}
					testid="wifihistory-clear">{t('app.wifihistory.clear')}</Button
				>
			{/if}
		{/snippet}
		{#if status.check.rc}
			<Alert kind="error">{t('app.wifihistory.check_failed')}</Alert>
		{/if}
		<DataTable
			testid="wifihistory-table"
			rows={stations}
			rowKey={(s) => s.mac}
			filter={status.history.length > 0}
			empty={t(status.history.length ? 'app.wifihistory.none_shown' : 'app.wifihistory.none')}
			columns={[
				{
					key: 'hostname',
					label: t('app.wifihistory.station'),
					sortable: true,
					value: (s) => `${s.hostname} ${s.mac}`,
				},
				{ key: 'ipv4', label: t('app.wifihistory.address'), mono: true },
				{
					key: 'network',
					label: t('app.wifihistory.network'),
					sortable: true,
					value: (s) => `${s.network} ${s.ifname}`,
				},
				{
					key: 'signal',
					label: t('app.wifihistory.signal'),
					align: 'right',
					sortable: true,
				},
				{
					key: 'first_seen',
					label: t('app.wifihistory.first'),
					sortable: true,
				},
				{
					key: 'last_seen',
					label: t('app.wifihistory.last'),
					sortable: true,
					value: (s) => (s.connected ? Infinity : s.last_seen),
				},
			]}
		>
			{#snippet cell(s, column)}
				{#if column.key === 'hostname'}
					{#if s.hostname}<div>{s.hostname}</div>{/if}
					<div class="font-mono text-xs">{s.mac}</div>
				{:else if column.key === 'network'}
					{#if s.network}<div>{s.network}</div>{/if}
					<div class="font-mono text-xs">{s.ifname || '—'}</div>
				{:else if column.key === 'ipv4'}
					{s.ipv4 || '—'}
				{:else if column.key === 'signal'}
					{s.signal ? t('app.wifihistory.dbm', { value: s.signal }) : '—'}
				{:else if column.key === 'last_seen' && s.connected}
					<Badge kind="success">{t('app.wifihistory.connected')}</Badge>
				{:else}
					{formatDateTime(column.key === 'first_seen' ? s.first_seen : s.last_seen)}
				{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

<Modal bind:open={clearing} title={t('app.wifihistory.clear_title')} testid="wifihistory-confirm">
	{t('app.wifihistory.clear_text')}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (clearing = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" {busy} onclick={() => void clear()} testid="wifihistory-clear-confirm"
			>{t('app.wifihistory.clear')}</Button
		>
	{/snippet}
</Modal>
