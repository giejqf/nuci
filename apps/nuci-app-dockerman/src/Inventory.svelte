<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Containers, images, networks or volumes with what can be done with them. -->
<script lang="ts">
	import type { Component } from 'svelte';
	import {
		ArchiveRestore,
		Copy,
		Download,
		Ellipsis,
		FileClock,
		FileText,
		Gauge,
		Hammer,
		History,
		Info,
		ListTree,
		Pause,
		Pencil,
		Play,
		Plug,
		Plus,
		RotateCw,
		ScrollText,
		SlidersHorizontal,
		Square,
		SquareTerminal,
		Tag,
		Trash2,
		Unplug,
		Upload,
		X,
	} from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Badge,
		Button,
		DataTable,
		formatBytes,
		formatDateTime,
		Modal,
		Section,
	} from '@nuci/ui';
	import type { Resource } from './api';
	import { operations, resourceOperations, type Kind, type Operation } from './operations';
	import { nameOf, portList, type Port } from './resources';

	interface Props {
		kind: Kind;
		rows: Resource[];
		/** May change Docker's state (rpcd ACL). */
		manage: boolean;
		busy: boolean;
		onoperation: (op: Operation, row: Resource | null) => void;
		onduplicate: (row: Resource) => void;
		onconsole: (row: Resource) => void;
	}
	let { kind, rows, manage, busy, onoperation, onduplicate, onconsole }: Props = $props();

	let more = $state<Resource | null>(null);

	const ICONS: Record<string, Component> = {
		start: Play,
		stop: Square,
		restart: RotateCw,
		pause: Pause,
		unpause: Play,
		logs: ScrollText,
		stats: Gauge,
		top: ListTree,
		changes: FileClock,
		inspect: Info,
		kill: X,
		rename: Pencil,
		update: SlidersHorizontal,
		exec: SquareTerminal,
		console: SquareTerminal,
		archive_get: Download,
		archive_put: Upload,
		export: Download,
		save: Download,
		commit: Tag,
		tag: Tag,
		push: Upload,
		history: History,
		connect: Plug,
		disconnect: Unplug,
		remove: Trash2,
		create: Plus,
		pull: Download,
		build: Hammer,
		load: ArchiveRestore,
		import: FileText,
	};
	const icon = (op: Operation) => ICONS[op.id.split('.')[1]!];
	const create: Record<Kind, string[]> = {
		container: ['container.create'],
		image: ['image.pull', 'image.build', 'image.load', 'image.import'],
		network: ['network.create'],
		volume: ['volume.create'],
	};
	const byId = (id: string) => operations.find((op) => op.id === id)!;
	const find = (row: Resource, ...ids: string[]) =>
		resourceOperations(kind, row).filter((op) => ids.includes(op.id));

	const STATES: Record<string, 'success' | 'warning' | 'error' | 'neutral'> = {
		running: 'success',
		paused: 'warning',
		restarting: 'warning',
		dead: 'error',
	};
	type Subnet = { subnet: string };
	type Column = {
		key: string;
		sortable?: boolean;
		align?: 'right';
		class?: string;
		mono?: boolean;
		value?: (row: Resource) => string | number;
	};
	const name: Column = { key: 'name', sortable: true, value: nameOf, class: 'font-medium' };
	const created: Column = { key: 'created', sortable: true };
	const COLUMNS: Record<Kind, Column[]> = {
		container: [
			name,
			{ key: 'state', sortable: true },
			{ key: 'image', sortable: true, mono: true },
			{ key: 'ports', mono: true, value: (r) => portList(r.ports as Port[]).join(' ') },
		],
		image: [
			{ ...name, value: (r) => [nameOf(r), ...(r.tags ?? [])].join(' ') },
			{ key: 'containers', align: 'right' },
			{ key: 'size', sortable: true, align: 'right' },
			created,
		],
		network: [
			name,
			{ key: 'driver', sortable: true },
			{
				key: 'subnets',
				mono: true,
				value: (r) => ((r.subnets as Subnet[]) ?? []).map((s) => s.subnet).join(' '),
			},
			{ key: 'access', value: (r) => (r.internal ? 1 : 0) },
		],
		volume: [
			name,
			{ key: 'driver', sortable: true },
			{ key: 'mountpoint', mono: true },
			created,
		],
	};
	const columns = $derived([
		...COLUMNS[kind].map((c) => ({ ...c, label: t(`dockerman.col.${c.key}`) })),
		...(manage
			? [{ key: 'actions', label: t('dockerman.col.actions'), align: 'right' as const }]
			: []),
	]);
	const time = (v: unknown) =>
		formatDateTime(typeof v === 'string' ? Date.parse(v) / 1000 : (v as number));
	const lines = (row: Resource, key: string): string[] =>
		key === 'ports'
			? portList(row.ports as Port[])
			: ((row.subnets as Subnet[]) ?? []).map((s) => s.subnet);

	function choose(row: Resource, action: (row: Resource) => void) {
		// `row` follows `more` in the dialog: read it before that is reset.
		const target = row;
		more = null;
		action(target);
	}
</script>

<Section title={t(`dockerman.tab.${kind}s`)} description={t(`dockerman.about.${kind}s`)}>
	{#snippet actions()}
		{#if manage}
			{#each create[kind] as id, i (id)}
				<Button
					kind={i ? 'default' : 'primary'}
					icon={icon(byId(id))}
					disabled={busy}
					onclick={() => onoperation(byId(id), null)}
					testid={`docker-${id.replace('.', '-')}`}>{t(`dockerman.op.${id}`)}</Button
				>
			{/each}
		{/if}
	{/snippet}
	<DataTable
		{rows}
		{columns}
		rowKey={(r) => r.id}
		rowTestid={() => `docker-${kind}`}
		filter={rows.length > 8}
		caption={t(`dockerman.tab.${kind}s`)}
		empty={t(`dockerman.none.${kind}s`)}
		sortKey="name"
		testid={`docker-${kind}s`}
	>
		{#snippet cell(row, column)}
			{#if column.key === 'name'}
				{#each kind === 'image' && row.tags?.length ? row.tags : [nameOf(row)] as text (text)}
					<div class="wrap-anywhere">{text}</div>
				{/each}
			{:else if column.key === 'state'}
				<Badge kind={STATES[row.state ?? ''] ?? 'neutral'} testid="docker-state"
					>{t(`dockerman.state.${row.state}`)}</Badge
				>
			{:else if column.key === 'ports' || column.key === 'subnets'}
				{#each lines(row, column.key) as text (text)}<div class="whitespace-nowrap">
						{text}
					</div>{:else}—{/each}
			{:else if column.key === 'driver'}
				<!-- The driver of the network "none" is called "null". -->
				{!row.driver || row.driver === 'null' ? '—' : row.driver}
			{:else if column.key === 'access'}
				{t(row.internal ? 'dockerman.internal' : 'dockerman.external')}
			{:else if column.key === 'size'}
				{formatBytes(row.size)}
			{:else if column.key === 'containers'}
				{Number(row.containers) >= 0 ? String(row.containers) : '—'}
			{:else if column.key === 'created'}
				{time(row.created)}
			{:else if column.key === 'actions'}
				<div class="flex justify-end gap-1">
					{#each find(row, 'container.start', 'container.stop', 'container.logs') as op (op.id)}
						<Button
							kind="ghost"
							size="xs"
							icon={icon(op)}
							label={t('dockerman.title', {
								action: t(`dockerman.op.${op.id}`),
								name: nameOf(row),
							})}
							disabled={busy}
							onclick={() => onoperation(op, row)}
							testid={`docker-row-${op.id.split('.')[1]}`}
						/>
					{/each}
					{#if find(row, 'container.console').length}
						<Button
							kind="ghost"
							size="xs"
							icon={SquareTerminal}
							label={t('dockerman.title', {
								action: t('dockerman.terminal'),
								name: nameOf(row),
							})}
							disabled={busy}
							onclick={() => onconsole(row)}
							testid="docker-row-console"
						/>
					{/if}
					<Button
						kind="ghost"
						size="xs"
						icon={Ellipsis}
						label={t('dockerman.title', {
							action: t('dockerman.more'),
							name: nameOf(row),
						})}
						onclick={() => (more = row)}
						testid="docker-row-more"
					/>
				</div>
			{:else}
				{(row[column.key] as string) || '—'}
			{/if}
		{/snippet}
	</DataTable>
</Section>

{#snippet item(op: Operation, row: Resource)}
	<Button
		kind={op.destructive ? 'ghost-danger' : 'default'}
		icon={icon(op)}
		disabled={busy}
		onclick={() => choose(row, (target) => onoperation(op, target))}
		testid={`docker-more-${op.id.split('.')[1]}`}>{t(`dockerman.op.${op.id}`)}</Button
	>
{/snippet}

<Modal
	bind:open={() => more !== null, (open) => !open && (more = null)}
	title={more ? nameOf(more) : ''}
	testid="docker-more"
>
	{#if more}
		{@const row = more}
		{@const offered = resourceOperations(kind, row)}
		<div class="grid gap-2 sm:grid-cols-2">
			{#each offered.filter((op) => !op.destructive) as op (op.id)}{@render item(
					op,
					row,
				)}{/each}
			{#if kind === 'container'}
				<Button
					icon={Copy}
					disabled={busy}
					onclick={() => choose(row, onduplicate)}
					testid="docker-more-duplicate">{t('dockerman.duplicate')}</Button
				>
			{/if}
			{#each offered.filter((op) => op.destructive) as op (op.id)}{@render item(
					op,
					row,
				)}{/each}
		</div>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (more = null)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
