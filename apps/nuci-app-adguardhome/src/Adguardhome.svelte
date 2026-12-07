<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		Form,
		getNuciContext,
		Modal,
		poll,
		Section,
		Stat,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { adguardhomeApi, type Action, type Status } from './api';
	import { directory, configFile } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(adguardhomeApi(host));
	let st = $state<Status | null>(null);
	let busy = $state(false),
		error = $state(''),
		loadError = $state(''),
		open = $state(false);
	let draft = $state<Record<string, string>>({});
	let mounts = $state<string[]>([]),
		writableMounts = $state<string[]>([]);
	let form = $state<{ reveal(): boolean }>();
	const canRun = $derived(host.hasAccess('nuci-app-adguardhome', 'write'));
	const canEdit = $derived(host.uci.canWrite('adguardhome'));
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const keys = [
		'config_file',
		'work_dir',
		'user',
		'group',
		'verbose',
		'gc',
		'maxprocs',
		'memlimit',
	];
	const list = (name: string) => {
		const v = uci.get('adguardhome', 'config', name);
		return Array.isArray(v) ? [...v] : v ? [v] : [];
	};
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('adguardhome').catch((e: unknown) => {
			loadError = String(e);
		});
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
	function edit() {
		draft = Object.fromEntries(
			keys.map((k) => [k, String(uci.get('adguardhome', 'config', k) ?? '')]),
		);
		mounts = list('jail_mount');
		writableMounts = list('jail_mount_rw');
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		if (!form?.reveal()) return;
		for (const k of keys) {
			const value = draft[k] ?? '';
			if (value !== String(uci.get('adguardhome', 'config', k) ?? ''))
				uci.set('adguardhome', 'config', k, value || null);
		}
		for (const [k, values] of [
			['jail_mount', mounts],
			['jail_mount_rw', writableMounts],
		] as const)
			if (JSON.stringify(values) !== JSON.stringify(list(k)))
				uci.set('adguardhome', 'config', k, values.length ? [...values] : null);
		open = false;
	}
</script>

<Section title={t('adguardhome.nav')} description={t('adguardhome.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('adguardhome.read_only')}</p>{/if}
	{#if st}
		<dl>
			<Stat
				label={t('adguardhome.state')}
				value={st.running ? t('adguardhome.running') : t('adguardhome.stopped')}
				testid="agh-state"
			/><Stat
				label={t('adguardhome.boot')}
				value={st.enabled ? t('adguardhome.enabled') : t('adguardhome.disabled')}
				testid="agh-boot"
			/>
		</dl>
		{#if canRun}<div class="flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(a as Action)}
						data-testid="agh-{a}">{t(`adguardhome.${a}`)}</button
					>{/each}
			</div>{/if}
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('adguardhome.failed', { code: st.job.rc })}
			</p>{/if}
	{/if}
</Section>
{#if uci.isLoaded('adguardhome')}
	<Section title={t('adguardhome.settings')}>
		<dl>
			<Stat
				label={t('adguardhome.config_file')}
				value={String(uci.get('adguardhome', 'config', 'config_file') ?? '')}
				testid="agh-config"
			/><Stat
				label={t('adguardhome.work_dir')}
				value={String(uci.get('adguardhome', 'config', 'work_dir') ?? '')}
			/>
		</dl>
		<button
			type="button"
			class="btn btn-sm"
			disabled={working}
			onclick={edit}
			data-testid="agh-edit">{canEdit ? t('adguardhome.edit') : t('adguardhome.view')}</button
		>
	</Section>
{/if}
<Modal bind:open title={t('adguardhome.settings')} testid="agh-modal">
	{#if open}
		<Form bind:this={form} onsubmit={done} class="grid gap-3">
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
				validate={validators.required}
				readonly={!canEdit}
			/>
			<TextField
				label={t('adguardhome.group')}
				bind:value={draft.group}
				validate={validators.required}
				readonly={!canEdit}
			/>
			<Toggle
				label={t('adguardhome.verbose')}
				checked={draft.verbose === '1'}
				onchange={(v) => {
					draft.verbose = v ? '1' : '0';
				}}
				readonly={!canEdit}
				testid="agh-verbose"
			/>
			<TextField
				label={t('adguardhome.gc')}
				bind:value={draft.gc}
				validate={validators.integer(0, 100000)}
				readonly={!canEdit}
			/>
			<TextField
				label={t('adguardhome.maxprocs')}
				bind:value={draft.maxprocs}
				validate={validators.integer(0, 1024)}
				readonly={!canEdit}
				testid="agh-maxprocs"
			/>
			<TextField
				label={t('adguardhome.memlimit')}
				bind:value={draft.memlimit}
				validate={validators.integer(0, 1099511627776)}
				readonly={!canEdit}
			/>
			<DynamicList
				label={t('adguardhome.mounts')}
				bind:values={mounts}
				validate={directory}
				readonly={!canEdit}
			/>
			<DynamicList
				label={t('adguardhome.mounts_rw')}
				bind:values={writableMounts}
				validate={directory}
				readonly={!canEdit}
			/>
		</Form>
	{/if}
	{#snippet actions()}
		<button
			type="button"
			class="btn btn-ghost"
			onclick={() => {
				open = false;
			}}
			data-testid="agh-cancel">{t('adguardhome.cancel')}</button
		>
		<button type="button" class="btn btn-primary" onclick={done} data-testid="agh-done"
			>{t('adguardhome.done')}</button
		>
	{/snippet}
</Modal>
