<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → ADS-B receiver: aircraft decoded by dump1090 and its receivers (uci dump1090). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Fields,
		formatNumber,
		getNuciContext,
		Loading,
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
	import { onMount } from 'svelte';
	import { dump1090Api, type Action, type Aircraft, type Instance, type Status } from './api';
	import {
		fields,
		groups,
		leftovers,
		overlaps,
		validate,
		type FieldDef,
		type Group,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(dump1090Api(host));

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	let log = $state<{ text: string; truncated: boolean } | null>(null);
	let tab = $state('aircraft');

	const writable = $derived(host.uci.canWrite('dump1090'));
	const canControl = $derived(host.hasAccess('nuci-app-dump1090', 'write'));
	const sections = $derived(uci.sections('dump1090', 'dump1090'));
	const outdated = $derived(
		sections
			.map((s) => ({ name: s['.name'], keys: leftovers(s) }))
			.filter((s) => s.keys.length),
	);
	const get = (id: string, key: string) => String(uci.get('dump1090', id, key) ?? '');
	const free = (taken: (n: number) => boolean) => {
		let n = 1;
		while (taken(n)) n++;
		return n;
	};
	const freeDir = $derived(
		`/var/run/dump1090-${free((n) => sections.some((s) => s.write_json === `/var/run/dump1090-${n}`))}`,
	);

	const COLUMNS = [
		'hex',
		'flight',
		'squawk',
		'position',
		'altitude',
		'speed',
		'track',
		'messages',
		'seen',
		'rssi',
	] as const;
	const NUMERIC = ['altitude', 'speed', 'track', 'messages', 'seen', 'rssi'];
	const STATS = [
		'messages',
		'tracks_all',
		'tracks_single',
		'remote_bad',
		'cpr_global_ok',
		'cpr_local_ok',
	] as const;

	const position = (a: { lat: number | null; lon: number | null }) =>
		a.lat === null || a.lon === null
			? '—'
			: `${formatNumber(a.lat, 4)}, ${formatNumber(a.lon, 4)}`;
	const unit = (a: Aircraft, key: 'altitude' | 'speed' | 'track' | 'seen' | 'rssi') =>
		a[key] == null
			? '—'
			: t(`dump1090.unit.${key}`, {
					value: formatNumber(a[key], key === 'seen' || key === 'rssi' ? 1 : 0),
				});
	function text(a: Aircraft, key: string): string {
		switch (key) {
			case 'altitude':
				return a.ground ? t('dump1090.ground') : unit(a, key);
			case 'speed':
			case 'track':
			case 'seen':
			case 'rssi':
				return unit(a, key);
			case 'messages':
				return formatNumber(a.messages);
			case 'position':
				return position(a);
			default:
				return String(a[key as 'hex'] || '—');
		}
	}

	const definition = (key: string) => fields.find((f) => f.key === key)!;
	/** Radio settings do nothing without a radio. */
	const shown = (group: Group, id: string) => group !== 'radio' || get(id, 'net_only') !== '1';
	const correction = (id: string) =>
		get(id, 'no_fix') === '1' ? 'no_fix' : get(id, 'fix') === '1' ? 'fix' : '';
	const rule = (field: FieldDef, id: string) => (value: string) =>
		validate(field, value) ??
		(field.key === 'write_json' &&
		overlaps(
			value,
			sections.filter((s) => s['.name'] !== id).map((s) => String(s.write_json ?? '')),
		)
			? 'dump1090.dir_taken'
			: null);
	const hint = (key: string) => {
		const text = t(`dump1090.hint.${key}`);
		return text === `dump1090.hint.${key}` ? undefined : text;
	};

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('dump1090').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 2000);
	});

	$effect(() => {
		if (tab !== 'log') return;
		return poll(async () => {
			try {
				log = await api.report();
			} catch (e) {
				error = String((e as Error).message ?? e);
			}
		}, 5000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action as Action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	function dropLeftovers() {
		for (const s of outdated) for (const key of s.keys) uci.set('dump1090', s.name, key, null);
	}
</script>

{#snippet aircraft(instance: Instance)}
	<Section title={t('dump1090.aircraft_of', { name: instance.name })}>
		{#if instance.disabled}
			<Alert>{t('dump1090.instance_off')}</Alert>
		{:else if !instance.available}
			<Alert kind={status?.running ? 'warning' : 'info'}
				>{t(status?.running ? 'dump1090.unavailable' : 'dump1090.not_running')}</Alert
			>
		{:else}
			{#if instance.stale}
				<Alert kind="warning">{t('dump1090.stale')}</Alert>
			{/if}
			<DataTable
				columns={COLUMNS.map((key) => ({
					key,
					label: t(`dump1090.column.${key}`),
					sortable: key !== 'position',
					align: NUMERIC.includes(key) ? ('right' as const) : undefined,
					value: (a: Aircraft) =>
						NUMERIC.includes(key)
							? ((a[key as 'speed'] as number | null) ?? -Infinity)
							: text(a, key),
				}))}
				rows={instance.aircraft}
				rowKey={(a) => a.hex}
				filter
				sortKey="hex"
				empty={t('dump1090.no_aircraft')}
				testid="d1090-{instance.name}-aircraft"
			>
				{#snippet cell(a, column)}
					{#if a[column.key as 'hex'] && ['hex', 'squawk'].includes(column.key)}
						<span class="font-mono">{text(a, column.key)}</span>
					{:else}{text(a, column.key)}{/if}
				{/snippet}
			</DataTable>
			{#if instance.truncated}
				<Alert>{t('dump1090.truncated')}</Alert>
			{/if}
			<dl class="grid gap-x-8 sm:grid-cols-2">
				<Stat
					label={t('dump1090.messages')}
					value={formatNumber(instance.messages)}
					testid="d1090-{instance.name}-messages"
				/>
				{#if instance.receiver}
					<Stat label={t('dump1090.version')} value={instance.receiver.version || '—'} />
					<Stat label={t('dump1090.station')} value={position(instance.receiver)} />
				{/if}
				{#if instance.stats}
					{#each STATS.slice(1) as key (key)}
						<Stat
							label={t(`dump1090.stat.${key}`)}
							value={formatNumber(instance.stats[key] as number)}
						/>
					{/each}
				{/if}
			</dl>
		{/if}
	</Section>
{/snippet}

{#snippet setting(field: FieldDef, id: string)}
	{@const label = t(`dump1090.field.${field.key}`)}
	{@const ref = `dump1090.${id}.${field.key}`}
	{@const testid = `d1090-field-${field.key}`}
	{#if field.key === 'disabled'}
		<Toggle {label} uci={ref} on="0" off="1" default {testid} />
	{:else if field.key === 'fix'}
		<Select
			label={t('dump1090.correction')}
			options={['', 'fix', 'no_fix'].map((value) => ({
				value,
				label: t(`dump1090.correction_${value || 'default'}`),
			}))}
			value={correction(id)}
			readonly={!writable}
			onchange={(v) => {
				uci.set('dump1090', id, 'fix', v === 'fix' ? '1' : '0');
				uci.set('dump1090', id, 'no_fix', v === 'no_fix' ? '1' : '0');
			}}
			testid="d1090-field-correction"
		/>
	{:else if field.key === 'no_fix'}
		<!-- Part of the choice above. -->
	{:else if field.kind === 'bool'}
		<Toggle {label} description={hint(field.key)} uci={ref} {testid} />
	{:else if field.kind === 'enum'}
		<Select
			{label}
			description={hint(field.key)}
			uci={ref}
			options={['', ...(field.choices ?? [])].map((value) => ({
				value,
				label:
					field.key === 'json_location_accuracy'
						? t(`dump1090.accuracy_${value || 'default'}`)
						: value || t('dump1090.default'),
			}))}
			{testid}
		/>
	{:else}
		<TextField
			{label}
			description={hint(field.key)}
			uci={ref}
			validate={rule(field, id)}
			{testid}
		/>
	{/if}
{/snippet}

{#if !writable && !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('dump1090.help')}>
	{#if status}
		{#if !status.config_valid}
			<Alert kind="error" testid="d1090-invalid">{t('dump1090.invalid_config')}</Alert>
		{:else if !status.running && !status.instances.some((i) => !i.disabled)}
			<Alert testid="d1090-none">{t('dump1090.none_enabled')}</Alert>
		{/if}
		<ServiceControls
			testid="d1090"
			running={status.running}
			enabled={status.boot}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.config_valid || !status.instances.some((i) => !i.disabled)}
			rc={status.job.rc}
			onaction={run}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	tabs={[
		{ id: 'aircraft', label: t('dump1090.aircraft') },
		{ id: 'receivers', label: t('dump1090.receivers') },
		{ id: 'log', label: t('dump1090.log') },
	]}
	bind:active={tab}
>
	{#snippet children(active)}
		{#if active === 'aircraft'}
			{#each status?.instances ?? [] as instance (instance.name)}
				{@render aircraft(instance)}
			{:else}
				{#if status}<Alert>{t('dump1090.no_receivers')}</Alert>{/if}
			{/each}
		{:else if active === 'receivers'}
			{#if outdated.length}
				<Alert kind="warning" testid="d1090-legacy">
					{t('dump1090.legacy')}
					{#each outdated as s (s.name)}
						<div>{s.name}: <span class="font-mono">{s.keys.join(', ')}</span></div>
					{/each}
					{#snippet actions()}
						{#if writable}
							<Button onclick={dropLeftovers} testid="d1090-legacy-drop"
								>{t('dump1090.drop_legacy')}</Button
							>
						{/if}
					{/snippet}
				</Alert>
			{/if}
			<Section title={t('dump1090.receivers')} description={t('dump1090.receivers_help')}>
				{#if uci.isLoaded('dump1090')}
					<SectionList
						config="dump1090"
						type="dump1090"
						testid="d1090-receivers"
						columns={[
							{ option: '.name', label: t('dump1090.name') },
							{ option: 'net_only', label: t('dump1090.source') },
							{ option: 'net_bind_address', label: t('dump1090.listen') },
							{
								option: 'write_json',
								label: t('dump1090.field.write_json'),
								mono: true,
							},
							{ option: 'disabled', label: t('dump1090.state') },
						]}
						defaults={{
							disabled: '0',
							respawn: '1',
							net: '1',
							net_only: '1',
							net_bind_address: '127.0.0.1',
							net_ri_port: '0',
							net_ro_port: '0',
							net_sbs_port: '0',
							net_bi_port: '0',
							net_bo_port: '0',
							write_json: freeDir,
							write_json_every: '1',
						}}
						named={{
							label: t('dump1090.name'),
							suggest: () =>
								`receiver${free((n) => !!uci.getSection('dump1090', `receiver${n}`))}`,
						}}
						addLabel={t('dump1090.add')}
						editTitle={t('dump1090.receiver')}
						empty={t('dump1090.no_receivers')}
					>
						{#snippet cell(column, id)}
							{#if column.option === '.name'}{id}
							{:else if column.option === 'net_only'}
								{get(id, 'net_only') === '1'
									? t('dump1090.source_network')
									: get(id, 'ifile')
										? t('dump1090.source_file')
										: t('dump1090.source_radio', {
												device: get(id, 'device_index') || '0',
											})}
							{:else if column.option === 'net_bind_address'}
								{get(id, 'net') === '1' || get(id, 'net_only') === '1'
									? get(id, 'net_bind_address') || t('dump1090.all_addresses')
									: '—'}
							{:else if column.option === 'disabled'}
								<Badge kind={get(id, 'disabled') === '1' ? 'neutral' : 'success'}
									>{t(
										get(id, 'disabled') === '1'
											? 'dump1090.off'
											: 'dump1090.on',
									)}</Badge
								>
							{:else}{get(id, column.option) || '—'}{/if}
						{/snippet}
						{#snippet editor(id)}
							{#each Object.keys(groups) as Group[] as group (group)}
								{#if shown(group, id)}
									{#if group !== 'general'}
										<h4 class="mt-2 text-sm font-semibold">
											{t(`dump1090.group.${group}`)}
										</h4>
									{/if}
									<Fields>
										{#each groups[group] as key (key)}
											{@render setting(definition(key), id)}
										{/each}
									</Fields>
								{/if}
							{/each}
						{/snippet}
					</SectionList>
				{:else if !error}
					<Loading />
				{/if}
			</Section>
		{:else}
			<Section title={t('dump1090.log')} description={t('dump1090.log_help')}>
				{#if log}
					<Output text={log.text} label={t('dump1090.log')} testid="d1090-log" />
					{#if log.truncated}<Alert>{t('dump1090.log_truncated')}</Alert>{/if}
				{:else if !error}
					<Loading />
				{/if}
			</Section>
		{/if}
	{/snippet}
</Tabs>
