<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Status → Statistics: what collectd (with the rrdtool plugin) has stored,
	as graphs, plus collectd's configuration (uci "collectd", staged in the
	host; an apply restarts collectd) and its start/stop and start-at-boot
	(nuci.statistics service, a job).
-->
<script lang="ts">
	import { Play, RotateCw, Square } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { formatBytes, poll, Section, Stat, toasts } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { statisticsApi, type Action, type Status } from './api';
	import Graphs from './Graphs.svelte';
	import Settings from './Settings.svelte';

	let { host }: { host: HostContext } = $props();
	const api = $derived(statisticsApi(host));

	let st = $state<Status | null>(null);
	let busy = $state(false);
	const canRun = $derived(host.hasAccess('nuci-app-statistics', 'write'));
	const working = $derived(busy || !!st?.job.running);

	async function refresh() {
		try {
			st = await api.status();
		} catch {
			// best effort: the configuration stays usable
		}
	}

	onMount(() => {
		void host.uci.load('collectd');
		return poll(refresh, 4000);
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			toasts.success(t(`statistics.started.${action}`));
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('statistics.status')} description={t('statistics.help')}>
	{#if st}
		<div class="flex flex-wrap items-center gap-2">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="stat-running"
				>{st.running ? t('statistics.running') : t('statistics.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="stat-boot"
				>{st.enabled ? t('statistics.boot_on') : t('statistics.boot_off')}</span
			>
		</div>
		<dl class="divide-base-300 divide-y">
			<Stat
				label={t('statistics.datadir')}
				value={st.datadir ?? '—'}
				testid="stat-datadir-now"
			/>
			<Stat
				label={t('statistics.stored')}
				value={t('statistics.stored_value', {
					files: st.files,
					size: formatBytes(st.bytes),
				})}
				testid="stat-stored"
			/>
		</dl>
		{#if !st.rrdtool}
			<p class="text-sm" data-testid="stat-no-rrdtool">
				{t('statistics.missing_module', { pkg: 'rrdtool1' })}
			</p>
		{/if}
		{#if !st.datadir}
			<p class="text-sm" data-testid="stat-no-datadir">{t('statistics.no_datadir')}</p>
		{/if}
		{#if canRun}
			<div class="flex flex-wrap gap-2">
				{#if st.running}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run('stop')}
						data-testid="stat-stop"
						><Square size={16} aria-hidden="true" />{t('statistics.stop')}</button
					>
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run('restart')}
						data-testid="stat-restart"
						><RotateCw size={16} aria-hidden="true" />{t('statistics.restart')}</button
					>
				{:else}
					<button
						type="button"
						class="btn btn-sm btn-primary"
						disabled={working}
						onclick={() => run('start')}
						data-testid="stat-start"
						><Play size={16} aria-hidden="true" />{t('statistics.start')}</button
					>
				{/if}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={() => run(st!.enabled ? 'disable' : 'enable')}
					data-testid="stat-boot-toggle"
					>{st.enabled ? t('statistics.disable') : t('statistics.enable')}</button
				>
			</div>
		{/if}
		{#if st.log.length}
			<details>
				<summary class="cursor-pointer text-sm">{t('statistics.log')}</summary>
				<!-- Scrollable region: focusable so keyboard users can scroll it. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<pre
					class="bg-base-200 mt-2 max-h-64 overflow-auto rounded p-2 text-xs whitespace-pre-wrap"
					role="region"
					tabindex="0"
					aria-label={t('statistics.log')}
					data-testid="stat-log">{st.log.join('\n')}</pre>
			</details>
		{/if}
	{:else}
		<span class="loading loading-spinner" role="status" aria-label={t('statistics.loading')}
		></span>
	{/if}
</Section>

<Section title={t('statistics.graphs')} testid="stat-graphs">
	<Graphs {host} />
</Section>

<Settings {host} {st} />
