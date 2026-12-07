<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Form,
		getNuciContext,
		Modal,
		poll,
		Section,
		Stat,
		TextField,
		Toggle,
		Select,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { openlistApi, type Action, type Status, type Log } from './api';
	import { groups, webUrl } from './settings';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(openlistApi(host));
	let st = $state<Status | null>(null),
		logs = $state<Log | null>(null);
	let error = $state(''),
		loadError = $state(''),
		busy = $state(false),
		open = $state(false),
		showLog = $state(false);
	let draft = $state<Record<string, string>>({});
	let form = $state<{ reveal(): boolean }>();
	const canEdit = $derived(host.uci.canWrite('openlist'));
	const canRun = $derived(host.hasAccess('nuci-app-openlist', 'write'));
	const working = $derived(busy || uci.busy || !!st?.job.running);
	// Use committed values so an unapplied port edit never points to a dead listener.
	let link = $state<string | null>(null);
	async function refresh() {
		try {
			st = await api.status();
			link = webUrl(
				window.location.hostname,
				st.listener.http,
				st.listener.https,
				st.listener.force_https,
			);
			if (showLog) logs = await api.log();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('openlist').catch((e: unknown) => {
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
			groups
				.flatMap((g) => g.fields)
				.map((f) => [f.key, String(uci.get('openlist', 'config', f.key) ?? '')]),
		);
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		if (!form?.reveal()) return;
		for (const g of groups)
			for (const f of g.fields) {
				const v = draft[f.key] ?? '';
				if (v !== String(uci.get('openlist', 'config', f.key) ?? ''))
					uci.set('openlist', 'config', f.key, v || null);
			}
		open = false;
	}
</script>

<Section title={t('openlist.nav')} description={t('openlist.help')}>
	{#if st?.running && link}<a
			class="btn btn-sm"
			href={link}
			target="_blank"
			rel="noopener noreferrer"
			data-testid="ol-web">{t('openlist.open_web')}</a
		>{/if}
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('openlist.read_only')}</p>{/if}
	{#if st}
		<dl>
			<Stat
				label={t('openlist.state')}
				value={st.running ? t('openlist.running') : t('openlist.stopped')}
				testid="ol-state"
			/><Stat
				label={t('openlist.boot')}
				value={st.enabled ? t('openlist.on') : t('openlist.off')}
				testid="ol-boot"
			/>
		</dl>
		{#if canRun}<div class="flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(a as Action)}
						data-testid="ol-{a}">{t(`openlist.${a}`)}</button
					>{/each}
			</div>{/if}
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('openlist.failed', { code: st.job.rc })}
			</p>{/if}
	{/if}
</Section>
{#if uci.isLoaded('openlist')}
	<Section title={t('openlist.settings')}>
		<p>{t('openlist.credentials')}</p>
		<dl>
			<Stat
				label={t('openlist.listen_addr')}
				value={String(uci.get('openlist', 'config', 'listen_addr') ?? '')}
				testid="ol-address"
			/><Stat
				label={t('openlist.listen_http_port')}
				value={String(uci.get('openlist', 'config', 'listen_http_port') ?? '')}
				testid="ol-port"
			/>
		</dl>
		<button
			type="button"
			class="btn btn-sm"
			disabled={working}
			onclick={edit}
			data-testid="ol-edit">{canEdit ? t('openlist.edit') : t('openlist.view')}</button
		>
	</Section>
{/if}
<Section title={t('openlist.log')}>
	<button
		type="button"
		class="btn btn-sm"
		onclick={() => {
			showLog = !showLog;
			if (showLog) void refresh();
		}}
		data-testid="ol-show-log"
		aria-expanded={showLog}>{showLog ? t('openlist.hide_log') : t('openlist.show_log')}</button
	>
	{#if showLog && logs}
		{#if logs.truncated}<p>{t('openlist.truncated')}</p>{/if}
		{#if !logs.exists}<p>{t('openlist.no_log')}</p>{:else if !logs.text}<p>
				{t('openlist.empty_log')}
			</p>{:else}<pre
				class="max-h-96 overflow-auto whitespace-pre-wrap break-all"
				data-testid="ol-log">{logs.text}</pre>{/if}
	{/if}
</Section>
<Modal bind:open title={t('openlist.settings')} testid="ol-modal">
	{#if open}
		<Form bind:this={form} onsubmit={done} class="grid gap-4">
			{#each groups as group (group.id)}
				<fieldset class="fieldset">
					<legend class="fieldset-legend">{t(`openlist.${group.id}`)}</legend>
					{#each group.fields as field (field.key)}
						{#if field.kind === 'toggle'}
							<Toggle
								label={t(`openlist.${field.key}`)}
								checked={draft[field.key] === '1'}
								onchange={(v) => {
									draft[field.key] = v ? '1' : '0';
								}}
								readonly={!canEdit}
								testid="ol-{field.key}"
							/>
						{:else if field.kind === 'database'}
							<Select
								label={t('openlist.db_type')}
								bind:value={draft[field.key]}
								options={['sqlite3', 'mysql', 'postgres'].map((value) => ({
									value,
									label: value,
								}))}
								readonly={!canEdit}
								testid="ol-{field.key}"
							/>
						{:else}
							<TextField
								label={t(`openlist.${field.key}`)}
								bind:value={draft[field.key]}
								type={field.kind === 'password' ? 'password' : 'text'}
								validate={field.validate}
								placeholder={field.placeholder}
								readonly={!canEdit}
								testid="ol-{field.key}"
							/>
						{/if}
					{/each}
				</fieldset>
			{/each}
		</Form>
	{/if}
	{#snippet actions()}
		<button
			type="button"
			class="btn btn-ghost"
			onclick={() => {
				open = false;
			}}
			data-testid="ol-cancel">{t('openlist.cancel')}</button
		>
		<button type="button" class="btn btn-primary" onclick={done} data-testid="ol-done"
			>{t('openlist.done')}</button
		>
	{/snippet}
</Modal>
