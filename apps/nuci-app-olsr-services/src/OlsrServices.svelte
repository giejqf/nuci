<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { poll, Section } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { olsrServicesApi, type ServicesResponse } from './api';
	import { safeHttpUrl, sourceStatusUrl } from './validate';

	let { host }: { host: HostContext } = $props();
	const api = $derived(olsrServicesApi(host));

	let data = $state<ServicesResponse | null>(null);
	let error = $state('');
	let query = $state('');
	let showV4 = $state(true);
	let showV6 = $state(true);

	const filtered = $derived.by(() => {
		const list = data?.services ?? [];
		const q = query.trim().toLowerCase();
		return list.filter((item) => {
			if (item.proto === 'ipv4' && !showV4) return false;
			if (item.proto === 'ipv6' && !showV6) return false;
			if (!q) return true;
			return (
				item.description.toLowerCase().includes(q) ||
				item.url.toLowerCase().includes(q) ||
				item.protocol.toLowerCase().includes(q) ||
				item.source.toLowerCase().includes(q)
			);
		});
	});

	async function refresh() {
		try {
			data = await api.list();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => poll(refresh, 15000));
</script>

<Section title={t('olsr_services.nav')} description={t('olsr_services.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if data}
		<div class="flex flex-wrap items-center gap-2" data-testid="olsr-services-ready">
			<span class="badge {data.v4_configured ? 'badge-success' : 'badge-ghost'}">
				{data.v4_configured ? t('olsr_services.v4_on') : t('olsr_services.v4_off')}
			</span>
			<span class="badge {data.v6_configured ? 'badge-success' : 'badge-ghost'}">
				{data.v6_configured ? t('olsr_services.v6_on') : t('olsr_services.v6_off')}
			</span>
			<button
				type="button"
				class="btn btn-xs btn-ghost"
				onclick={refresh}
				data-testid="olsr-services-refresh">{t('olsr_services.refresh')}</button
			>
		</div>
	{/if}
</Section>

<Section title={t('olsr_services.list_title')}>
	<div class="mb-3 flex flex-wrap items-center gap-4">
		<div class="flex items-center gap-2">
			<label class="text-sm font-medium" for="olsr-svc-filter"
				>{t('olsr_services.filter')}</label
			>
			<input
				id="olsr-svc-filter"
				class="input input-bordered input-sm w-60"
				bind:value={query}
				placeholder={t('olsr_services.filter_placeholder')}
				data-testid="olsr-services-filter"
			/>
		</div>
		<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
			<input type="checkbox" class="checkbox checkbox-sm" bind:checked={showV4} />
			<span>{t('olsr_services.show_v4')}</span>
		</label>
		<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
			<input type="checkbox" class="checkbox checkbox-sm" bind:checked={showV6} />
			<span>{t('olsr_services.show_v6')}</span>
		</label>
	</div>

	{#if data && !data.v4_configured && !data.v6_configured}
		<p class="text-sm" data-testid="olsr-services-unconfigured">
			{t('olsr_services.unconfigured')}
		</p>
	{:else if filtered.length === 0}
		<p class="text-sm" data-testid="olsr-services-empty">{t('olsr_services.empty')}</p>
	{:else}
		<div class="overflow-x-auto">
			<table class="table table-sm" data-testid="olsr-services-table">
				<thead>
					<tr>
						<th>{t('olsr_services.col_ip_proto')}</th>
						<th>{t('olsr_services.col_service')}</th>
						<th>{t('olsr_services.col_url')}</th>
						<th>{t('olsr_services.col_protocol')}</th>
						<th>{t('olsr_services.col_source')}</th>
					</tr>
				</thead>
				<tbody>
					{#each filtered as svc, idx (idx)}
						{@const href = safeHttpUrl(svc.url)}
						{@const srcHref = sourceStatusUrl(svc.source, svc.proto)}
						<tr>
							<td>{svc.proto === 'ipv6' ? 'IPv6' : 'IPv4'}</td>
							<td>
								{#if href}
									<a
										class="link link-primary"
										{href}
										target="_blank"
										rel="noopener noreferrer">{svc.description || svc.url}</a
									>
								{:else}
									<span>{svc.description || svc.url}</span>
								{/if}
							</td>
							<td class="font-mono text-xs">{svc.url}</td>
							<td class="font-mono text-xs">{svc.protocol}</td>
							<td class="font-mono text-xs">
								{#if srcHref}
									<a
										class="link"
										href={srcHref}
										target="_blank"
										rel="noopener noreferrer">{svc.source}</a
									>
								{:else}
									{svc.source}
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</Section>
