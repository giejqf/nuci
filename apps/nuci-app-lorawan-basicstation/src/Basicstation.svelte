<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → LoRaWAN Basic Station: a gateway with an SX1302 USB concentrator. -->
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
		Stat,
		Tabs,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { basicstationApi, type Issue, type Log, type ServiceAction, type Status } from './api';
	import Gateway from './Gateway.svelte';
	import Radio from './Radio.svelte';
	import Server from './Server.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(basicstationApi(host));

	let status = $state<Status | null>(null);
	let log = $state<Log | null>(null);
	let error = $state('');
	let busy = $state(false);
	let active = $state('gateway');

	const text = (e: unknown) => String((e as Error).message ?? e);
	const writable = $derived(host.uci.canWrite('basicstation'));
	const canRun = $derived(host.hasAccess('nuci-app-lorawan-basicstation', 'write'));

	async function refresh() {
		try {
			status = await api.status();
			if (active === 'log') log = await api.log();
			error = '';
		} catch (e) {
			error = text(e);
		}
	}

	onMount(() => {
		host.uci.load('basicstation').catch((e) => (error = text(e)));
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (active === 'log') void refresh();
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(text(e));
		} finally {
			busy = false;
		}
	}

	function issueText({ id, field, code }: Issue): string {
		const type = code === 'missing' ? id : uci.getSection('basicstation', id)?.['.type'];
		const place = ['station', 'sx130x', 'auth'].includes(String(type))
			? t(`bst.section_${type}`)
			: id;
		return [place, field && t(`bst.field_${field}`), t(`bst.issue_${code}`)]
			.filter(Boolean)
			.join(': ');
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

{#if status && uci.isLoaded('basicstation')}
	{#if !status.managed}<Alert kind="error">{t('bst.not_managed')}</Alert>{/if}
	{#if status.issues.length}
		<Alert kind="warning" testid="bst-issues">
			<p>{t('bst.issues')}</p>
			<ul class="list-disc pl-5">
				{#each status.issues as issue, i (i)}<li>{issueText(issue)}</li>{/each}
			</ul>
		</Alert>
	{/if}

	<Section title={t('ui.service.title')} description={t('bst.help')} testid="bst-ready">
		<ServiceControls
			testid="bst"
			running={status.running}
			enabled={status.boot}
			canControl={canRun && status.managed}
			busy={busy || uci.busy || status.job.running}
			blocked={status.issues.length > 0}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if status.native_running && !status.running}
			<Alert testid="bst-native">{t('bst.native_running')}</Alert>
		{/if}
		<dl class="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
			<Stat
				label={t('bst.station_id')}
				value={status.station_id || t('bst.not_generated')}
				testid="bst-station-id"
			/>
			<Stat
				label={t('bst.concentrator')}
				value={t(status.radio_present ? 'bst.connected' : 'bst.not_connected')}
			/>
		</dl>
	</Section>

	<Tabs
		bind:active
		tabs={['gateway', 'server', 'radio', 'log'].map((id) => ({
			id,
			label: t(`bst.tab_${id}`),
		}))}
	>
		{#snippet children(tab)}
			{#if !status}
				<Loading />
			{:else if tab === 'gateway'}
				<Gateway {status} />
			{:else if tab === 'server'}
				<Server {api} canUpload={canRun && writable} />
			{:else if tab === 'radio'}
				<Radio />
			{:else if !log}
				<Loading />
			{:else}
				<Section
					title={t('bst.log')}
					description={log.redacted
						? t('bst.redacted', { count: log.redacted })
						: undefined}
				>
					<Output
						text={log.text}
						label={t('bst.log')}
						empty={t('bst.log_empty')}
						testid="bst-log"
					/>
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{:else if !error}
	<Loading />
{/if}
