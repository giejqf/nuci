<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → IRQ balance: the daemon, its settings (the one section its init
	script reads, staged in the host; an apply reloads it) and which CPU
	serves which interrupt. The page never writes affinities itself.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		Output,
		poll,
		Section,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { irqbalanceApi, type Action, type Status } from './api';
	import { cpus, irq, positive } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(irqbalanceApi(host));
	const at = 'irqbalance.irqbalance';

	let st = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	const writable = $derived(host.uci.canWrite('irqbalance'));
	const message = (e: unknown) => String((e as Error)?.message ?? e);

	const FIELDS: Record<string, string> = {
		enabled: t('irqbalance.enabled'),
		deepestcache: t('irqbalance.cache'),
		interval: t('irqbalance.interval'),
		banned_cpulist: t('irqbalance.cpus'),
		banirq: t('irqbalance.irqs'),
		debug: t('irqbalance.debug'),
	};

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('irqbalance').catch((e: unknown) => (error = message(e)));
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
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('irqbalance.help')}>
	{#if st}
		<ServiceControls
			testid="irqbalance"
			running={st.running}
			enabled={st.boot}
			canControl={host.hasAccess('nuci-app-irqbalance', 'write')}
			busy={busy || uci.busy || st.job.running}
			blocked={!st.enabled || st.errors.length > 0 || st.cpus.length < 2}
			rc={st.job.rc}
			onaction={run}
		/>
		{#if st.cpus.length < 2}
			<Alert testid="irqbalance-single">{t('irqbalance.single_cpu')}</Alert>
		{:else if !st.enabled && !st.errors.length}
			<Alert testid="irqbalance-off">{t('irqbalance.off')}</Alert>
		{/if}
		{#each st.errors as issue (issue.field)}
			<Alert kind="error" testid="irqbalance-issue"
				>{issue.field ? `${FIELDS[issue.field] ?? issue.field}: ` : ''}{t(
					`irqbalance.issue.${issue.code}`,
				)}</Alert
			>
		{/each}
		{#if st.ignored.length}
			<Alert kind="warning"
				>{t('irqbalance.ignored', { sections: st.ignored.join(', ') })}</Alert
			>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('irqbalance')}
	<Section title={t('irqbalance.settings')}>
		{#if uci.getSection('irqbalance', 'irqbalance')}
			<Fields>
				<Toggle
					label={t('irqbalance.enabled')}
					uci="{at}.enabled"
					description={t('irqbalance.enabled_help')}
					testid="irqbalance-enabled"
				/>
				<Toggle
					label={t('irqbalance.debug')}
					uci="{at}.debug"
					description={t('irqbalance.debug_help')}
					testid="irqbalance-debug"
				/>
				<TextField
					label={t('irqbalance.interval')}
					uci="{at}.interval"
					validate={positive}
					placeholder="10"
					description={t('irqbalance.interval_help')}
					testid="irqbalance-interval"
				/>
				<TextField
					label={t('irqbalance.cache')}
					uci="{at}.deepestcache"
					validate={positive}
					placeholder="2"
					description={t('irqbalance.cache_help')}
					testid="irqbalance-cache"
				/>
				<TextField
					label={t('irqbalance.cpus')}
					uci="{at}.banned_cpulist"
					validate={st ? (v) => cpus(v, st?.cpus ?? []) : undefined}
					description={t('irqbalance.cpus_help', {
						cpus: (st?.cpus ?? []).join(', ') || '—',
					})}
					testid="irqbalance-cpus"
				/>
				<DynamicList
					label={t('irqbalance.irqs')}
					uci="{at}.banirq"
					validate={irq}
					description={t('irqbalance.irqs_help')}
					testid="irqbalance-banirq"
				/>
			</Fields>
		{:else}
			<p class="text-sm">{t('irqbalance.missing')}</p>
			{#if writable}
				<div>
					<Button
						disabled={uci.busy}
						onclick={() =>
							uci.add('irqbalance', 'irqbalance', 'irqbalance', { enabled: '0' })}
						testid="irqbalance-initialize">{t('irqbalance.initialize')}</Button
					>
				</div>
			{/if}
		{/if}
	</Section>
{/if}

{#if st}
	<Section title={t('irqbalance.affinities')} description={t('irqbalance.affinities_help')}>
		<DataTable
			testid="irqbalance-irqs"
			columns={[
				{ key: 'id', label: t('irqbalance.column.id'), mono: true, sortable: true },
				{ key: 'name', label: t('irqbalance.column.name') },
				{ key: 'affinity', label: t('irqbalance.column.affinity'), mono: true },
				{ key: 'effective', label: t('irqbalance.column.effective'), mono: true },
			]}
			rows={st.rows}
			rowKey={(r) => r.id}
			rowTestid={(r) => `irqbalance-row-${r.id}`}
			filter={st.rows.length > 10}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'name'}{r.name}
				{:else if c.key === 'id'}{r.id}
				{:else}{(c.key === 'affinity' ? r.affinity : r.effective) || '—'}{/if}
			{/snippet}
		</DataTable>
	</Section>
	<Section title={t('irqbalance.counters')} description={t('irqbalance.counters_help')}>
		{#if st.truncated}<Alert kind="warning">{t('irqbalance.truncated')}</Alert>{/if}
		<Output
			text={st.text}
			wrap={false}
			label={t('irqbalance.counters')}
			testid="irqbalance-snapshot"
		/>
	</Section>
{/if}
