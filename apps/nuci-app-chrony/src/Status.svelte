<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What chronyd reports about the clock and its time sources. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		DataTable,
		formatDateTime,
		formatDuration,
		Section,
		Stat,
	} from '@nuci/ui';
	import type { Status } from './api';
	import { interval, number, offset } from './format';

	let { status, locale }: { status: Status; locale: string } = $props();
	const track = $derived(status.tracking);

	const LEAP: Record<string, string> = $derived({
		Normal: t('chrony.leap_normal'),
		'Insert second': t('chrony.leap_insert'),
		'Delete second': t('chrony.leap_delete'),
		'Not synchronised': t('chrony.leap_none'),
	});
	const STATES: Record<
		string,
		{ label: string; kind: 'success' | 'info' | 'warning' | 'neutral' }
	> = $derived({
		'*': { label: t('chrony.state_selected'), kind: 'success' },
		'+': { label: t('chrony.state_combined'), kind: 'info' },
		'-': { label: t('chrony.state_unused'), kind: 'neutral' },
		'?': { label: t('chrony.state_unusable'), kind: 'warning' },
		x: { label: t('chrony.state_wrong'), kind: 'warning' },
		'~': { label: t('chrony.state_variable'), kind: 'warning' },
	});
	/** What chronyc writes for a source that has not answered yet. */
	const NEVER = 2 ** 32 - 1;
	/** Sources by activity; ones in a burst count where they end up. */
	const count = (a: number, b: number) => (status.activity[a] ?? 0) + (status.activity[b] ?? 0);
</script>

<Section title={t('chrony.clock')}>
	{#if track}
		<dl class="grid gap-x-8 md:grid-cols-2" data-testid="ch-tracking">
			<Stat label={t('chrony.leap')} value={LEAP[track.leap] ?? track.leap} />
			<Stat label={t('chrony.reference')} value={track.address || track.reference} />
			<Stat label={t('chrony.system_offset')} value={offset(track.system_offset, locale)} />
			<Stat
				label={t('chrony.stratum')}
				value={number(track.stratum, locale)}
				testid="ch-track-stratum"
			/>
			<Stat label={t('chrony.last_offset')} value={offset(track.last_offset, locale)} />
			<Stat
				label={t('chrony.updated')}
				value={track.reference_time ? formatDateTime(track.reference_time) : '—'}
			/>
			<Stat label={t('chrony.rms_offset')} value={offset(track.rms_offset, locale)} />
			<Stat label={t('chrony.interval')} value={formatDuration(track.interval)} />
			<Stat label={t('chrony.root_delay')} value={offset(track.root_delay, locale)} />
			<Stat label={t('chrony.frequency')} value="{number(track.frequency, locale)} ppm" />
			<Stat
				label={t('chrony.root_dispersion')}
				value={offset(track.root_dispersion, locale)}
			/>
			<Stat label={t('chrony.skew')} value="{number(track.skew, locale)} ppm" />
		</dl>
	{:else}
		<p class="text-base-content/70 text-sm">{t('chrony.no_tracking')}</p>
	{/if}
</Section>

<Section
	title={t('chrony.sources')}
	description={status.activity.length
		? t('chrony.activity', {
				online: count(0, 2),
				offline: count(1, 3),
				unresolved: status.activity[4] ?? 0,
			})
		: undefined}
>
	<DataTable
		rows={status.sources}
		rowKey={(s) => s.address}
		columns={[
			{ key: 'address', label: t('chrony.address') },
			{ key: 'state', label: t('chrony.state'), class: 'whitespace-nowrap' },
			{ key: 'stratum', label: t('chrony.stratum'), align: 'right' },
			{ key: 'poll', label: t('chrony.poll'), align: 'right' },
			{ key: 'reach', label: t('chrony.reach'), align: 'right' },
			{ key: 'last_rx', label: t('chrony.last_rx'), align: 'right' },
			{ key: 'offset', label: t('chrony.offset'), align: 'right' },
		]}
		empty={t('chrony.sources_empty')}
		testid="ch-sources"
	>
		{#snippet cell(s, column)}
			{#if column.key === 'address'}
				<span class="font-mono">{s.address}</span>
			{:else if column.key === 'state'}
				<Badge kind={STATES[s.state]?.kind}>{STATES[s.state]?.label ?? s.state}</Badge>
			{:else if column.key === 'poll'}
				{interval(s.poll, locale)}
			{:else if column.key === 'reach'}
				{s.reach}
			{:else if s.last_rx >= NEVER}
				—
			{:else if column.key === 'last_rx'}
				{formatDuration(s.last_rx)}
			{:else if column.key === 'offset'}
				{offset(s.offset, locale)} ± {offset(s.error, locale)}
			{:else}
				{s.stratum}
			{/if}
		{/snippet}
	</DataTable>
	<p class="text-base-content/70 text-sm">{t('chrony.sources_help')}</p>
</Section>

<Section title={t('chrony.stats')}>
	<DataTable
		rows={status.stats}
		rowKey={(s) => s.address}
		columns={[
			{ key: 'address', label: t('chrony.address') },
			{ key: 'samples', label: t('chrony.samples'), align: 'right' },
			{ key: 'span', label: t('chrony.span'), align: 'right' },
			{ key: 'frequency', label: t('chrony.frequency'), align: 'right' },
			{ key: 'offset', label: t('chrony.offset'), align: 'right' },
			{ key: 'stddev', label: t('chrony.stddev'), align: 'right' },
		]}
		empty={t('chrony.sources_empty')}
		testid="ch-stats"
	>
		{#snippet cell(s, column)}
			{#if column.key === 'address'}
				<span class="font-mono">{s.address}</span>
			{:else if column.key === 'samples'}
				{number(s.samples, locale)}
			{:else if s.samples === 0}
				—
			{:else if column.key === 'span'}
				{formatDuration(s.span)}
			{:else if column.key === 'frequency'}
				{number(s.frequency, locale)} ± {number(s.skew, locale)} ppm
			{:else if column.key === 'offset'}
				{offset(s.offset, locale)}
			{:else}
				{offset(s.stddev, locale)}
			{/if}
		{/snippet}
	</DataTable>
	{#if status.truncated}<Alert>{t('chrony.truncated')}</Alert>{/if}
</Section>
