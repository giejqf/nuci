<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Status → Statistics: what collectd (with the rrdtool plugin) has stored, as
	graphs, plus collectd's configuration (uci "collectd", staged in the host;
	an apply restarts a running collectd) and its service controls.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		getNuciContext,
		Loading,
		Output,
		poll,
		Section,
		ServiceControls,
		Tabs,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { statisticsApi, type Status } from './api';
	import Collection from './Collection.svelte';
	import Graphs from './Graphs.svelte';
	import Plugins from './Plugins.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(statisticsApi(host));

	let st = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	let tab = $state('graphs');

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('collectd').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 4000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

{#if !host.uci.canWrite('collectd')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if st?.custom_config}
	<Alert kind="warning" testid="stat-custom">
		{t('statistics.custom_config', { path: st.custom_config })}
	</Alert>
{/if}

<Section title={t('ui.service.title')} description={t('statistics.help')}>
	{#if st}
		<ServiceControls
			testid="stat"
			running={st.running}
			enabled={st.enabled}
			canControl={host.hasAccess('nuci-app-statistics', 'write')}
			busy={busy || uci.busy || st.job.running}
			rc={st.job.rc}
			onaction={run}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={['graphs', 'collection', 'plugins', 'log'].map((id) => ({
		id,
		label: t(`statistics.tab.${id}`),
	}))}
>
	{#if tab === 'graphs'}
		<Graphs {host} rrdtool={st?.rrdtool ?? true} />
	{:else if tab === 'collection'}
		<Collection {st} />
	{:else if tab === 'plugins'}
		<Plugins {host} {st} />
	{:else}
		<Section title={t('statistics.log')}>
			<Output
				text={st?.log.join('\n') ?? ''}
				label={t('statistics.log')}
				empty={t('statistics.log_empty')}
				testid="stat-log"
			/>
		</Section>
	{/if}
</Tabs>
