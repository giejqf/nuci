<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { poll, Section } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { olsrVizApi, type GraphResponse } from './api';
	import { layoutGraph } from './layout';

	let { host }: { host: HostContext } = $props();
	const api = $derived(olsrVizApi(host));

	let data = $state<GraphResponse | null>(null);
	let error = $state('');
	let zoom = $state(1.0);
	let maxMetric = $state(3);
	let showHostnames = $state(true);
	let showHna = $state(true);

	const laidOut = $derived(
		data ? layoutGraph(data.nodes, data.edges, maxMetric, 640, 400) : { nodes: [], edges: [] },
	);

	async function refresh() {
		try {
			data = await api.graph();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	function resetView() {
		zoom = 1.0;
		maxMetric = 3;
		showHostnames = true;
		showHna = true;
	}

	onMount(() => poll(refresh, 5000));
</script>

<Section title={t('olsr_viz.nav')} description={t('olsr_viz.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if data}
		<div class="flex flex-wrap items-center gap-2" data-testid="olsr-viz-ready">
			<span class="badge {data.running ? 'badge-success' : 'badge-ghost'}">
				{data.running ? t('olsr_viz.running', { port: data.port }) : t('olsr_viz.stopped')}
			</span>
			<span class="badge badge-outline" data-testid="olsr-viz-nodes-count">
				{t('olsr_viz.nodes_badge', { count: laidOut.nodes.length })}
			</span>
			<span class="badge badge-outline" data-testid="olsr-viz-edges-count">
				{t('olsr_viz.edges_badge', { count: laidOut.edges.length })}
			</span>
			<button
				type="button"
				class="btn btn-xs btn-ghost"
				onclick={refresh}
				data-testid="olsr-viz-refresh">{t('olsr_viz.refresh')}</button
			>
		</div>
	{/if}
</Section>

<Section title={t('olsr_viz.graph_title')}>
	<div class="mb-3 flex flex-wrap items-center gap-4">
		<div class="flex items-center gap-1.5">
			<span class="text-sm font-medium">{t('olsr_viz.zoom')}:</span>
			<button
				type="button"
				class="btn btn-xs"
				onclick={() => (zoom = Math.max(0.5, Math.round((zoom - 0.1) * 10) / 10))}
				aria-label="{t('olsr_viz.zoom')} -"
				data-testid="olsr-viz-zoom-out">-</button
			>
			<span class="font-mono text-xs">{zoom.toFixed(1)}x</span>
			<button
				type="button"
				class="btn btn-xs"
				onclick={() => (zoom = Math.min(2.5, Math.round((zoom + 0.1) * 10) / 10))}
				aria-label="{t('olsr_viz.zoom')} +"
				data-testid="olsr-viz-zoom-in">+</button
			>
		</div>
		<div class="flex items-center gap-1.5">
			<span class="text-sm font-medium">{t('olsr_viz.max_metric')}:</span>
			<button
				type="button"
				class="btn btn-xs"
				onclick={() => (maxMetric = Math.max(1, maxMetric - 1))}
				aria-label="{t('olsr_viz.max_metric')} -">-</button
			>
			<span class="font-mono text-xs" data-testid="olsr-viz-metric">{maxMetric}</span>
			<button
				type="button"
				class="btn btn-xs"
				onclick={() => (maxMetric = Math.min(10, maxMetric + 1))}
				aria-label="{t('olsr_viz.max_metric')} +">+</button
			>
		</div>
		<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
			<input type="checkbox" class="checkbox checkbox-sm" bind:checked={showHostnames} />
			<span>{t('olsr_viz.show_hostnames')}</span>
		</label>
		<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
			<input type="checkbox" class="checkbox checkbox-sm" bind:checked={showHna} />
			<span>{t('olsr_viz.show_hna')}</span>
		</label>
		<button type="button" class="btn btn-xs btn-ghost" onclick={resetView}
			>{t('olsr_viz.reset')}</button
		>
	</div>

	{#if laidOut.nodes.length === 0}
		<p class="text-sm" data-testid="olsr-viz-empty">{t('olsr_viz.no_data')}</p>
	{:else}
		<div class="border-base-300 bg-base-200 overflow-auto rounded-box border p-2">
			<svg
				viewBox="0 0 640 400"
				class="mx-auto block h-96 w-full max-w-3xl"
				role="img"
				aria-label={t('olsr_viz.graph_aria')}
				data-testid="olsr-viz-svg"
			>
				<g transform="translate({320 * (1 - zoom)}, {200 * (1 - zoom)}) scale({zoom})">
					{#each laidOut.edges as e, idx (idx)}
						<line
							x1={e.x1}
							y1={e.y1}
							x2={e.x2}
							y2={e.y2}
							stroke={e.color}
							stroke-width="2"
						/>
						<text
							x={(e.x1 + e.x2) / 2}
							y={(e.y1 + e.y2) / 2 - 4}
							text-anchor="middle"
							font-size="10"
							fill="currentColor">{e.etx}</text
						>
					{/each}
					{#each laidOut.nodes as n (n.ip)}
						<g transform="translate({n.x}, {n.y})">
							<circle
								r={n.local ? 14 : 10}
								fill={n.local ? '#2563eb' : '#0f766e'}
								stroke="#ffffff"
								stroke-width="2"
							/>
							<text y={26} text-anchor="middle" font-size="11" fill="currentColor">
								{showHostnames && n.hostname ? `${n.hostname} (${n.ip})` : n.ip}
							</text>
							{#if showHna && n.hnas.length > 0}
								<text
									y={40}
									text-anchor="middle"
									font-size="10"
									fill="currentColor"
								>
									{n.hnas.join(', ')}
								</text>
							{/if}
						</g>
					{/each}
				</g>
			</svg>
		</div>
	{/if}
</Section>

{#if laidOut.nodes.length > 0}
	<Section title={t('olsr_viz.table_title')}>
		<div class="overflow-x-auto">
			<table class="table table-sm" data-testid="olsr-viz-table">
				<thead>
					<tr>
						<th>{t('olsr_viz.col_ip')}</th>
						<th>{t('olsr_viz.col_host')}</th>
						<th>{t('olsr_viz.col_metric')}</th>
						<th>{t('olsr_viz.col_hna')}</th>
					</tr>
				</thead>
				<tbody>
					{#each laidOut.nodes as n (n.ip)}
						<tr>
							<td class="font-mono">{n.ip}</td>
							<td>{n.hostname || (n.local ? t('olsr_viz.local') : '—')}</td>
							<td class="font-mono">{n.metric}</td>
							<td class="font-mono text-xs">{n.hnas.join(', ') || '—'}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</Section>
{/if}
