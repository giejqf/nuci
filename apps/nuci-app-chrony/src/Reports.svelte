<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What the init script generated and what chronyd logged; refreshed while shown. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Alert, Loading, Output, poll, Section } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { chronyApi, type Report } from './api';

	let { host }: { host: HostContext } = $props();
	const api = $derived(chronyApi(host));
	let config = $state<Report | null>(null);
	let log = $state<Report | null>(null);
	let error = $state('');

	onMount(() =>
		poll(async () => {
			try {
				[config, log] = await Promise.all([api.report('config'), api.report('log')]);
				error = '';
			} catch (e) {
				error = String((e as Error).message ?? e);
			}
		}, 5000),
	);
</script>

{#snippet output(report: Report | null, label: string, empty: string, testid: string)}
	{#if report}
		<Output text={report.text} {label} {empty} {testid} />
		{#if report.truncated}<Alert>{t('chrony.truncated')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
{/snippet}

{#if error}<Alert kind="error">{error}</Alert>{/if}
<Section title={t('chrony.report_config')} description={t('chrony.report_config_help')}>
	{@render output(
		config,
		t('chrony.report_config'),
		t('chrony.report_config_empty'),
		'ch-report-config',
	)}
</Section>
<Section title={t('chrony.report_log')}>
	{@render output(log, t('chrony.report_log'), t('chrony.report_log_empty'), 'ch-report-log')}
</Section>
