<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, Toggle, TextField, DynamicList, getNuciContext, poll } from '@nuci/ui';
	import { irqbalanceApi, type Status, type Action } from './api';
	import { positive, cpus, irq } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(irqbalanceApi(host));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false);
	const writable = $derived(host.uci.canWrite('irqbalance')),
		working = $derived(busy || uci.busy || !!st?.job.running),
		section = $derived(uci.getSection('irqbalance', 'irqbalance'));
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('irqbalance').catch((e: unknown) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('irqbalance.nav')} description={t('irqbalance.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('irqbalance.read_only')}</p>{/if}
	{#if st}<p data-testid="irqbalance-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="irqbalance-running"
				>{t(st.running ? 'irqbalance.running' : 'irqbalance.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="irqbalance-boot"
				>{t(st.boot ? 'irqbalance.boot_on' : 'irqbalance.boot_off')}</span
			>
		</p>
		<div class="flex flex-wrap gap-2 my-3">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					type="button"
					class="btn btn-sm"
					disabled={working ||
						!host.hasAccess('nuci-app-irqbalance', 'write') ||
						(['start', 'restart'].includes(action) &&
							(!st.enabled || st.errors.length > 0 || st.cpus.length < 2))}
					data-testid={`irqbalance-${action}`}
					onclick={() => run(action as Action)}>{t(`irqbalance.${action}`)}</button
				>{/each}
		</div>
		{#if st.cpus.length < 2}<p>{t('irqbalance.single_cpu')}</p>{/if}
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('irqbalance.job_failed', { code: st.job.rc })}
			</p>{/if}
		{#each st.errors as issue, i (i)}<p role="alert" class="text-error">
				{issue.field}: {t(`irqbalance.issue.${issue.code}`)}
			</p>{/each}
		{#if st.ignored.length}<p>
				{t('irqbalance.ignored', { sections: st.ignored.join(', ') })}
			</p>{/if}
	{/if}
</Section>
{#if uci.isLoaded('irqbalance')}
	<Section title={t('irqbalance.settings')}>
		{#if section}
			<Toggle
				label={t('irqbalance.enabled')}
				uci="irqbalance.irqbalance.enabled"
				testid="irqbalance-enabled"
			/>
			<TextField
				label={t('irqbalance.cache')}
				uci="irqbalance.irqbalance.deepestcache"
				validate={positive}
				placeholder="2"
				description={t('irqbalance.cache_help')}
				testid="irqbalance-cache"
			/>
			<TextField
				label={t('irqbalance.interval')}
				uci="irqbalance.irqbalance.interval"
				validate={positive}
				placeholder="10"
				testid="irqbalance-interval"
			/>
			<TextField
				label={t('irqbalance.cpus')}
				uci="irqbalance.irqbalance.banned_cpulist"
				validate={(v) => cpus(v, st?.cpus ?? [])}
				description={t('irqbalance.cpus_help', { cpus: (st?.cpus ?? []).join(', ') })}
				testid="irqbalance-cpus"
			/>
			<DynamicList
				label={t('irqbalance.irqs')}
				uci="irqbalance.irqbalance.banirq"
				validate={irq}
			/>
			<Toggle
				label={t('irqbalance.debug')}
				uci="irqbalance.irqbalance.debug"
				testid="irqbalance-debug"
			/>
			<p>{t('irqbalance.debug_help')}</p>
		{:else}<p>{t('irqbalance.missing')}</p>
			<button
				type="button"
				class="btn btn-sm"
				disabled={!writable || working}
				onclick={() => uci.add('irqbalance', 'irqbalance', 'irqbalance', { enabled: '0' })}
				>{t('irqbalance.initialize')}</button
			>{/if}
	</Section>
{/if}
<Section title={t('irqbalance.snapshot')} description={t('irqbalance.snapshot_help')}>
	{#if st}<label class="block my-3"
			><span class="label text-base-content">{t('irqbalance.raw')}</span><textarea
				class="textarea font-mono w-full"
				rows="12"
				readonly
				value={st.text}
				data-testid="irqbalance-snapshot"></textarea></label
		>
		{#if st.truncated}<p>{t('irqbalance.truncated')}</p>{/if}
		<!-- Scrollable table: focusable so keyboard users can scroll it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div role="region" aria-label={t('ui.table.region')} tabindex="0" class="overflow-x-auto">
			<table class="table" data-testid="irqbalance-irqs">
				<caption class="sr-only">{t('irqbalance.affinities')}</caption><thead
					><tr
						>{#each ['id', 'name', 'affinity', 'effective'] as column (column)}<th
								scope="col">{t(`irqbalance.column.${column}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each st.rows as row (row.id)}<tr data-testid={`irqbalance-row-${row.id}`}
							><th scope="row">{row.id}</th><td>{row.name}</td><td
								>{row.affinity || '—'}</td
							><td>{row.effective || '—'}</td></tr
						>{/each}</tbody
				>
			</table>
		</div>
	{/if}
</Section>
