<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → AdGuard Home: service state and the options its init script reads (uci adguardhome). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DynamicList,
		Fields,
		Form,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		ServiceControls,
		Stat,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { ExternalLink, Eye, Pencil } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { adguardhomeApi, type Status } from './api';
	import { account, configFile, directory } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(adguardhomeApi(host));

	let status = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');

	const canEdit = $derived(host.uci.canWrite('adguardhome'));
	const text = (option: string) => String(uci.get('adguardhome', 'config', option) ?? '');
	// Its own web interface has the filters, clients and DNS settings.
	const webUrl = $derived(
		status?.running && status.web_port
			? `http://${location.hostname}:${status.web_port}/`
			: undefined,
	);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		host.uci.load('adguardhome').catch((e) => (loadError = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		if (action === 'reload') return;
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	// The init script changes the ownership of the directories named here, so
	// the values are checked together in a dialog before any of them is staged.
	const OPTIONS = [
		'config_file',
		'work_dir',
		'user',
		'group',
		'verbose',
		'gc',
		'maxprocs',
		'memlimit',
	] as const;
	const LISTS = ['jail_mount', 'jail_mount_rw'] as const;
	let open = $state(false);
	let form = $state<{ reveal(): boolean }>();
	let draft = $state<Record<(typeof OPTIONS)[number], string>>(blank());
	let mounts = $state<Record<(typeof LISTS)[number], string[]>>({
		jail_mount: [],
		jail_mount_rw: [],
	});

	function blank() {
		return Object.fromEntries(OPTIONS.map((o) => [o, ''])) as Record<
			(typeof OPTIONS)[number],
			string
		>;
	}
	function list(option: string): string[] {
		const v = uci.get('adguardhome', 'config', option);
		return Array.isArray(v) ? [...v] : v ? [v] : [];
	}
	function edit() {
		draft = blank();
		for (const o of OPTIONS) draft[o] = text(o);
		for (const l of LISTS) mounts[l] = list(l);
		open = true;
	}
	function done() {
		if (!form?.reveal()) return;
		for (const o of OPTIONS)
			if (draft[o] !== text(o)) uci.set('adguardhome', 'config', o, draft[o] || null);
		for (const l of LISTS)
			if (JSON.stringify(mounts[l]) !== JSON.stringify(list(l)))
				uci.set('adguardhome', 'config', l, mounts[l].length ? [...mounts[l]] : null);
		open = false;
	}
	const optional = (check: (v: string) => string | null) => (v: string) =>
		v === '' ? null : check(v);
</script>

{#if !canEdit}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{loadError || error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('adguardhome.help')}>
	{#if status}
		<ServiceControls
			testid="agh"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-adguardhome', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if webUrl}
			{#if !status.configured}
				<Alert testid="agh-setup">{t('adguardhome.setup')}</Alert>
			{/if}
			<div>
				<Button
					kind={status.configured ? 'default' : 'primary'}
					icon={ExternalLink}
					href={webUrl}
					external
					testid="agh-web"
					>{t(status.configured ? 'adguardhome.open' : 'adguardhome.open_setup')}</Button
				>
			</div>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('adguardhome')}
	<Section title={t('adguardhome.settings')}>
		<dl>
			<Stat
				label={t('adguardhome.config_file')}
				value={text('config_file') || '—'}
				testid="agh-config"
			/>
			<Stat label={t('adguardhome.work_dir')} value={text('work_dir') || '—'} />
			<Stat
				label={t('adguardhome.account')}
				value={text('user') === text('group')
					? text('user') || '—'
					: `${text('user') || '—'}:${text('group') || '—'}`}
			/>
		</dl>
		<div>
			<Button
				icon={canEdit ? Pencil : Eye}
				disabled={canEdit && uci.busy}
				onclick={edit}
				testid="agh-edit">{t(canEdit ? 'adguardhome.edit' : 'adguardhome.view')}</Button
			>
		</div>
	</Section>
{/if}

<Modal bind:open title={t('adguardhome.settings')} testid="agh-modal">
	{#if open}
		<Form bind:this={form} onsubmit={done}>
			<Fields>
				<TextField
					label={t('adguardhome.config_file')}
					bind:value={draft.config_file}
					validate={configFile}
					readonly={!canEdit}
					testid="agh-config-input"
				/>
				<TextField
					label={t('adguardhome.work_dir')}
					bind:value={draft.work_dir}
					validate={directory}
					readonly={!canEdit}
				/>
				<TextField
					label={t('adguardhome.user')}
					bind:value={draft.user}
					validate={account}
					readonly={!canEdit}
				/>
				<TextField
					label={t('adguardhome.group')}
					bind:value={draft.group}
					validate={account}
					readonly={!canEdit}
				/>
				<TextField
					label={t('adguardhome.gc')}
					description={t('adguardhome.gc_help')}
					bind:value={draft.gc}
					validate={optional(validators.integer(0, 100000))}
					readonly={!canEdit}
				/>
				<TextField
					label={t('adguardhome.maxprocs')}
					description={t('adguardhome.maxprocs_help')}
					bind:value={draft.maxprocs}
					validate={optional(validators.integer(0, 1024))}
					readonly={!canEdit}
					testid="agh-maxprocs"
				/>
				<TextField
					label={t('adguardhome.memlimit')}
					description={t('adguardhome.memlimit_help')}
					bind:value={draft.memlimit}
					validate={optional(validators.integer(0, 1099511627776))}
					readonly={!canEdit}
				/>
				<Toggle
					label={t('adguardhome.verbose')}
					checked={draft.verbose === '1'}
					onchange={(v) => (draft.verbose = v ? '1' : '0')}
					readonly={!canEdit}
					testid="agh-verbose"
				/>
				<DynamicList
					label={t('adguardhome.mounts')}
					bind:values={mounts.jail_mount}
					validate={directory}
					readonly={!canEdit}
				/>
				<DynamicList
					label={t('adguardhome.mounts_rw')}
					bind:values={mounts.jail_mount_rw}
					validate={directory}
					readonly={!canEdit}
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		{#if canEdit}
			<Button kind="ghost" onclick={() => (open = false)} testid="agh-cancel"
				>{t('ui.cancel')}</Button
			>
			<Button kind="primary" onclick={done} testid="agh-done">{t('ui.done')}</Button>
		{:else}
			<Button onclick={() => (open = false)} testid="agh-cancel">{t('ui.close')}</Button>
		{/if}
	{/snippet}
</Modal>
