<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- System → Software: apk packages via nuci.pkg; installs run as background jobs. -->
<script lang="ts">
	import { ArrowUp, Download, RefreshCw, Search, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		type InstalledPackages,
		type JobStatus,
		type PackageInfo,
		type PackageLists,
	} from '@nuci/rpc';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		errorText,
		Fields,
		formatBytes,
		formatDuration,
		Loading,
		Modal,
		Output,
		Page,
		Section,
		Tabs,
		TextField,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { rpc } from '../../lib/services';
	import { session } from '../../lib/session.svelte';

	let tab = $state('installed');
	let installed = $state<InstalledPackages>({ packages: [], upgradable: [] });
	let loading = $state(true);
	let query = $state('');
	let results = $state<PackageInfo[] | null>(null);
	let searching = $state(false);
	let job = $state<JobStatus | null>(null);
	let confirm = $state<{ action: 'add' | 'del' | 'upgrade'; packages: string[] } | null>(null);
	let confirmOpen = $state(false);
	let error = $state('');
	let lists = $state<PackageLists | null>(null);

	const canWrite = $derived(session.acl.canCall('nuci.pkg', 'add'));
	const installedNames = $derived(new Set(installed.packages.map((p) => p.name)));
	const updates = $derived(
		installed.packages.filter((p) => installed.upgradable.includes(p.name)),
	);
	const busy = $derived(job?.running ?? false);
	// Lists live in tmpfs: gone after every reboot until `apk update` runs.
	const STALE_AFTER = 86_400;
	const listsAge = $derived(lists?.updated != null ? lists.now - lists.updated : null);
	const listsState = $derived(
		!lists
			? 'unknown'
			: lists.count === 0
				? 'missing'
				: (listsAge ?? 0) > STALE_AFTER
					? 'stale'
					: 'ok',
	);

	async function loadLists() {
		try {
			lists = await rpc.nuci.pkg.lists();
		} catch {
			lists = null; // older rpcd-mod-nuci: no hint, search as before
		}
	}

	const updateLists = () => runJob(() => rpc.nuci.pkg.update(), t('software.lists_updated'));

	async function loadInstalled() {
		try {
			installed = await rpc.nuci.pkg.listInstalled();
			error = '';
		} catch (e) {
			error = errorText(e);
		} finally {
			loading = false;
		}
	}

	/** Follow the job to its end; two callers do not mix up their results. */
	async function pollJob(): Promise<JobStatus> {
		let status = (job = await rpc.nuci.pkg.jobStatus());
		while (status.running) {
			await new Promise((r) => setTimeout(r, 1000));
			status = job = await rpc.nuci.pkg.jobStatus();
		}
		return status;
	}

	async function runJob(start: () => Promise<JobStatus>, done: string) {
		try {
			job = await start();
			const { rc } = await pollJob();
			if (rc === 0) toasts.success(done);
			else toasts.error(t('software.job_failed', { rc: rc ?? '?' }));
			await loadInstalled();
			await loadLists();
			if (results && query) await search();
		} catch (e) {
			toasts.error(errorText(e));
		}
	}

	async function search(e?: Event) {
		e?.preventDefault();
		if (query.trim().length < 2) return;
		searching = true;
		try {
			// Nothing to search without lists: download them first.
			if (listsState === 'missing' && canWrite && !busy) {
				job = await rpc.nuci.pkg.update();
				const { rc } = await pollJob();
				await loadLists();
				if (rc !== 0) {
					toasts.error(t('software.job_failed', { rc: rc ?? '?' }));
					return;
				}
			}
			results = await rpc.nuci.pkg.search(query.trim());
		} catch (err) {
			toasts.error(errorText(err));
		} finally {
			searching = false;
		}
	}

	function ask(action: 'add' | 'del' | 'upgrade', packages: string[]) {
		confirm = { action, packages };
		confirmOpen = true;
	}

	function go() {
		if (!confirm) return;
		const { action, packages } = confirm;
		confirmOpen = false;
		const list = packages.join(', ');
		if (action === 'del')
			void runJob(
				() => rpc.nuci.pkg.del(packages),
				t('software.removed', { packages: list }),
			);
		else
			void runJob(
				() => rpc.nuci.pkg.add(packages, action === 'upgrade'),
				t('software.installed_ok', { packages: list }),
			);
	}

	onMount(() => {
		void loadInstalled();
		void loadLists();
		void pollJob().catch(() => {});
	});

	const tabs = $derived([
		{
			id: 'installed',
			label: t('software.tab.installed', {
				count: loading ? '…' : installed.packages.length,
			}),
		},
		{ id: 'available', label: t('software.tab.available') },
		{
			id: 'updates',
			label: t('software.tab.updates', {
				count: loading ? '…' : installed.upgradable.length,
			}),
		},
	]);

	const columns = $derived([
		{ key: 'name', label: t('software.col.name'), sortable: true },
		{ key: 'version', label: t('software.col.version') },
		{ key: 'description', label: t('software.col.description') },
		...(canWrite ? [{ key: 'actions', label: '', align: 'right' as const }] : []),
	]);
</script>

{#snippet updateButton(testid?: string)}
	<Button icon={RefreshCw} disabled={busy} onclick={updateLists} {testid}
		>{t('software.update_lists')}</Button
	>
{/snippet}

<Page title={t('software.title')} description={t('software.description')}>
	{#snippet actions()}
		{#if canWrite}{@render updateButton('pkg-update')}{/if}
	{/snippet}

	{#if job && (job.running || job.log)}
		<Section
			title={job.running ? t('software.job_running') : t('software.job_last')}
			description={job.command}
			testid="pkg-job"
		>
			{#snippet actions()}
				<span aria-live="polite">
					{#if !job?.running}
						<Badge kind={job?.rc === 0 ? 'success' : 'error'}
							>{job?.rc === 0
								? t('software.ok')
								: t('software.failed', { rc: job?.rc ?? '?' })}</Badge
						>
					{/if}
				</span>
			{/snippet}
			{#if job.running && !job.log}<Loading />
			{:else}<Output
					text={job.log ?? ''}
					label={t('software.log')}
					testid="pkg-job-log"
				/>{/if}
		</Section>
	{/if}

	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if listsState === 'missing' || listsState === 'stale'}
		<Alert testid="pkg-lists-{listsState}">
			{listsState === 'missing'
				? t(canWrite ? 'software.lists_missing' : 'software.lists_missing_ro')
				: t('software.lists_stale', { age: formatDuration(listsAge) })}
		</Alert>
	{/if}

	<Tabs {tabs} bind:active={tab}>
		{#snippet children(active)}
			<Section>
				{#if active === 'available'}
					<form class="flex flex-col gap-3" onsubmit={search} role="search">
						<Fields>
							<TextField
								type="search"
								label={t('software.search_placeholder')}
								description={t('software.search_hint')}
								bind:value={query}
								testid="pkg-search"
							/>
						</Fields>
						<div>
							<Button
								type="submit"
								icon={Search}
								busy={searching}
								disabled={query.trim().length < 2}>{t('software.search')}</Button
							>
						</div>
					</form>
					{#if results}
						<DataTable
							testid="pkg-results"
							rows={results}
							rowKey={(p) => p.name}
							empty={t('software.no_results')}
							{columns}
						>
							{#snippet cell(p, col)}
								{#if col.key !== 'actions'}{@render packageCell(p, col.key)}
								{:else if installedNames.has(p.name)}
									<Badge>{t('software.is_installed')}</Badge>
								{:else}
									<Button
										size="xs"
										icon={Download}
										disabled={busy}
										label={t('software.install_pkg', { name: p.name })}
										onclick={() => ask('add', [p.name])}
										>{t('software.install')}</Button
									>
								{/if}
							{/snippet}
						</DataTable>
					{/if}
				{:else if loading}
					<Loading />
				{:else if active === 'installed'}
					<DataTable
						testid="pkg-installed"
						rows={installed.packages}
						rowKey={(p) => p.name}
						filter
						sortKey="name"
						columns={[
							...columns.slice(0, 2),
							{
								key: 'installed_size',
								label: t('software.col.size'),
								align: 'right',
								sortable: true,
							},
							...columns.slice(2),
						]}
					>
						{#snippet cell(p, col)}
							{#if col.key !== 'actions'}{@render packageCell(p, col.key)}
							{:else}
								<Button
									kind="ghost-danger"
									size="xs"
									icon={Trash2}
									disabled={busy}
									label={t('software.remove_pkg', { name: p.name })}
									onclick={() => ask('del', [p.name])}
								/>
							{/if}
						{/snippet}
					</DataTable>
				{:else if updates.length}
					{#if canWrite}
						<div>
							<Button
								kind="primary"
								icon={ArrowUp}
								disabled={busy}
								onclick={() => ask('upgrade', installed.upgradable)}
								>{t('software.upgrade_all')}</Button
							>
						</div>
					{/if}
					<DataTable testid="pkg-updates" rows={updates} rowKey={(p) => p.name} {columns}>
						{#snippet cell(p, col)}
							{#if col.key !== 'actions'}{@render packageCell(p, col.key)}
							{:else}
								<Button
									size="xs"
									icon={ArrowUp}
									disabled={busy}
									label={t('software.upgrade_pkg', { name: p.name })}
									onclick={() => ask('upgrade', [p.name])}
									>{t('software.upgrade')}</Button
								>
							{/if}
						{/snippet}
					</DataTable>
				{:else}
					<p class="text-base-content/70 text-sm">
						{t(
							listsState === 'missing'
								? 'software.updates_unknown'
								: 'software.no_updates',
						)}
					</p>
				{/if}
			</Section>
		{/snippet}
	</Tabs>
</Page>

{#snippet packageCell(p: PackageInfo, key: string)}
	{#if key === 'installed_size'}{formatBytes(p.installed_size)}
	{:else if key === 'description'}<span class="text-xs @min-[43rem]:line-clamp-2"
			>{p.description ?? ''}</span
		>
	{:else if key === 'version'}<span class="font-mono text-xs">{p.version}</span>
	{:else}<span class="font-medium">{p.name}</span>{/if}
{/snippet}

<Modal bind:open={confirmOpen} title={t('software.confirm_title')} testid="pkg-confirm">
	{#if confirm}
		<p>{t(`software.confirm_${confirm.action}`, { packages: confirm.packages.join(', ') })}</p>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirmOpen = false)}>{t('ui.cancel')}</Button>
		<Button
			kind={confirm?.action === 'del' ? 'danger' : 'primary'}
			onclick={go}
			testid="pkg-confirm-go">{t('software.proceed')}</Button
		>
	{/snippet}
</Modal>
