<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Status → SFP diagnostics: one card per SFP/QSFP module with its identity,
	active alarms and warnings, and its readings (nuci.sfp-info, ethtool -m).
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Alert, Badge, DataTable, Loading, poll, Section, Stat } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { sfpApi, type SfpListResponse, type SfpModule } from './api';
	import {
		flags,
		formatDateCode,
		formatRange,
		formatValue,
		readings,
		type Reading,
	} from './format';

	let { host }: { host: HostContext } = $props();
	const api = $derived(sfpApi(host));

	let data = $state<SfpListResponse | null>(null);
	let error = $state('');

	async function refresh() {
		try {
			data = await api.list();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	// Reading a module's EEPROM is slow: not more often.
	onMount(() => poll(refresh, 10_000));

	const kind = (m: SfpModule) =>
		[
			m.identifier,
			m.connector,
			m.wavelength ? `${m.wavelength} nm` : null,
			...m.transceiver_type,
		]
			.filter(Boolean)
			.join(', ');
	const label = (r: Reading) => {
		const name = t(`app.sfp.reading.${r.quantity}`);
		return r.lane ? t('app.sfp.lane', { name, lane: r.lane }) : name;
	};
</script>

{#if error}<Alert kind="error">{error}</Alert>{/if}

{#if data && !data.installed}
	<Alert kind="warning">{t('app.sfp.not_installed')}</Alert>
{:else if data && !data.modules.length}
	<Section>
		<p data-testid="sfp-empty">
			{t('app.sfp.empty', { count: data.interfaces_scanned.length })}
		</p>
	</Section>
{:else if data}
	{#each data.modules as m (m.iface)}
		{@const active = flags(m)}
		{@const rows = readings(m)}
		<Section title={m.iface} description={kind(m)} testid="sfp-{m.iface}">
			<div class="flex flex-wrap gap-2">
				{#each active as f (f.key)}
					<Badge kind={f.alarm ? 'error' : 'warning'}
						>{t(f.alarm ? 'app.sfp.alarm' : 'app.sfp.warning', {
							text: t(`app.sfp.flag.${f.key}`),
						})}</Badge
					>
				{:else}
					<Badge kind={rows.length ? 'success' : 'neutral'}
						>{t(rows.length ? 'app.sfp.normal' : 'app.sfp.no_monitoring')}</Badge
					>
				{/each}
			</div>
			<dl class="grid gap-x-8 sm:grid-cols-2">
				<Stat label={t('app.sfp.vendor')}>
					{m.vendor_name ?? '—'}
					{#if m.vendor_oui}<span class="font-mono text-xs">({m.vendor_oui})</span>{/if}
				</Stat>
				<Stat label={t('app.sfp.part')}>
					{[m.vendor_pn, m.vendor_rev].filter(Boolean).join(' ') || '—'}
				</Stat>
				<Stat label={t('app.sfp.serial')} value={m.vendor_sn} />
				<Stat label={t('app.sfp.date')} value={formatDateCode(m.date_code, host.locale)} />
			</dl>
			{#if rows.length}
				<DataTable
					testid="sfp-{m.iface}-readings"
					{rows}
					rowKey={(r) => `${r.quantity}-${r.lane}`}
					columns={[
						{ key: 'reading', label: t('app.sfp.reading') },
						{ key: 'value', label: t('app.sfp.value'), align: 'right' },
						{ key: 'limits', label: t('app.sfp.limits'), align: 'right' },
					]}
					{cell}
				/>
			{/if}
		</Section>
	{/each}
{:else if !error}
	<Loading />
{/if}

{#snippet cell(r: Reading, column: { key: string })}
	{#if column.key === 'reading'}
		{label(r)}
	{:else if column.key === 'value'}
		{formatValue(r.value, r.quantity, host.locale)}
	{:else}
		{formatRange(r.low, r.high, r.quantity, host.locale)}
	{/if}
{/snippet}
