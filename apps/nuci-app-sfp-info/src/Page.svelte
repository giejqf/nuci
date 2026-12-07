<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section } from '@nuci/ui';
	import { RefreshCw } from '@lucide/svelte';
	import { onDestroy, onMount } from 'svelte';
	import { sfpApi, type SfpListResponse, type SfpModule } from './api';
	import { activeFlagKeys, formatDateCode, formatMetric, mwToDbm } from './format';

	let { host }: { host: HostContext } = $props();
	const api = $derived(sfpApi(host));

	let data = $state<SfpListResponse | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let timer: ReturnType<typeof setInterval> | null = null;

	function rangeHint(
		lo: number | null | undefined,
		hi: number | null | undefined,
		unit: string,
		dec = 1,
	): string {
		if (lo == null && hi == null) return '';
		const l = lo != null ? lo.toFixed(dec) : '?';
		const h = hi != null ? hi.toFixed(dec) : '?';
		return `${l} – ${h} ${unit}`;
	}

	function flagLabel(key: string): string {
		const k = `app.sfp.flag.${key}`;
		const tr = t(k);
		return tr === k ? key.replace(/_/g, ' ') : tr;
	}

	function moduleTypeText(m: SfpModule): string {
		const parts = [m.identifier];
		if (m.connector) parts.push(m.connector);
		if (m.wavelength) parts.push(`${m.wavelength} nm`);
		if (m.transceiver_type.length > 0) parts.push(m.transceiver_type.join(', '));
		return parts.join(' · ');
	}

	async function refresh(): Promise<void> {
		try {
			data = await api.list();
			error = null;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	onMount(async () => {
		await refresh();
		loading = false;
		timer = setInterval(() => void refresh(), 10000);
	});

	onDestroy(() => {
		if (timer) clearInterval(timer);
	});
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold">{t('app.sfp.title')}</h1>
			<p class="mt-1 text-sm opacity-75">{t('app.sfp.subtitle')}</p>
		</div>
		<div class="flex items-center gap-2">
			{#if data}
				<span class="badge badge-outline font-mono text-xs" data-testid="sfp-scanned">
					{t('app.sfp.scanned')}: {data.interfaces_scanned.length}
				</span>
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost gap-1"
				onclick={() => void refresh()}
				data-testid="sfp-refresh"
			>
				<RefreshCw class="h-4 w-4" />
				{t('app.sfp.refresh')}
			</button>
		</div>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">
			<span>{error}</span>
		</div>
	{/if}

	{#if loading}
		<div class="flex justify-center py-12">
			<span class="loading loading-spinner loading-md"></span>
		</div>
	{:else if data && !data.installed}
		<div class="alert alert-warning text-sm" role="status">
			<span>{t('app.sfp.notInstalled')}</span>
		</div>
	{:else}
		<Section title={t('app.sfp.title')}>
			{#if !data || data.modules.length === 0}
				<p class="text-sm opacity-75" data-testid="sfp-empty">{t('app.sfp.empty')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="sfp-table">
						<thead>
							<tr>
								<th>{t('app.sfp.col.iface')}</th>
								<th>{t('app.sfp.col.vendor')}</th>
								<th>{t('app.sfp.col.type')}</th>
								<th>{t('app.sfp.col.part')}</th>
								<th>{t('app.sfp.col.date')}</th>
								<th>{t('app.sfp.col.temp')}</th>
								<th>{t('app.sfp.col.voltage')}</th>
								<th>{t('app.sfp.col.bias')}</th>
								<th>{t('app.sfp.col.tx')}</th>
								<th>{t('app.sfp.col.rx')}</th>
								<th>{t('app.sfp.col.status')}</th>
							</tr>
						</thead>
						<tbody>
							{#each data.modules as mod (mod.iface)}
								{@const alarms = activeFlagKeys(mod.alarms)}
								{@const warnings = activeFlagKeys(mod.warnings)}
								<tr>
									<td class="font-mono font-semibold">{mod.iface}</td>
									<td>
										<div>{mod.vendor_name ?? '—'}</div>
										{#if mod.vendor_oui}
											<div class="font-mono text-xs opacity-70">
												{mod.vendor_oui}
											</div>
										{/if}
									</td>
									<td class="text-xs">{moduleTypeText(mod)}</td>
									<td>
										<div class="font-mono text-xs">{mod.vendor_pn ?? '—'}</div>
										{#if mod.vendor_sn}
											<div class="font-mono text-xs opacity-70">
												{mod.vendor_sn}
											</div>
										{/if}
									</td>
									<td class="font-mono text-xs"
										>{formatDateCode(mod.date_code)}</td
									>
									<td
										class="font-mono text-xs"
										title={rangeHint(
											mod.thresholds.temp_low_c,
											mod.thresholds.temp_high_c,
											'°C',
										)}
									>
										{formatMetric(mod.diagnostics.temperature_c, '°C', 1)}
									</td>
									<td
										class="font-mono text-xs"
										title={rangeHint(
											mod.thresholds.voltage_low_v,
											mod.thresholds.voltage_high_v,
											'V',
											2,
										)}
									>
										{formatMetric(mod.diagnostics.voltage_v, 'V', 3)}
									</td>
									<td
										class="font-mono text-xs"
										title={rangeHint(
											mod.thresholds.tx_bias_low_ma,
											mod.thresholds.tx_bias_high_ma,
											'mA',
										)}
									>
										{formatMetric(mod.diagnostics.bias_current_ma, 'mA', 1)}
									</td>
									<td
										class="font-mono text-xs"
										title={rangeHint(
											mwToDbm(mod.thresholds.tx_power_low_mw),
											mwToDbm(mod.thresholds.tx_power_high_mw),
											'dBm',
											2,
										)}
									>
										{formatMetric(mod.diagnostics.tx_power_dbm, 'dBm', 2)}
									</td>
									<td
										class="font-mono text-xs"
										title={rangeHint(
											mwToDbm(mod.thresholds.rx_power_low_mw),
											mwToDbm(mod.thresholds.rx_power_high_mw),
											'dBm',
											2,
										)}
									>
										{formatMetric(mod.diagnostics.rx_power_dbm, 'dBm', 2)}
									</td>
									<td>
										{#if alarms.length > 0}
											<div class="flex flex-wrap gap-1">
												{#each alarms as a (a)}
													<span class="badge badge-error badge-xs"
														>{flagLabel(a)}</span
													>
												{/each}
											</div>
										{:else if warnings.length > 0}
											<div class="flex flex-wrap gap-1">
												{#each warnings as w (w)}
													<span class="badge badge-warning badge-xs"
														>{flagLabel(w)}</span
													>
												{/each}
											</div>
										{:else}
											<span class="badge badge-success badge-xs"
												>{t('app.sfp.status.normal')}</span
											>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>
	{/if}
</div>
