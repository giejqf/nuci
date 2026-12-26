<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		DataTable,
		Fields,
		formatDateTime,
		formatNumber,
		formatPercent,
		getNuciContext,
		LineChart,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Tabs,
		TextField,
		Toggle,
		toasts,
		validators,
		type SelectOption,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { apingerApi, type Action, type History, type Status } from './api';
	import { above, address, unusedAddress, alarmName, sectionName } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(apingerApi(host));
	const canEdit = $derived(host.uci.canWrite('apinger'));
	const canRun = $derived(host.hasAccess('nuci-app-apinger', 'write'));
	const { all, required, integer } = validators;

	let st = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	let tab = $state('targets');
	let chosen = $state('');
	let span = $state('3600');
	let history = $state<History | null>(null);
	let historyError = $state('');

	const get = (id: string, option: string) => String(uci.get('apinger', id, option) ?? '');
	const names = (type: string) => uci.sections('apinger', type).map((s) => s['.name']);
	const options = (values: string[]): SelectOption[] =>
		values.map((value) => ({ value, label: value }));
	const running = $derived(st?.instances.filter((i) => i.running).map((i) => i.name) ?? []);
	const recorded = $derived(
		uci
			.sections('apinger', 'target')
			.filter((s) => s.rrd === '1')
			.map((s) => s['.name']),
	);
	const selected = $derived(recorded.includes(chosen) ? chosen : (recorded[0] ?? ''));
	const number = (v: number | null, unit = '') =>
		v === null
			? '—'
			: unit === '%'
				? formatPercent(v / 100, 1)
				: `${formatNumber(v, 1)} ${unit}`.trimEnd();

	const inUse = (option: string, fallback?: string) => (id: string) =>
		uci.sections('apinger', 'target').some((s) => (s[option] ?? fallback) === id)
			? t('apinger.in_use', { name: id })
			: null;

	async function readHistory() {
		const target = selected;
		const seconds = Number(span);
		if (tab !== 'history' || !target) return;
		try {
			const result = await api.history(target, seconds);
			if (selected !== target || Number(span) !== seconds) return;
			history = result;
			historyError = '';
		} catch (e) {
			if (selected !== target) return;
			history = null;
			// No file yet: apinger creates it with the first samples.
			historyError = (e as { code?: number }).code === 4 ? '' : String(e);
		}
	}

	async function read() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
		await readHistory();
	}

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action as Action);
		} catch (e) {
			toasts.error(String(e));
		}
		await read();
		busy = false;
	}

	$effect(() => {
		if (tab !== 'history' || !selected || !span) return;
		history = null;
		void readHistory();
	});

	onMount(() => {
		void uci.load('apinger').catch((e) => (error = String(e)));
		return poll(read, 3000);
	});
</script>

{#if !canEdit}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if st}
	<Section title={t('ui.service.title')} description={t('apinger.help')}>
		<ServiceControls
			running={running.length > 0}
			enabled={st.enabled}
			canControl={canRun}
			busy={busy || uci.busy || st.job.running}
			blocked={!st.config_valid}
			rc={st.job.rc}
			onaction={run}
			testid="ap"
		/>
		{#if !st.config_valid}<Alert kind="warning">{t('apinger.invalid_config')}</Alert>{/if}
		{#if st.unusable.length}
			<Alert kind="warning" testid="ap-unusable"
				>{t('apinger.unusable', {
					targets: st.unusable
						.map((u) => `${u.target} (${u.interface}, ${u.address})`)
						.join(', '),
				})}</Alert
			>
		{/if}
	</Section>

	<Section title={t('apinger.overview')}>
		<DataTable
			columns={[
				{ key: 'target', label: t('apinger.target'), sortable: true },
				{ key: 'address', label: t('apinger.address'), mono: true },
				{ key: 'latency', label: t('apinger.latency'), sortable: true, align: 'right' },
				{ key: 'loss', label: t('apinger.loss'), sortable: true, align: 'right' },
				{ key: 'alarms', label: t('apinger.alarms') },
				{ key: 'timestamp', label: t('apinger.updated') },
			]}
			rows={st.targets}
			rowKey={(row) => `${row.instance}-${row.target}`}
			rowTestid={() => 'ap-status-row'}
			empty={t('apinger.no_status')}
		>
			{#snippet cell(row, column)}
				{#if column.key === 'address'}
					{row.address}
					{#if !running.includes(row.instance)}<Badge>{t('ui.service.stopped')}</Badge
						>{/if}
				{:else if column.key === 'latency'}
					{number(row.received ? row.latency : null, 'ms')}
				{:else if column.key === 'loss'}
					{number(row.loss, '%')}
				{:else if column.key === 'alarms'}
					{#each row.alarms as alarm (alarm)}<Badge kind="error">{alarm}</Badge>{:else}
						{t('apinger.none')}
					{/each}
				{:else if column.key === 'timestamp'}
					{row.timestamp ? formatDateTime(row.timestamp) : t('apinger.never')}
				{:else}
					{row.target}
				{/if}
			{/snippet}
		</DataTable>
		{#if st.truncated || st.instances.some((i) => i.truncated)}
			<p class="text-base-content/70 text-sm">{t('apinger.truncated')}</p>
		{/if}
	</Section>
{:else if !error}
	<Loading />
{/if}

{#if uci.isLoaded('apinger')}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'targets', label: t('apinger.tab.targets') },
			{ id: 'alarms', label: t('apinger.tab.alarms') },
			{ id: 'history', label: t('apinger.tab.history') },
		]}
	>
		{#snippet children(active)}
			{#if active === 'targets'}
				<Section
					title={t('apinger.interface_title')}
					description={t('apinger.interface_help')}
				>
					<SectionList
						config="apinger"
						type="interface"
						testid="ap-interface"
						named={{
							label: t('apinger.interface'),
							validate: sectionName,
							options: options(st?.interfaces ?? []),
						}}
						canRemove={inUse('interface', 'wan')}
						columns={[
							{ option: '.name', label: t('apinger.interface') },
							{
								option: 'status_interval',
								label: t('apinger.status_interval'),
								format: (v) => String(v ?? 1),
							},
							{
								option: 'enabled',
								label: t('apinger.enabled'),
								format: (v) => t(v === '0' ? 'apinger.no' : 'apinger.yes'),
							},
						]}
						addLabel={t('apinger.add_interface')}
						editTitle={t('apinger.interface')}
						empty={t('apinger.empty')}
						editor={instance}
					/>
				</Section>
				<Section title={t('apinger.target_title')} description={t('apinger.target_help')}>
					<SectionList
						config="apinger"
						type="target"
						testid="ap-target"
						named={{ label: t('apinger.name'), validate: sectionName }}
						defaults={{ interface: names('interface')[0] ?? 'wan' }}
						columns={[
							{ option: '.name', label: t('apinger.name') },
							{ option: 'address', label: t('apinger.address'), mono: true },
							{
								option: 'interface',
								label: t('apinger.interface'),
								format: (v) => String(v ?? 'wan'),
							},
							{
								option: 'alarm_down',
								label: t('apinger.alarms_used'),
								format: (_, id) =>
									['alarm_down', 'alarm_delay', 'alarm_loss']
										.map((kind) => get(id, kind))
										.filter(Boolean)
										.join(', ') || t('apinger.defaults'),
							},
						]}
						addLabel={t('apinger.add_target')}
						editTitle={t('apinger.target')}
						empty={t('apinger.empty')}
						editor={target}
					/>
				</Section>
			{:else if active === 'alarms'}
				<Section
					title={t('apinger.alarm_down_title')}
					description={t('apinger.alarm_down_help')}
				>
					<SectionList
						config="apinger"
						type="alarm_down"
						testid="ap-alarm_down"
						named={{ label: t('apinger.name'), validate: alarmName }}
						canRemove={inUse('alarm_down')}
						defaults={{ time: '5' }}
						columns={[
							{ option: '.name', label: t('apinger.name') },
							{
								option: 'time',
								label: t('apinger.time'),
								format: (v) => String(v ?? 5),
							},
						]}
						addLabel={t('apinger.add_alarm')}
						editTitle={t('apinger.alarm_down')}
						empty={t('apinger.empty')}
						editor={down}
					/>
				</Section>
				{@render thresholds('alarm_delay', 'delay_low', 'delay_high')}
				{@render thresholds('alarm_loss', 'percent_low', 'percent_high')}
			{:else}
				<Section title={t('apinger.history')} description={t('apinger.history_help')}>
					{#if st && !st.rrdtool}
						<Alert kind="warning">{t('apinger.no_rrdtool')}</Alert>
					{/if}
					{#if historyError}<Alert kind="error">{historyError}</Alert>{/if}
					{#if !selected}
						<p class="text-base-content/70 text-sm">{t('apinger.history_none')}</p>
					{:else}
						<div class="flex flex-wrap gap-3">
							<Select
								inline
								label={t('apinger.target')}
								value={selected}
								options={options(recorded)}
								onchange={(v) => (chosen = v)}
								testid="ap-history-target"
							/>
							<Select
								inline
								label={t('apinger.period')}
								bind:value={span}
								options={['300', '3600', '86400', '604800'].map((value) => ({
									value,
									label: t(`apinger.period_${value}`),
								}))}
								testid="ap-history-period"
							/>
						</div>
						{#if !history?.rows.some((r) => r.delay !== null || r.loss !== null)}
							<p class="text-base-content/70 text-sm">{t('apinger.history_empty')}</p>
						{/if}
						{@render chart('delay', 'latency', 'ms', 1)}
						{@render chart('loss', 'loss', '%', 2)}
						{#if history?.truncated}
							<p class="text-base-content/70 text-sm">{t('apinger.truncated')}</p>
						{/if}
					{/if}
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet chart(key: 'delay' | 'loss', name: string, unit: string, slot: 1 | 2)}
	{#if history}
		<LineChart
			title={t(`apinger.${name}`)}
			times={history.rows.map((r) => r.time * 1000)}
			series={[
				{
					id: key,
					label: t(`apinger.${name}`),
					slot,
					values: history.rows.map((r) => r[key]),
				},
			]}
			windowMs={Number(span) * 1000}
			yMaxAtLeast={key === 'loss' ? 100 : 1}
			format={(v) => number(v, unit)}
			testid="ap-{key}-chart"
		/>
	{/if}
{/snippet}

{#snippet instance(id: string)}
	<Fields>
		<Toggle
			label={t('apinger.enabled')}
			uci="apinger.{id}.enabled"
			default={true}
			testid="ap-field-enabled"
		/>
		<Toggle
			label={t('apinger.debug')}
			uci="apinger.{id}.debug"
			description={t('apinger.debug_help')}
			testid="ap-field-debug"
		/>
		{@render count(id, 'status_interval', 3600, '1')}
		{@render count(id, 'rrd_interval', 3600, '30')}
	</Fields>
{/snippet}

{#snippet target(id: string)}
	<TextField
		label={t('apinger.address')}
		uci="apinger.{id}.address"
		validate={all(required, address, unusedAddress(id, uci.sections('apinger', 'target')))}
		placeholder="192.0.2.1"
		testid="ap-field-address"
	/>
	<Fields>
		<Select
			label={t('apinger.interface')}
			uci="apinger.{id}.interface"
			options={options(names('interface'))}
			placeholder="wan"
			validate={(v) =>
				names('interface').includes(v || 'wan') ? null : 'apinger.invalid_interface'}
			testid="ap-field-interface"
		/>
		{@render count(id, 'probe_interval', 86400, '1')}
		{@render count(id, 'avg_delay_samples', 10000, '10')}
		{@render count(id, 'avg_loss_samples', 10000, '50')}
		{@render count(id, 'avg_loss_delay_samples', 10000, '20')}
	</Fields>
	<Fields>
		{#each ['alarm_down', 'alarm_delay', 'alarm_loss'] as kind (kind)}
			{@const known = [kind.replace('alarm_', ''), ...names(kind)]}
			<Select
				label={t(`apinger.${kind}`)}
				uci="apinger.{id}.{kind}"
				options={[
					{ value: '', label: t('apinger.not_chosen') },
					{ value: known[0]!, label: t('apinger.built_in', { name: known[0]! }) },
					...options(known.slice(1)),
				]}
				validate={(v) => (!v || known.includes(v) ? null : 'apinger.invalid_alarm')}
				testid="ap-field-{kind}"
			/>
		{/each}
		<Toggle
			label={t('apinger.rrd')}
			uci="apinger.{id}.rrd"
			description={t('apinger.rrd_help')}
			testid="ap-field-rrd"
		/>
	</Fields>
{/snippet}

{#snippet count(id: string, option: string, max: number, placeholder: string)}
	<TextField
		label={t(`apinger.${option}`)}
		uci="apinger.{id}.{option}"
		validate={integer(1, max)}
		{placeholder}
		testid="ap-field-{option}"
	/>
{/snippet}

{#snippet down(id: string)}
	<Fields>
		{@render count(id, 'time', 86400, '5')}
	</Fields>
{/snippet}

{#snippet thresholds(kind: 'alarm_delay' | 'alarm_loss', low: string, high: string)}
	{@const max = kind === 'alarm_loss' ? 100 : 600000}
	{#snippet editor(id: string)}
		<Fields>
			<TextField
				label={t(`apinger.${high}`)}
				uci="apinger.{id}.{high}"
				validate={all(required, integer(1, max), above(get(id, low)))}
				testid="ap-field-{high}"
			/>
			<TextField
				label={t(`apinger.${low}`)}
				uci="apinger.{id}.{low}"
				validate={all(required, integer(0, max - 1))}
				testid="ap-field-{low}"
			/>
		</Fields>
	{/snippet}
	<Section title={t(`apinger.${kind}_title`)} description={t(`apinger.${kind}_help`)}>
		<SectionList
			config="apinger"
			type={kind}
			testid="ap-{kind}"
			named={{ label: t('apinger.name'), validate: alarmName }}
			canRemove={inUse(kind)}
			columns={[
				{ option: '.name', label: t('apinger.name') },
				{ option: high, label: t(`apinger.${high}`) },
				{ option: low, label: t(`apinger.${low}`) },
			]}
			addLabel={t('apinger.add_alarm')}
			editTitle={t(`apinger.${kind}`)}
			empty={t('apinger.empty')}
			{editor}
		/>
	</Section>
{/snippet}
