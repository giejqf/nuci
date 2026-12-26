<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Live data from the app's own ubus object. poll() repeats the call while
	the page is visible, so there is no Refresh button.
-->
<script lang="ts">
	import { Send } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		formatBytes,
		formatDateTime,
		Loading,
		Output,
		poll,
		Section,
		Stat,
		TextField,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { exampleApi, type Device } from './api';

	let { host }: { host: HostContext } = $props();
	const api = $derived(exampleApi(host));

	let devices = $state<Device[] | null>(null);
	let updated = $state<number | null>(null);
	let error = $state('');

	async function refresh() {
		try {
			devices = (await api.devices()).devices;
			updated = Date.now() / 1000;
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => poll(refresh, 5000));

	let text = $state('');
	let answer = $state('');
	let refused = $state('');
	let busy = $state(false);

	async function echo() {
		busy = true;
		try {
			answer = (await api.echo(text)).text;
			refused = '';
		} catch (e) {
			refused = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('example.applied')} description={t('example.applied_help')}>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if devices}
		<dl class="max-w-md">
			<Stat label={t('example.devices')} value={devices.length} testid="example-count" />
			<Stat label={t('example.updated')} value={formatDateTime(updated)} />
		</dl>
		<DataTable
			testid="example-table"
			rows={devices}
			rowKey={(d) => d.id}
			filter
			columns={[
				{ key: 'name', label: t('example.name'), sortable: true },
				{ key: 'kind', label: t('example.kind'), sortable: true },
				{ key: 'address', label: t('example.address'), mono: true },
				{ key: 'quota', label: t('example.quota_left'), align: 'right', sortable: true },
			]}
		>
			{#snippet cell(d, column)}
				{#if column.key === 'kind'}
					{t(`example.kinds.${d.kind}`)}
				{:else if column.key === 'quota'}
					{#if d.quota === null}
						<Badge>{t('example.no_limit')}</Badge>
					{:else}
						{formatBytes(d.quota * 1024 * 1024)}
					{/if}
				{:else}
					{(column.key === 'address' ? d.address : d.name) || '—'}
				{/if}
			{/snippet}
		</DataTable>
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Section title={t('example.echo')} description={t('example.echo_help')}>
	<TextField label={t('example.text')} bind:value={text} testid="example-echo-input" />
	{#if refused}<Alert kind="error" testid="example-echo-error">{refused}</Alert>{/if}
	{#if answer}
		<Output label={t('example.answer')} text={answer} testid="example-echo-result" />
	{/if}
	<div class="flex justify-end">
		<Button
			kind="primary"
			icon={Send}
			{busy}
			disabled={!text}
			onclick={() => void echo()}
			testid="example-echo">{t('example.send')}</Button
		>
	</div>
</Section>
