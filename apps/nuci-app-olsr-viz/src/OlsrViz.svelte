<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → OLSR topology: the mesh as a map (txtinfo plugin of olsrd). -->
<script lang="ts">
	import { Globe, ZoomIn, ZoomOut } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { getLocale, t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Loading,
		poll,
		Section,
		Select,
		type SelectOption,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { olsrVizApi, type GraphNode, type GraphResponse } from './api';
	import { layoutGraph, type LinkKind } from './layout';

	let { host }: { host: HostContext } = $props();
	const api = $derived(olsrVizApi(host));

	let data = $state<GraphResponse | null>(null);
	let error = $state('');
	let zoom = $state(1);
	let maxHops = $state('all');
	let label = $state('name');
	/** Room for the map; it is drawn at its real size, so text stays readable. */
	let room = $state(0);

	const STROKE: Record<LinkKind, string> = {
		good: 'stroke-success',
		fair: 'stroke-warning',
		poor: 'stroke-error',
	};

	const farthest = $derived(Math.max(0, ...(data?.nodes ?? []).map((n) => n.metric ?? 0)));
	const distances = $derived<SelectOption[]>([
		{ value: 'all', label: t('olsr_viz.all') },
		...Array.from({ length: Math.max(0, farthest - 1) }, (_, i) => ({
			value: String(i + 1),
			label: i ? t('olsr_viz.hops_max', { count: i + 1 }) : t('olsr_viz.hops_one'),
		})),
	]);
	const map = $derived(
		layoutGraph(
			data?.nodes ?? [],
			data?.edges ?? [],
			maxHops === 'all' ? Infinity : Number(maxHops),
			room,
		),
	);

	const hops = (n: number | null) =>
		n === null
			? t('olsr_viz.hops_unknown')
			: n === 0
				? ''
				: n === 1
					? t('olsr_viz.hops_one')
					: t('olsr_viz.hops', { count: n });
	const internet = (n: GraphNode) => n.hnas.includes('0.0.0.0/0');
	const short = (s: string) => (s.length > 16 ? `${s.slice(0, 15)}…` : s);

	function caption(n: GraphNode): string {
		if (label === 'hna')
			return n.hnas.length > 1 ? `${n.hnas[0]} +${n.hnas.length - 1}` : (n.hnas[0] ?? '');
		return short((label === 'name' && n.hostname) || n.ip);
	}

	function etx(raw: string): string {
		const v = Number(raw);
		return Number.isFinite(v)
			? v.toLocaleString(getLocale(), {
					minimumFractionDigits: 2,
					maximumFractionDigits: 2,
				})
			: '∞';
	}

	async function refresh() {
		try {
			data = await api.graph();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => poll(refresh, 5000));
</script>

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if data && !data.running}
	<Alert testid="olsr-viz-stopped">{t('olsr_viz.stopped_help')}</Alert>
{:else if data && !data.nodes.length}
	<Alert kind="warning" testid="olsr-viz-empty"
		>{t('olsr_viz.no_data', { port: data.port })}</Alert
	>
{:else if data?.truncated}
	<Alert kind="warning">{t('olsr_viz.truncated')}</Alert>
{/if}

<Section
	title={t('olsr_viz.graph_title')}
	description={t('olsr_viz.help')}
	testid="olsr-viz-section"
>
	{#if data}
		<div class="flex flex-wrap items-center gap-2" data-testid="olsr-viz-ready">
			<Badge kind={data.running ? 'success' : 'neutral'}
				>{t(data.running ? 'olsr_viz.running' : 'olsr_viz.stopped')}</Badge
			>
			<Badge testid="olsr-viz-nodes-count"
				>{t('olsr_viz.routers', { count: map.nodes.length })}</Badge
			>
			<Badge testid="olsr-viz-edges-count"
				>{t('olsr_viz.links', { count: map.edges.length })}</Badge
			>
		</div>
	{:else if !error}
		<Loading />
	{/if}
	{#if data?.nodes.length}
		<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
			<Select
				inline
				label={t('olsr_viz.label')}
				bind:value={label}
				options={[
					{ value: 'name', label: t('olsr_viz.label_name') },
					{ value: 'ip', label: t('olsr_viz.label_ip') },
					{ value: 'hna', label: t('olsr_viz.label_hna') },
				]}
				testid="olsr-viz-label"
			/>
			{#if distances.length > 1}
				<Select
					inline
					label={t('olsr_viz.max_hops')}
					bind:value={maxHops}
					options={distances}
					testid="olsr-viz-hops"
				/>
			{/if}
			<div class="flex gap-2">
				<Button
					icon={ZoomOut}
					label={t('olsr_viz.zoom_out')}
					disabled={zoom <= 0.5}
					onclick={() => (zoom -= 0.25)}
					testid="olsr-viz-zoom-out"
				/>
				<Button
					icon={ZoomIn}
					label={t('olsr_viz.zoom_in')}
					disabled={zoom >= 2}
					onclick={() => (zoom += 0.25)}
					testid="olsr-viz-zoom-in"
				/>
			</div>
		</div>
		<!-- Scrollable region: focusable so keyboard users can scroll it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="overflow-x-auto"
			bind:clientWidth={room}
			role="region"
			tabindex="0"
			aria-label={t('olsr_viz.graph_title')}
		>
			<svg
				viewBox="0 0 {map.width} {map.height}"
				width={map.width * zoom}
				height={map.height * zoom}
				class="block text-xs"
				role="img"
				aria-label={t('olsr_viz.graph_aria')}
				data-testid="olsr-viz-svg"
			>
				{#each map.rows as row (row.y)}
					<line x1="0" x2={map.width} y1={row.y} y2={row.y} class="stroke-base-300" />
					<text
						x="0"
						y={row.y - 6}
						class="fill-base-content/70"
						data-testid="olsr-viz-row">{hops(row.hops)}</text
					>
				{/each}
				{#each map.edges as e (`${e.from} ${e.to}`)}
					<path
						d={e.path}
						class="fill-none {STROKE[e.kind]}"
						stroke-width="2.5"
						stroke-dasharray={etx(e.etx) === '∞' ? '5 5' : undefined}
					/>
				{/each}
				{#each map.edges as e (`${e.from} ${e.to}`)}
					<text
						x={e.labelX}
						y={e.labelY}
						text-anchor="middle"
						dominant-baseline="central"
						class="fill-base-content stroke-base-100 tabular-nums [paint-order:stroke]"
						stroke-width="8">{etx(e.etx)}</text
					>
				{/each}
				{#each map.nodes as n (n.ip)}
					<g transform="translate({n.x} {n.y})">
						<title>{[n.hostname, n.ip, ...n.hnas].filter(Boolean).join('\n')}</title>
						<circle
							r={n.local || internet(n) ? 13 : 9}
							class="stroke-base-100 {n.local ? 'fill-primary' : 'fill-base-content'}"
							stroke-width="3"
						/>
						{#if internet(n)}
							<Globe
								x={-8}
								y={-8}
								size={16}
								class={n.local ? 'text-primary-content' : 'text-base-100'}
								aria-hidden="true"
							/>
						{/if}
						<text
							y="30"
							text-anchor="middle"
							class="fill-base-content stroke-base-100 [paint-order:stroke] {n.local
								? 'font-semibold'
								: ''}"
							stroke-width="8">{caption(n)}</text
						>
					</g>
				{/each}
			</svg>
		</div>
		<ul class="text-base-content/70 flex flex-wrap gap-x-4 gap-y-1 text-xs">
			<li class="flex items-center gap-1.5">
				<svg width="14" height="14" aria-hidden="true"
					><circle cx="7" cy="7" r="6" class="fill-primary" /></svg
				>{t('olsr_viz.this_router')}
			</li>
			{#if map.nodes.some(internet)}
				<li class="flex items-center gap-1.5">
					<Globe size={14} aria-hidden="true" />{t('olsr_viz.internet')}
				</li>
			{/if}
			{#each ['good', 'fair', 'poor'] as const as kind (kind)}
				<li class="flex items-center gap-1.5">
					<svg width="20" height="14" aria-hidden="true"
						><line x2="20" y1="7" y2="7" class={STROKE[kind]} stroke-width="3" /></svg
					>{t(`olsr_viz.${kind}`)}
				</li>
			{/each}
		</ul>
	{/if}
</Section>

{#if data?.nodes.length}
	<Section title={t('olsr_viz.table_title')}>
		<DataTable
			testid="olsr-viz-table"
			filter={data.nodes.length > 10}
			rows={data.nodes}
			rowKey={(n) => n.ip}
			sortKey="hops"
			columns={[
				{
					key: 'name',
					label: t('olsr_viz.col_name'),
					sortable: true,
					value: (n) => n.hostname || (n.local ? t('olsr_viz.this_router') : '—'),
				},
				{ key: 'ip', label: t('olsr_viz.col_ip'), sortable: true, mono: true },
				{
					key: 'hna',
					label: t('olsr_viz.col_hna'),
					value: (n) => n.hnas.join(' '),
				},
				{
					key: 'hops',
					label: t('olsr_viz.col_hops'),
					align: 'right',
					sortable: true,
					value: (n) => n.metric ?? Infinity,
				},
			]}
		>
			{#snippet cell(n, c)}
				{#if c.key === 'name'}{n.hostname || (n.local ? t('olsr_viz.this_router') : '—')}
				{:else if c.key === 'ip'}{n.ip}
				{:else if c.key === 'hna'}
					<div class="font-mono">
						{#each n.hnas as net (net)}<div>{net}</div>{:else}—{/each}
					</div>
				{:else}{n.metric ?? '—'}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}
