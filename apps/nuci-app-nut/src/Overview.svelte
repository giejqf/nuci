<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		formatDuration,
		formatNumber,
		formatPercent,
		Meter,
		Section,
		Stat,
	} from '@nuci/ui';
	import type { Status, UpsTelemetry } from './api';

	let { status }: { status: Status } = $props();

	const FLAGS: Record<string, 'success' | 'warning' | 'error' | 'neutral'> = {
		OL: 'success',
		OB: 'warning',
		LB: 'error',
		HB: 'warning',
		RB: 'error',
		CHRG: 'neutral',
		DISCHRG: 'neutral',
		BYPASS: 'warning',
		CAL: 'neutral',
		OFF: 'error',
		OVER: 'error',
		TRIM: 'neutral',
		BOOST: 'neutral',
		FSD: 'error',
		ALARM: 'error',
	};

	const running = (v: boolean) => t(v ? 'ui.service.running' : 'ui.service.stopped');
	function number(ups: UpsTelemetry, key: string): number | null {
		const v = ups.data[key];
		return v && Number.isFinite(Number(v)) ? Number(v) : null;
	}
	function share(ups: UpsTelemetry, key: string): number | null {
		const v = number(ups, key);
		return v === null ? null : v / 100;
	}
	const volts = (v: number) => `${formatNumber(v, 1)} V`;
	const model = (ups: UpsTelemetry) =>
		[
			ups.data['ups.mfr'] ?? ups.data['device.mfr'],
			ups.data['ups.model'] ?? ups.data['device.model'],
		]
			.filter(Boolean)
			.join(' ');
</script>

<Section title={t('nut.services')} testid="nut-ready">
	<dl class="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
		<Stat label={t('nut.tab_server')} value={running(status.server.running)} />
		<Stat label={t('nut.tab_monitor')} value={running(status.monitor.running)} />
		<Stat label={t('nut.tab_pages')} value={running(status.cgi.published)} />
	</dl>
</Section>

{#each status.ups as ups (ups.name)}
	<Section title={ups.name} description={model(ups)} testid="nut-ups-{ups.name}">
		<div class="flex flex-wrap gap-2">
			{#if ups.online}
				{#each (ups.data['ups.status'] ?? '').split(/\s+/).filter(Boolean) as flag (flag)}
					<Badge kind={FLAGS[flag] ?? 'neutral'}
						>{flag in FLAGS ? t(`nut.flag_${flag}`) : flag}</Badge
					>
				{/each}
			{:else}
				<Badge kind="error">{t('nut.no_contact')}</Badge>
			{/if}
		</div>
		{#if ups.online}
			<dl class="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
				<Meter
					label={t('nut.charge')}
					value={share(ups, 'battery.charge')}
					text={formatPercent(share(ups, 'battery.charge'))}
				/>
				<Meter
					label={t('nut.load')}
					value={share(ups, 'ups.load')}
					text={formatPercent(share(ups, 'ups.load'))}
				/>
				{@render reading('nut.runtime', number(ups, 'battery.runtime'), formatDuration)}
				{@render reading('nut.input', number(ups, 'input.voltage'), volts)}
				{@render reading('nut.output', number(ups, 'output.voltage'), volts)}
			</dl>
		{:else}
			<p>{t('nut.no_contact_help')}</p>
		{/if}
	</Section>
{:else}
	<Alert>{t(status.server.running ? 'nut.no_ups' : 'nut.server_stopped')}</Alert>
{/each}

<!-- Many models report only some of these. -->
{#snippet reading(label: string, value: number | null, format: (v: number) => string)}
	{#if value !== null}<Stat label={t(label)} value={format(value)} />{/if}
{/snippet}
