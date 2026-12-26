<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → BMX7 mesh: state of the mesh daemon, its neighbours and routes,
	and its settings (uci bmx7). Changes are staged in the host.
-->
<script lang="ts">
	import { FileText } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		Fields,
		formatDateTime,
		getNuciContext,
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
	import { onMount } from 'svelte';
	import { bmx7Api, type Action, type Cell, type Report, type Row, type Status } from './api';
	import { fields, nameOk, rule, type Field, type Kind } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(bmx7Api(host));
	const writable = $derived(host.uci.canWrite('bmx7'));

	let status = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let logOpen = $state(false);
	let log = $state<Report | null>(null);

	const INFO = [
		'name',
		'shortId',
		'primaryIp',
		'nodeKey',
		'linkKeys',
		'version',
		'uptime',
		'cpu',
		'mem',
		'nbs',
		'rts',
		'nodes',
	];
	/** Values that share a column, so that the tables fit a tablet. */
	const PAIRS: Record<string, [string, string]> = {
		ips: ['localIp', 'globalIp'],
		BpP: ['rxBpP', 'txBpP'],
		q: ['rq', 'tq'],
		rate: ['rxRate', 'txRate'],
	};
	const COLUMNS = {
		interfaces: ['dev', 'state', 'type', 'channel', 'rateMax', 'ips', 'BpP'],
		links: ['name', 'shortId', 'nbLocalIp', 'dev', 'q', 'rate', 'linkKey'],
		originators: [
			'name',
			'shortId',
			'primaryIp',
			'dev',
			'nbName',
			'metric',
			'hops',
			'lastDesc',
		],
		routes: ['destination_label', 'destination', 'next_label', 'device', 'cost_text', 'hops'],
	};
	const JSON_PLUGIN = 'bmx7_json.so';

	const jsonPlugins = $derived(
		uci.sections('bmx7', 'plugin').filter((p) => p.plugin === JSON_PLUGIN),
	);
	/** BMX7 reads one section of this type. */
	const routing = $derived(uci.sections('bmx7', 'ipVersion')[0]?.['.name']);
	const devices = $derived((status?.devices ?? []).filter((d) => d !== 'lo'));

	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const text = (section: string, key: string) => String(uci.get('bmx7', section, key) ?? '');
	const display = (v: Cell | undefined) =>
		typeof v === 'number'
			? v.toLocaleString(host.locale, { maximumFractionDigits: 3 })
			: !v || ['---', '-1', '/-1'].includes(v)
				? '—'
				: v;

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('bmx7').catch((e: unknown) => (loadError = message(e)));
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

	async function showLog() {
		logOpen = true;
		log = null;
		try {
			log = await api.report();
		} catch (e) {
			log = { text: message(e), truncated: false };
		}
	}

	/** The daemon writes its state as JSON only with this plugin. */
	function setMonitoring(on: boolean) {
		if (!on) for (const p of jsonPlugins) uci.remove('bmx7', p['.name']);
		else if (!jsonPlugins.length) {
			uci.add('bmx7', 'plugin', undefined, { plugin: JSON_PLUGIN });
			if (!text('general', 'jsonUpdateInterval'))
				uci.set('bmx7', 'general', 'jsonUpdateInterval', '2000');
		}
	}

	function freeName(kind: Kind, prefix: string): string {
		let n = uci.sections('bmx7', kind).length;
		while (uci.getSection('bmx7', `${prefix}${n}`)) n++;
		return `${prefix}${n}`;
	}
	const nameRule = (v: string) => (nameOk(v) ? null : 'bmx7.invalid_name');

	function check(f: Field, id: string) {
		return rule(f, {
			minInterval: () => text(id, 'txMinInterval'),
			taken: (device) =>
				uci.sections('bmx7', 'dev').some((s) => s['.name'] !== id && s.dev === device),
		});
	}

	function hint(kind: Kind, f: Field): string | undefined {
		const parts: string[] = [];
		if (f.kind === 'uint' && f.max! < 1e9)
			parts.push(
				t('bmx7.range', {
					min: f.min!.toLocaleString(host.locale),
					max: f.max!.toLocaleString(host.locale),
				}),
			);
		if (f.key === 'channel') parts.push(t('bmx7.channel_help'));
		if (f.dynamic === 0 || kind === 'ipVersion') parts.push(t('bmx7.restart_field'));
		return parts.join(' ') || undefined;
	}

	function choice(f: Field, v: string): string {
		return t(f.key === 'linklayer' ? `bmx7.layer_${v}` : `bmx7.signatures_${v}`);
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('bmx7.help')}>
	{#if status}
		<ServiceControls
			testid="mx"
			running={status.running}
			enabled={status.boot}
			canControl={host.hasAccess('nuci-app-bmx7', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.config_valid}
			reload
			rc={status.job.rc}
			onaction={run}
		>
			<Button kind="ghost" icon={FileText} onclick={showLog} testid="mx-log"
				>{t('bmx7.log')}</Button
			>
		</ServiceControls>
		{#if status.job.rc && status.job.log}
			<Output text={status.job.log} label={t('bmx7.log')} />
		{/if}
		{#if !status.config_valid}
			<Alert kind="warning" testid="mx-invalid">{t('bmx7.invalid_config')}</Alert>
		{/if}
		{#if status.running && !status.available}
			<Alert testid="mx-no-status">{t('bmx7.no_status')}</Alert>
		{/if}
		{#if status.truncated}<Alert kind="warning">{t('bmx7.truncated')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs tabs={['node', 'mesh', 'settings'].map((id) => ({ id, label: t(`bmx7.tab_${id}`) }))}>
	{#snippet children(tab)}
		{#if tab === 'node'}
			<Section
				title={t('bmx7.node')}
				description={status?.sampled
					? t('bmx7.updated', { time: formatDateTime(status.sampled) })
					: undefined}
			>
				<dl class="max-w-2xl">
					{#each INFO as key (key)}
						<Stat
							label={t(`bmx7.column_${key}`)}
							value={display(status?.info[key])}
							testid="mx-info-{key}"
						/>
					{/each}
				</dl>
			</Section>
			{@render runtime('interfaces')}
			{@render runtime('links')}
		{:else if tab === 'mesh'}
			{@render runtime('originators')}
			{@render runtime('routes')}
		{:else if uci.isLoaded('bmx7')}
			{@render settings()}
		{:else if !loadError}
			<Loading />
		{/if}
	{/snippet}
</Tabs>

{#snippet runtime(dataset: 'interfaces' | 'links' | 'originators' | 'routes')}
	<Section title={t(`bmx7.${dataset}`)}>
		<DataTable
			rows={(status?.[dataset] ?? []).map((row, id) => ({ id, row }))}
			rowKey={(r) => r.id}
			rowTestid={() => `mx-runtime-${dataset}`}
			empty={t(status?.running ? 'bmx7.empty' : 'bmx7.not_running')}
			columns={COLUMNS[dataset].map((key) => ({
				key,
				label: t(`bmx7.column_${key}`),
				value: (r: { row: Row }) => r.row[PAIRS[key]?.[0] ?? key] ?? '',
				align: typeof status?.[dataset][0]?.[key] === 'number' ? 'right' : 'left',
			}))}
		>
			{#snippet cell(r, column)}
				{@const pair = PAIRS[column.key]}
				{#if pair}{display(r.row[pair[0]])}<br />{display(r.row[pair[1]])}
				{:else}{display(r.row[column.key])}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/snippet}

{#snippet settings()}
	<Section title={t('bmx7.bmx7_title')} description={t('bmx7.bmx7_help')} testid="mx-config">
		{#if uci.getSection('bmx7', 'general')}
			<Fields>
				{#each fields.bmx7 as f (f.key)}
					{#if f.key === 'jsonUpdateInterval'}
						<Toggle
							label={t('bmx7.monitoring')}
							checked={jsonPlugins.length > 0}
							onchange={setMonitoring}
							readonly={!writable || uci.busy}
							description={t('bmx7.monitoring_help')}
							testid="mx-monitoring"
						/>
					{/if}
					{@render field('bmx7', 'general', f)}
				{/each}
			</Fields>
		{:else if writable}
			<div>
				<Button onclick={() => uci.add('bmx7', 'bmx7', 'general')} testid="mx-add-general"
					>{t('bmx7.create_general')}</Button
				>
			</div>
		{/if}
	</Section>
	<Section title={t('bmx7.dev_title')} description={t('bmx7.dev_help')}>
		<SectionList
			config="bmx7"
			type="dev"
			testid="mx-dev"
			addLabel={t('bmx7.add_dev')}
			editTitle={t('bmx7.edit_dev')}
			empty={t('bmx7.empty')}
			named={{
				label: t('bmx7.section'),
				validate: nameRule,
				suggest: () => freeName('dev', 'mesh_'),
			}}
			columns={[
				{ option: 'dev', label: t('bmx7.field_dev'), mono: true },
				{ option: '.name', label: t('bmx7.section') },
				{
					option: 'linklayer',
					label: t('bmx7.field_linklayer'),
					format: (v) => t(`bmx7.layer_${v || 0}`),
				},
				{ option: 'channel', label: t('bmx7.field_channel') },
			]}
		>
			{#snippet editor(id)}
				<Fields>
					{#each fields.dev as f (f.key)}{@render field('dev', id, f)}{/each}
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
	<Section title={t('bmx7.unicastHna_title')} description={t('bmx7.unicastHna_help')}>
		<SectionList
			config="bmx7"
			type="unicastHna"
			testid="mx-unicastHna"
			addLabel={t('bmx7.add_unicastHna')}
			editTitle={t('bmx7.edit_unicastHna')}
			empty={t('bmx7.empty')}
			named={{
				label: t('bmx7.section'),
				validate: nameRule,
				suggest: () => freeName('unicastHna', 'network_'),
			}}
			columns={[
				{ option: 'unicastHna', label: t('bmx7.field_unicastHna'), mono: true },
				{ option: '.name', label: t('bmx7.section') },
			]}
		>
			{#snippet editor(id)}
				{#each fields.unicastHna as f (f.key)}{@render field('unicastHna', id, f)}{/each}
			{/snippet}
		</SectionList>
	</Section>
	<Section
		title={t('bmx7.ipVersion_title')}
		description={t('bmx7.ipVersion_help')}
		testid="mx-ipVersion"
	>
		{#if routing}
			<Fields>
				{#each fields.ipVersion.filter((f) => f.key !== 'ipVersion') as f (f.key)}
					{@render field('ipVersion', routing, f)}
				{/each}
			</Fields>
			{#if writable}
				<div>
					<Button
						kind="ghost"
						disabled={uci.busy}
						onclick={() => uci.remove('bmx7', routing)}
						testid="mx-ipVersion-remove">{t('bmx7.remove_ipVersion')}</Button
					>
				</div>
			{/if}
		{:else}
			<p class="text-base-content/70 text-sm">{t('bmx7.routing_defaults')}</p>
			{#if writable}
				<div>
					<Button
						disabled={uci.busy}
						onclick={() =>
							uci.add('bmx7', 'ipVersion', freeName('ipVersion', 'routing_'), {
								ipVersion: '6',
							})}
						testid="mx-ipVersion-add">{t('bmx7.add_ipVersion')}</Button
					>
				</div>
			{/if}
		{/if}
	</Section>
{/snippet}

{#snippet field(kind: Kind, id: string, f: Field)}
	{@const label = t(`bmx7.field_${f.key}`)}
	{@const description = hint(kind, f)}
	{@const at = `bmx7.${id}.${f.key}`}
	{@const testid = `mx-field-${f.key}`}
	{#if f.kind === 'enum' && f.max === 1}
		<Toggle {label} {description} uci={at} default={f.def === 1} {testid} />
	{:else if f.kind === 'enum'}
		<Select
			{label}
			{description}
			uci={at}
			options={(f.choices ?? [])
				.filter((v) => v !== '')
				.map((v) => ({ value: v, label: choice(f, v) }))}
			default={String(f.def)}
			{testid}
		/>
	{:else}
		<TextField
			{label}
			{description}
			uci={at}
			placeholder={f.key === 'dev'
				? devices[0]
				: f.key === 'unicastHna'
					? 'fd42:7::/64'
					: f.def == null
						? undefined
						: String(f.def)}
			validate={check(f, id)}
			{testid}
		/>
	{/if}
{/snippet}

<Modal bind:open={logOpen} title={t('bmx7.log')} testid="mx-log-modal">
	{#if log}
		<Output text={log.text} label={t('bmx7.log')} testid="mx-log-text" />
		{#if log.truncated}<p class="mt-2 text-sm">{t('bmx7.truncated')}</p>{/if}
	{:else if logOpen}
		<Loading />
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (logOpen = false)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
