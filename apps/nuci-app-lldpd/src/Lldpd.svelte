<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → LLDP discovery: neighbours, the local chassis and counters of
	lldpd, its settings (uci lldpd) and custom TLVs. Changes are staged in the host.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext, UciValue } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatDuration,
		getNuciContext,
		ListField,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Stat,
		Tabs,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import {
		ageSeconds,
		capabilities,
		chassis,
		detailRows,
		first,
		lldpdApi,
		managementAddresses,
		value,
		type Action,
		type Native,
		type Status,
	} from './api';
	import { fields, flag, groups, helped, pattern, rule, tlvRule, type Field } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(lldpdApi(host));
	const writable = $derived(host.uci.canWrite('lldpd'));

	let status = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let details = $state<Native | null>(null);

	const neighbors = $derived(
		(status?.neighbors ?? []).map((row, id) => ({
			id,
			row,
			name: String(row.name ?? ''),
			via: String(row.via ?? ''),
			chassis: value(chassis(row), 'name') || value(chassis(row), 'id'),
			management: managementAddresses(chassis(row)).join(', '),
			port: value(first(row, 'port'), 'descr') || value(first(row, 'port'), 'id'),
			age: String(row.age ?? ''),
		})),
	);
	const COUNTERS = {
		tx: 'tx',
		rx: 'rx',
		discarded: 'rx_discarded_cnt',
		unrecognized: 'rx_unrecognized_cnt',
		ageout: 'ageout_cnt',
		insert: 'insert_cnt',
		delete: 'delete_cnt',
	};
	const statistics = $derived(
		(status?.statistics ?? []).map((row) => ({
			name: String(row.name ?? ''),
			admin: value(
				(status?.interfaces ?? []).find((v) => v.name === row.name) ?? {},
				'status',
			),
			...Object.fromEntries(
				Object.entries(COUNTERS).map(([key, native]) => [key, Number(value(row, native))]),
			),
		})),
	);

	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const raw = (key: string) => uci.get('lldpd', 'config', key);
	const text = (key: string) => String(raw(key) ?? '');

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('lldpd').catch((e) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action as Action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	const age = (native: string) => {
		const seconds = ageSeconds(native);
		return seconds === null ? native : formatDuration(seconds);
	};
	const issueField = (field: string) =>
		t(field === 'tlv' ? 'lldp.tlv' : field ? `lldp.field_${field}` : 'lldp.settings');
	/** lldpd reads yes/on/enabled as well as 1: keep the stored word. */
	const onWord = (key: string) => (flag(text(key)) === '1' ? text(key) : '1');
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('lldp.help')}>
	{#if status}
		<ServiceControls
			testid="lldp"
			running={status.running}
			enabled={status.boot}
			canControl={host.hasAccess('nuci-app-lldpd', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={status.issues.length > 0}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if status.issues.length}
			<Alert kind="warning" testid="lldp-issues">
				{t('lldp.invalid', {
					fields: [...new Set(status.issues.map((i) => issueField(i.field)))].join(', '),
				})}
			</Alert>
		{/if}
		{#if status.truncated}<Alert kind="warning">{t('lldp.truncated')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	tabs={['neighbors', 'local', 'statistics', 'settings', 'tlvs'].map((id) => ({
		id,
		label: t(`lldp.${id}`),
	}))}
>
	{#snippet children(tab)}
		{#if tab === 'neighbors'}
			<Section title={t('lldp.neighbors')} description={t('lldp.neighbors_help')}>
				<DataTable
					testid="lldp-neighbors"
					filter
					rows={neighbors}
					rowKey={(r) => r.id}
					empty={t(status?.running ? 'lldp.no_neighbors' : 'lldp.not_running')}
					columns={[
						{ key: 'name', label: t('lldp.interfaces'), sortable: true },
						{ key: 'chassis', label: t('lldp.chassis'), sortable: true },
						{ key: 'management', label: t('lldp.management') },
						{ key: 'port', label: t('lldp.port') },
						{ key: 'via', label: t('lldp.protocol') },
						{ key: 'age', label: t('lldp.age') },
						{ key: 'details', label: '', align: 'right' },
					]}
				>
					{#snippet cell(r, column)}
						{#if column.key === 'details'}
							<Button
								size="xs"
								kind="ghost"
								onclick={() => (details = r.row)}
								testid="lldp-neighbor-{r.id}">{t('lldp.details')}</Button
							>
						{:else if column.key === 'age'}{age(r.age) || '—'}
						{:else}{r[
								column.key as 'name' | 'chassis' | 'management' | 'port' | 'via'
							] || '—'}{/if}
					{/snippet}
				</DataTable>
			</Section>
		{:else if tab === 'local'}
			<Section title={t('lldp.local')} description={t('lldp.local_help')}>
				{#snippet actions()}
					<Button
						disabled={!Object.keys(status?.chassis ?? {}).length}
						onclick={() => (details = status?.chassis ?? {})}
						>{t('lldp.details')}</Button
					>
				{/snippet}
				<dl class="max-w-2xl" data-testid="lldp-local">
					<Stat label={t('lldp.name')} value={value(status?.chassis ?? {}, 'name')} />
					<Stat
						label={t('lldp.description')}
						value={value(status?.chassis ?? {}, 'descr')}
					/>
					<Stat label={t('lldp.id')} value={value(status?.chassis ?? {}, 'id')} />
					<Stat
						label={t('lldp.management')}
						value={managementAddresses(status?.chassis ?? {}).join(', ')}
					/>
					<Stat
						label={t('lldp.capabilities')}
						value={capabilities(status?.chassis ?? {}).join(', ')}
					/>
				</dl>
			</Section>
			<Section title={t('lldp.daemon_details')}>
				<Output text={status?.features ?? ''} label={t('lldp.daemon_details')} />
			</Section>
		{:else if tab === 'statistics'}
			<Section title={t('lldp.statistics')} description={t('lldp.statistics_help')}>
				<DataTable
					testid="lldp-statistics"
					rows={statistics}
					rowKey={(r) => r.name}
					columns={[
						{ key: 'name', label: t('lldp.interface'), sortable: true },
						{ key: 'admin', label: t('lldp.admin') },
						...Object.keys(COUNTERS).map((key) => ({
							key,
							label: t(`lldp.${key}`),
							align: 'right' as const,
						})),
					]}
				>
					{#snippet cell(r, column)}
						{@const v = (r as Record<string, string | number>)[column.key]}
						{typeof v === 'number' ? v.toLocaleString(host.locale) : v || '—'}
					{/snippet}
				</DataTable>
			</Section>
		{:else if tab === 'settings' && uci.isLoaded('lldpd')}
			{#each groups as group (group)}
				<Section title={t(`lldp.${group}`)} description={t(`lldp.${group}_help`)}>
					<Fields>
						{#each fields.filter((f) => f.group === group) as f (f.key)}{@render field(
								f,
							)}{/each}
					</Fields>
				</Section>
			{/each}
		{:else if tab === 'tlvs' && uci.isLoaded('lldpd')}
			<Section title={t('lldp.tlvs')} description={t('lldp.tlvs_help')}>
				<SectionList
					config="lldpd"
					type="custom-tlv"
					testid="lldp-tlvs"
					addLabel={t('lldp.add_tlv')}
					editTitle={t('lldp.custom_tlv')}
					empty={t('lldp.no_tlvs')}
					columns={[
						{ option: 'tlv', label: t('lldp.tlv'), mono: true },
						{
							option: 'ports',
							label: t('lldp.ports'),
							mono: true,
							format: (v) => asList(v).join(', ') || t('lldp.all_ports'),
						},
					]}
				>
					{#snippet editor(id)}
						<TextField
							label={t('lldp.tlv')}
							uci="lldpd.{id}.tlv"
							validate={tlvRule}
							placeholder="oui 00,11,22 subtype 1 oui-info aa,bb"
							description={t('lldp.tlv_help')}
							testid="lldp-tlv-value"
						/>
						<DynamicList
							label={t('lldp.ports')}
							uci="lldpd.{id}.ports"
							validate={(v) => (pattern(v) ? null : 'lldp.invalid_pattern')}
							placeholder="eth*"
							description={t('lldp.ports_help')}
							testid="lldp-tlv-ports"
						/>
					{/snippet}
				</SectionList>
			</Section>
		{:else if !loadError}
			<Loading />
		{/if}
	{/snippet}
</Tabs>

{#snippet field(f: Field)}
	{@const label = t(`lldp.field_${f.key}`)}
	{@const description = helped.includes(f.key) ? t(`lldp.help_${f.key}`) : undefined}
	{@const at = `lldpd.config.${f.key}`}
	{@const testid = `lldp-field-${f.key}`}
	{#if f.kind === 'flag'}
		<Toggle
			{label}
			{description}
			uci={at}
			on={onWord(f.key)}
			default={f.default === '1'}
			{testid}
		/>
	{:else if f.kind === 'enum'}
		<Select
			{label}
			{description}
			uci={at}
			options={(f.options ?? []).map((v) => ({
				value: v,
				label:
					f.key === 'lldp_class'
						? t(`lldp.class_${v}`)
						: v === 'cdpv1v2'
							? 'CDPv1, CDPv2'
							: v === 'cdpv2'
								? 'CDPv2'
								: t(`lldp.${v}`),
			}))}
			placeholder={t('lldp.default')}
			{testid}
		/>
	{:else if f.kind === 'patterns'}
		<DynamicList
			{label}
			{description}
			uci={at}
			validate={(v) => (pattern(v) ? null : 'lldp.invalid_pattern')}
			placeholder="eth*"
			{testid}
		/>
	{:else if f.kind === 'capabilities'}
		<ListField
			{label}
			{description}
			options={(f.options ?? []).map((v) => ({ value: v, label: v }))}
			values={text(f.key).split(',').filter(Boolean)}
			readonly={!writable || uci.busy}
			onchange={(v) => uci.set('lldpd', 'config', f.key, (v.join(',') || null) as UciValue)}
			{testid}
		/>
	{:else}
		<TextField
			{label}
			{description}
			uci={at}
			placeholder={f.default || undefined}
			readonly={f.key === 'agentxsocket' && !status?.snmp}
			validate={rule(f, () => text('lldp_class'))}
			{testid}
		/>
	{/if}
{/snippet}

<Modal
	open={details !== null}
	onclose={() => (details = null)}
	title={t('lldp.details')}
	testid="lldp-details"
>
	{#if details}
		<dl>
			{#each detailRows(details) as [key, v], i (i)}<Stat label={key} value={v} />{/each}
		</dl>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (details = null)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
