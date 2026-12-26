<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → Babel routing: the daemon with its neighbors and routes (its own
	ubus object, read by nuci.babeld), and its interfaces, route filters and
	general settings (uci babeld, staged in the host). The fields are listed in
	fields.json, the same facts as the plugin's schema.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatDuration,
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
	import { onMount, untrack } from 'svelte';
	import { babeldApi, type Action, type Report, type Status } from './api';
	import {
		fields,
		hellos,
		kinds,
		validate,
		validatorFor,
		type Field,
		type Kind,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(babeldApi(host));

	let st = $state<Status | null>(null);
	let log = $state<Report | null>(null);
	let error = $state('');
	let busy = $state(false);
	let tab = $state('status');

	const writable = $derived(host.uci.canWrite('babeld'));
	const loaded = $derived(uci.isLoaded('babeld'));
	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const yes = (v: unknown) => ['true', '1', 'yes', 'on', 'enabled'].includes(String(v));
	const num = $derived(new Intl.NumberFormat(host.locale, { maximumFractionDigits: 3 }));
	const number = (v: number | null) => (v === null ? '—' : num.format(v));
	const everything = (p: string) => !p || p === '0.0.0.0/0' || p === '::/0';

	const general = $derived(loaded ? uci.sections('babeld', 'general') : []);
	const active = $derived(
		loaded && uci.sections('babeld', 'interface').some((s) => s.ifname && !yes(s.ignore ?? '')),
	);
	// The init script resolves networks first; a device can have the same name.
	const places = $derived([
		...(st?.interfaces ?? []).map((n) => ({
			value: n,
			label: t('babeld.is_network', { name: n }),
		})),
		...(st?.devices ?? [])
			.filter((d) => d !== 'lo' && !st?.interfaces.includes(d))
			.map((d) => ({ value: d, label: t('babeld.is_device', { name: d }) })),
	]);
	/** What the applied configuration gets wrong, for the message above it. */
	const problems = $derived.by(() => {
		if (!loaded || !st || st.config_valid) return [];
		return kinds.flatMap((kind) =>
			uci.sections('babeld', kind).flatMap((s) => {
				const values = Object.fromEntries(
					fields[kind].map((f) => [f.key, String(s[f.key] ?? '')]),
				);
				const field = validate(
					kind,
					values,
					asList(uci.get('babeld', s['.name'], 'import_table')),
				);
				return field
					? [
							`${t(`babeld.${kind}`)} (${s.ifname || s['.name']}): ${t(`babeld.field_${field}`)}`,
						]
					: [];
			}),
		);
	});

	async function refresh() {
		try {
			st = await api.status();
			if (tab === 'log') log = await api.report();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('babeld').catch((e: unknown) => (error = message(e)));
		return poll(refresh, 3000);
	});
	$effect(() => {
		if (tab === 'log') untrack(() => void refresh());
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

	const DEFAULTS: Record<string, string> = {
		protocol_port: '6696',
		protocol_group: 'ff02::1:6',
		export_table: '254',
		debug: '0',
	};
	const choice = (v: string) =>
		t(v === 'true' ? 'babeld.on' : v === 'false' ? 'babeld.off' : `babeld.choice_${v}`);
	function help(f: Field): string | undefined {
		if (f.key === 'action') return t('babeld.action_help');
		if (f.kind === 'tables' || f.key === 'export_table') return t('babeld.tables_help');
		if (['conf_file', 'key', 'proto', 'ubus_bindings'].includes(f.key))
			return t(`babeld.${f.key}_help`);
		return f.max !== undefined && f.max < 100000
			? t('babeld.range', { min: num.format(f.min ?? 0), max: num.format(f.max) })
			: undefined;
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('babeld.help')}>
	{#if st}
		<ServiceControls
			testid="babeld"
			running={st.running}
			enabled={st.enabled}
			canControl={host.hasAccess('nuci-app-babeld', 'write')}
			busy={busy || uci.busy || st.job.running}
			blocked={!st.config_valid}
			rc={st.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if st?.info.version}<Badge mono>{st.info.version}</Badge>{/if}
			{/snippet}
		</ServiceControls>
		{#if st.info.id}
			<dl>
				<Stat label={t('babeld.router_id')}
					><span class="font-mono text-xs">{st.info.id}</span></Stat
				>
			</dl>
		{/if}
		{#if !st.config_valid}
			<Alert kind="error" testid="babeld-invalid"
				>{t('babeld.invalid_config')}
				{problems.join(' · ')}</Alert
			>
		{/if}
		{#if loaded && !active}<Alert testid="babeld-inactive">{t('babeld.no_interfaces')}</Alert
			>{/if}
		{#if st.running && !st.available}
			<Alert testid="babeld-unavailable">{t('babeld.unavailable')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={[
		{ id: 'status', label: t('babeld.status') },
		{ id: 'interfaces', label: t('babeld.interfaces') },
		{ id: 'filters', label: t('babeld.filters') },
		{ id: 'general', label: t('babeld.general') },
		{ id: 'log', label: t('babeld.log') },
	]}
>
	{#snippet children(id)}
		{#if id === 'status'}
			{@render live()}
		{:else if id === 'log'}
			<Section title={t('babeld.log')} description={t('babeld.log_help')}>
				{#if log}
					<Output
						text={log.text}
						label={t('babeld.log')}
						empty={t('babeld.log_empty')}
						testid="babeld-log"
					/>
				{:else if !error}
					<Loading />
				{/if}
			</Section>
		{:else if !loaded}
			{#if !error}<Loading />{/if}
		{:else if id === 'interfaces'}
			<Section title={t('babeld.interfaces')} description={t('babeld.interfaces_help')}>
				<SectionList
					config="babeld"
					type="interface"
					testid="babeld-interfaces"
					addLabel={t('babeld.add_interface')}
					editTitle={t('babeld.interface')}
					empty={t('babeld.no_interface')}
					columns={[
						{
							option: 'ifname',
							label: t('babeld.interface'),
							format: (v) => String(v || t('babeld.all_interfaces')),
						},
						{
							option: 'type',
							label: t('babeld.field_type'),
							format: (v) => (v ? choice(String(v)) : t('babeld.default')),
						},
						{
							option: 'ignore',
							label: t('babeld.enabled'),
							format: (v) => t(yes(v) ? 'babeld.no' : 'babeld.yes'),
						},
					]}
					editor={interfaceFields}
				/>
			</Section>
		{:else if id === 'filters'}
			<Section title={t('babeld.filters')} description={t('babeld.filters_help')}>
				<SectionList
					config="babeld"
					type="filter"
					testid="babeld-filters"
					addLabel={t('babeld.add_filter')}
					editTitle={t('babeld.filter')}
					empty={t('babeld.no_filter')}
					defaults={{ type: 'in' }}
					movable
					columns={[
						{
							option: 'ip',
							label: t('babeld.field_ip'),
							mono: true,
							format: (v) => String(v || t('babeld.any')),
						},
						{
							option: 'type',
							label: t('babeld.field_filter_type'),
							format: (v) => (v ? choice(String(v)) : '—'),
						},
						{
							option: 'action',
							label: t('babeld.field_action'),
							mono: true,
							format: (v) => String(v || 'allow'),
						},
						{
							option: 'ignore',
							label: t('babeld.enabled'),
							format: (v) => t(yes(v) ? 'babeld.no' : 'babeld.yes'),
						},
					]}
					editor={filterFields}
				/>
			</Section>
		{:else}
			<Section
				title={t('babeld.general')}
				description={t('babeld.general_help')}
				testid="babeld-general"
			>
				{#if general[0]}
					{#if general.length > 1}
						<Alert kind="warning"
							>{t('babeld.more_general', {
								names: general
									.slice(1)
									.map((s) => s['.name'])
									.join(', '),
							})}</Alert
						>
					{/if}
					{@render options('general', general[0]['.name'])}
				{:else}
					<p class="text-sm">{t('babeld.no_general')}</p>
					{#if writable}
						<div>
							<Button
								disabled={uci.busy}
								onclick={() => uci.add('babeld', 'general')}
								testid="babeld-initialize">{t('babeld.initialize')}</Button
							>
						</div>
					{/if}
				{/if}
			</Section>
		{/if}
	{/snippet}
</Tabs>

{#snippet live()}
	<Section title={t('babeld.neighbours')}>
		<DataTable
			testid="babeld-neighbours"
			columns={[
				{ key: 'address', label: t('babeld.address'), mono: true },
				{ key: 'device', label: t('babeld.device'), mono: true },
				{ key: 'cost', label: t('babeld.cost'), align: 'right' },
				{ key: 'rtt', label: t('babeld.rtt'), align: 'right' },
				{ key: 'hello', label: t('babeld.hello'), align: 'right' },
				{ key: 'state', label: t('babeld.state') },
			]}
			rows={st?.neighbours ?? []}
			rowKey={(n) => `${n.address}%${n.device}`}
			rowTestid={() => 'babeld-neighbour'}
			empty={t('babeld.no_neighbours')}
		>
			{#snippet cell(n, c)}
				{#if c.key === 'address'}{n.address}
				{:else if c.key === 'device'}{n.device}
				{:else if c.key === 'cost'}{number(n.rxcost)} / {number(n.txcost)}
				{:else if c.key === 'rtt'}{Number(n.rtt) ? `${number(Number(n.rtt))} ms` : '—'}
				{:else if c.key === 'hello'}{hellos(n.hello_reach) ?? '—'} / 16
				{:else}<Badge kind={n.up ? 'success' : 'neutral'}
						>{t(n.up ? 'babeld.up' : 'babeld.down')}</Badge
					>{/if}
			{/snippet}
		</DataTable>
	</Section>
	<Section title={t('babeld.routes')} description={t('babeld.routes_help')}>
		<DataTable
			testid="babeld-routes"
			columns={[
				{
					key: 'prefix',
					label: t('babeld.prefix'),
					sortable: true,
					value: (r) => r.address,
					mono: true,
				},
				{
					key: 'via',
					label: t('babeld.via'),
					mono: true,
					value: (r) => r.nexthop || r.via,
				},
				{
					key: 'metric',
					label: t('babeld.metric'),
					sortable: true,
					align: 'right',
					value: (r) => r.metric ?? 0,
				},
				{ key: 'id', label: t('babeld.router_id'), mono: true },
				{ key: 'age', label: t('babeld.age'), align: 'right', value: (r) => r.age ?? 0 },
				{ key: 'state', label: t('babeld.route_state'), value: (r) => Number(r.installed) },
			]}
			rows={st?.routes ?? []}
			rowKey={(r) => `${r.address} ${r.source} ${r.id} ${r.via} ${r.nexthop}`}
			rowTestid={() => 'babeld-route'}
			filter={(st?.routes.length ?? 0) > 10}
			empty={t('babeld.no_routes')}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'prefix'}{r.address}{everything(r.source) ? '' : ` ← ${r.source}`}
				{:else if c.key === 'via'}{r.nexthop || r.via}
				{:else if c.key === 'metric'}{number(r.metric)}
				{:else if c.key === 'id'}{r.id}
				{:else if c.key === 'age'}{formatDuration(r.age)}
				{:else if r.installed}<Badge kind="success">{t('babeld.installed')}</Badge>
				{:else}<Badge>{t(r.feasible ? 'babeld.standby' : 'babeld.unfeasible')}</Badge>{/if}
			{/snippet}
		</DataTable>
	</Section>
	<Section title={t('babeld.xroutes')} description={t('babeld.xroutes_help')}>
		{#if st?.truncated}<Alert kind="warning">{t('babeld.truncated')}</Alert>{/if}
		<DataTable
			testid="babeld-xroutes"
			columns={[
				{ key: 'prefix', label: t('babeld.prefix'), mono: true },
				{ key: 'metric', label: t('babeld.metric'), align: 'right' },
			]}
			rows={st?.xroutes ?? []}
			rowKey={(r) => `${r.address} ${r.source}`}
			rowTestid={() => 'babeld-xroute'}
			empty={t('babeld.no_xroutes')}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'prefix'}{r.address}{everything(r.source) ? '' : ` ← ${r.source}`}
				{:else}{number(r.metric)}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/snippet}

{#snippet enabled(s: string)}
	<!-- "ignore" must be absent to be off: the init script passes "ignore false" on. -->
	<Toggle
		label={t('babeld.enabled')}
		checked={!yes(uci.get('babeld', s, 'ignore') ?? '')}
		onchange={(on) => uci.set('babeld', s, 'ignore', on ? null : 'true')}
		readonly={!writable}
		testid="babeld-field-enabled"
	/>
{/snippet}

{#snippet interfaceFields(s: string)}
	{@render options('interface', s)}
{/snippet}
{#snippet filterFields(s: string)}
	{@render options('filter', s)}
{/snippet}

{#snippet options(kind: Kind, s: string)}
	<Fields>
		{#each fields[kind] as f (f.key)}
			{@const at = `babeld.${s}.${f.key}`}
			{@const label = t(
				kind === 'filter' && f.key === 'type'
					? 'babeld.field_filter_type'
					: `babeld.field_${f.key}`,
			)}
			{#if f.key === 'ignore'}
				{@render enabled(s)}
			{:else if f.key === 'ifname' || f.key === 'if'}
				<Select
					{label}
					uci={at}
					options={[
						{
							value: '',
							label: t(f.key === 'if' ? 'babeld.any' : 'babeld.all_interfaces'),
						},
						...places,
					]}
					description={f.key === 'ifname' ? t('babeld.ifname_help') : undefined}
					testid="babeld-field-{f.key}"
				/>
			{:else if f.kind === 'enum'}
				<Select
					{label}
					uci={at}
					options={(f.choices ?? []).map((v) => ({
						value: v,
						label: v ? choice(v) : t('babeld.default'),
					}))}
					description={help(f)}
					testid="babeld-field-{f.key}"
				/>
			{:else if f.kind === 'tables'}
				<DynamicList
					{label}
					uci={at}
					validate={(v) =>
						/^\d+$/.test(v) && +v >= 1 && +v <= 255 ? null : 'validate.range'}
					placeholder="254"
					description={help(f)}
					testid="babeld-field-{f.key}"
				/>
			{:else}
				<TextField
					{label}
					uci={at}
					validate={validatorFor(kind, f, (o) => String(uci.get('babeld', s, o) ?? ''))}
					placeholder={DEFAULTS[f.key] ??
						(f.key === 'key'
							? undefined
							: f.key === 'action'
								? 'allow'
								: kind === 'filter'
									? t('babeld.any')
									: t('babeld.default'))}
					description={help(f)}
					testid="babeld-field-{f.key}"
				/>
			{/if}
		{/each}
	</Fields>
{/snippet}
