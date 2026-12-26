<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → OLSR services: what the routers of the mesh offer (nameservice plugin). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Alert, DataTable, Loading, poll, Section } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { olsrServicesApi, type AnnouncedService, type ServicesResponse } from './api';
	import { safeHttpUrl, sourceStatusUrl } from './validate';

	let { host }: { host: HostContext } = $props();
	const api = $derived(olsrServicesApi(host));

	let data = $state<ServicesResponse | null>(null);
	let error = $state('');

	async function refresh() {
		try {
			data = await api.list();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => poll(refresh, 10000));

	const from = (s: AnnouncedService) => (s.own ? t('olsr_services.own') : s.source);
</script>

{#snippet link(url: string | null, text: string)}
	{#if url}<a class="link" href={url} target="_blank" rel="noopener noreferrer">{text}</a>
	{:else}{text}{/if}
{/snippet}

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if data && !data.v4_configured && !data.v6_configured}
	<Alert testid="olsr-services-unconfigured">{t('olsr_services.unconfigured')}</Alert>
{/if}

<Section
	title={t('olsr_services.list_title')}
	description={t('olsr_services.help')}
	testid="olsr-services"
>
	{#if data}
		<DataTable
			testid="olsr-services-table"
			filter
			rows={data.services}
			rowKey={(s) => `${s.proto} ${s.url} ${s.description} ${s.source}`}
			columns={[
				{
					key: 'description',
					label: t('olsr_services.col_service'),
					sortable: true,
					value: (s) => s.description || s.url,
				},
				{ key: 'url', label: t('olsr_services.col_url'), sortable: true, mono: true },
				{
					key: 'source',
					label: t('olsr_services.col_source'),
					sortable: true,
					value: from,
				},
				{ key: 'protocol', label: t('olsr_services.col_protocol') },
				{
					key: 'proto',
					label: t('olsr_services.col_ip'),
					value: (s) => (s.proto === 'ipv6' ? 'IPv6' : 'IPv4'),
				},
			]}
			empty={t('olsr_services.empty')}
		>
			{#snippet cell(s, c)}
				{#if c.key === 'description'}{@render link(
						safeHttpUrl(s.url),
						s.description || s.url,
					)}
				{:else if c.key === 'url'}{s.url}
				{:else if c.key === 'source'}
					{#if s.own}{from(s)}
					{:else}<span class="font-mono"
							>{@render link(
								sourceStatusUrl(s.source, s.proto),
								s.source || '—',
							)}</span
						>{/if}
				{:else if c.key === 'protocol'}{s.protocol.toUpperCase()}
				{:else}{s.proto === 'ipv6' ? 'IPv6' : 'IPv4'}{/if}
			{/snippet}
		</DataTable>
	{:else if !error}
		<Loading />
	{/if}
</Section>
