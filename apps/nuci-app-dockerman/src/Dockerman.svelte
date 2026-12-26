<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { Eraser, HardDrive } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		formatBytes,
		formatDateTime,
		getNuciContext,
		Loading,
		poll,
		Section,
		ServiceControls,
		Stat,
		Tabs,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { dockerApi, type Resource, type Status } from './api';
	import type Dialogs from './Dialogs.svelte';
	import Inventory from './Inventory.svelte';
	import { Jobs, message } from './jobs.svelte';
	import { duplicate, operations, type Kind, type Operation } from './operations';
	import { nameOf, shortId } from './resources';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(dockerApi(host));
	const manage = $derived(host.hasAccess('nuci-dockerman-manage', 'write'));
	const configure = $derived(host.hasAccess('nuci-dockerman-config', 'write'));
	const jobs = new Jobs(() => api);

	let st = $state<Status | null>(null);
	let error = $state('');
	let starting = $state(false);
	let tab = $state('containers');
	let DialogsPart = $state.raw<typeof Dialogs>();
	let dialogs = $state<Dialogs>();

	const busy = $derived(jobs.busy || !!st?.action.running || !!st?.service.running || uci.busy);
	const tabs = $derived(
		['containers', 'images', 'networks', 'volumes', 'events', 'system']
			.concat(configure ? ['settings'] : [])
			.map((id) => ({ id, label: t(`dockerman.tab.${id}`) })),
	);
	const byId = (id: string) => operations.find((op) => op.id === id)!;

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	/** Runs `use` with the dialogs, which are files of their own (size budget). */
	async function withDialogs(use: (d: Dialogs) => void) {
		try {
			DialogsPart ??= (await import('./Dialogs.svelte')).default;
			await tick();
			if (dialogs) use(dialogs);
		} catch {
			toasts.error(t('nav.load_failed'));
		}
	}
	/** Has the router ask the Engine for a new inventory. */
	async function renew() {
		try {
			await api.refresh();
		} catch {
			// The next status shows whether the Engine answers.
		}
		await refresh();
	}
	onMount(() => {
		let last = 0;
		const stop = poll(async () => {
			await refresh();
			if (Date.now() - last > 8000 && !st?.refresh.running) {
				last = Date.now();
				await api.refresh();
			}
		}, 2000);
		return () => {
			stop();
			jobs.leave();
		};
	});

	async function service(action: ServiceAction) {
		starting = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			starting = false;
		}
	}

	async function operate(op: Operation, row: Resource | null) {
		if (op.run !== 'now') return withDialogs((d) => d.show(op, row));
		try {
			await jobs.run(op.id, row ? { id: row.id } : {});
			toasts.success(
				t('dockerman.done', {
					action: t('dockerman.title', {
						action: t(`dockerman.op.${op.id}`),
						name: row ? nameOf(row) : '',
					}),
				}),
			);
		} catch (e) {
			toasts.error((e as Error).message);
		}
		await renew();
	}
	async function copy(row: Resource) {
		try {
			const model = duplicate(row, await jobs.run('container.inspect', { id: row.id }));
			if (!model) throw new Error(message('request_failed'));
			await withDialogs((d) => d.show(byId('container.create'), null, model));
		} catch (e) {
			toasts.error((e as Error).message);
		}
	}
	async function testProfile(auth: string) {
		try {
			await jobs.run('system.auth', { auth });
			toasts.success(t('dockerman.signed_in', { name: auth }));
		} catch (e) {
			toasts.error((e as Error).message);
		}
	}

	const INFO = [
		'Name',
		'OperatingSystem',
		'KernelVersion',
		'Architecture',
		'NCPU',
		'MemTotal',
		'DockerRootDir',
		'Driver',
		'CgroupDriver',
		'CgroupVersion',
	];
	const info = (key: string) => {
		const value = st?.info[key];
		return key === 'MemTotal' && typeof value === 'number' ? formatBytes(value) : value;
	};
	const events = $derived(
		(st?.events ?? []).map((e, index) => ({
			index,
			time: Number(e.time),
			type: String(e.type),
			action: String(e.action),
			resource: eventName(String(e.type), String(e.id)),
		})),
	);
	function eventName(type: string, id: string) {
		const rows = st?.[`${type}s` as 'containers'];
		const row = Array.isArray(rows) ? rows.find((r) => r.id === id) : undefined;
		return row ? nameOf(row) : /^(sha256:)?[0-9a-f]{64}$/.test(id) ? shortId(id) : id;
	}
	const inventoryName = (key: string) =>
		t(key === 'info' ? 'dockerman.tab.system' : `dockerman.tab.${key}`);
	const failed = $derived(Object.keys(st?.errors ?? {}));
	/** Docker cannot stack its overlay file system on the router's own. */
	const stacked = $derived(
		st?.info.RootFilesystem === 'overlay' &&
			['overlayfs', 'overlay2'].includes(String(st.info.Driver)),
	);
</script>

{#if !manage && !configure}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('dockerman.help')}>
	{#if st}
		<ServiceControls
			running={st.daemon_running}
			enabled={st.boot}
			canControl={configure}
			busy={starting || st.service.running || uci.busy}
			rc={st.service.rc}
			onaction={service}
			testid="docker"
		>
			{#snippet badges()}
				<Badge kind={st?.connected ? 'info' : 'warning'} testid="docker-connection"
					>{st?.connected
						? t('dockerman.engine', { version: st.version ?? '', api: st.api ?? '' })
						: t('dockerman.disconnected')}</Badge
				>
			{/snippet}
		</ServiceControls>
		{#if stacked}
			<Alert kind="warning" testid="docker-stacked"
				>{t('dockerman.stacked', { path: st.info.DockerRootDir ?? '' })}</Alert
			>
		{/if}
		{#if st.truncated?.length}
			<Alert kind="warning"
				>{t('dockerman.inventory_truncated', {
					names: st.truncated.map(inventoryName).join(', '),
				})}</Alert
			>
		{/if}
		{#if failed.length}
			<Alert kind="warning"
				>{t('dockerman.partial', { names: failed.map(inventoryName).join(', ') })}</Alert
			>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if st}
	{@const s = st}
	<Tabs {tabs} bind:active={tab}>
		{#snippet children(active)}
			{#if active === 'settings'}
				{#await import('./Settings.svelte')}
					<Loading />
				{:then { default: Settings }}
					<Settings {host} st={s} {manage} {busy} ontest={testProfile} />
				{:catch}
					<Alert kind="error">{t('nav.load_failed')}</Alert>
				{/await}
			{:else if active === 'events'}
				<Section
					title={t('dockerman.tab.events')}
					description={t('dockerman.about.events')}
				>
					<DataTable
						rows={events}
						rowKey={(e) => e.index}
						sortKey="time"
						sortDir="desc"
						filter={events.length > 8}
						caption={t('dockerman.tab.events')}
						empty={t('dockerman.none.events')}
						testid="docker-events"
						columns={[
							{ key: 'time', label: t('dockerman.col.time'), sortable: true },
							{ key: 'type', label: t('dockerman.col.type'), sortable: true },
							{ key: 'resource', label: t('dockerman.col.name') },
							{ key: 'action', label: t('dockerman.col.event'), mono: true },
						]}
					>
						{#snippet cell(e, column)}
							{#if column.key === 'time'}{formatDateTime(e.time)}
							{:else if column.key === 'type'}{t(`dockerman.type.${e.type}`)}
							{:else}{e[column.key as 'action']}{/if}
						{/snippet}
					</DataTable>
				</Section>
			{:else if active === 'system'}
				<Section title={t('dockerman.tab.system')}>
					{#if s.connected}
						<dl class="grid gap-x-10 sm:grid-cols-2" data-testid="docker-info">
							{#each INFO as key (key)}
								<Stat label={t(`dockerman.info.${key}`)} value={info(key)} />
							{/each}
						</dl>
					{:else}
						<p class="text-sm">{t('dockerman.disconnected')}</p>
					{/if}
				</Section>
				{#if manage}
					<Section
						title={t('dockerman.card.storage')}
						description={t('dockerman.card.storage_help')}
					>
						<div class="flex flex-wrap gap-2">
							<Button
								icon={HardDrive}
								disabled={busy}
								onclick={() => withDialogs((d) => d.show(byId('system.df')))}
								testid="docker-df">{t('dockerman.op.system.df')}</Button
							>
							<Button
								kind="ghost-danger"
								icon={Eraser}
								disabled={busy}
								onclick={() => withDialogs((d) => d.show(byId('system.prune')))}
								testid="docker-prune">{t('dockerman.prune_open')}</Button
							>
						</div>
					</Section>
				{/if}
			{:else}
				<Inventory
					kind={active.slice(0, -1) as Kind}
					rows={s[active as 'containers']}
					{manage}
					{busy}
					onoperation={operate}
					onduplicate={copy}
					onconsole={(row) => withDialogs((d) => d.start(row, ['/bin/sh'], ''))}
				/>
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#if DialogsPart}
	<DialogsPart bind:this={dialogs} {api} {jobs} inventory={st} ondone={renew} />
{/if}
