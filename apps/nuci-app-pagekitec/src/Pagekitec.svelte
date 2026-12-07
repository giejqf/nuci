<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, poll, Section, TextField, toasts, Toggle } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { pagekitecApi, type Action, type Status } from './api';
	import { kitenameOk, wsPortOk } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(pagekitecApi(host));
	const writable = $derived(host.uci.canWrite('pagekitec'));
	const canRun = $derived(host.hasAccess('nuci-app-pagekitec', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('pagekitec'));
	const cfgId = $derived(uci.sections('pagekitec', 'pagekitec')[0]?.['.name'] ?? 'pagekitec');

	const kiteValidator = (v: string) => (kitenameOk(v) ? null : t('pagekitec.err_kitename'));
	const wsValidator = (v: string) => (wsPortOk(v) ? null : t('pagekitec.err_ws_port'));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		void host.uci.load('pagekitec').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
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
</script>

<Section title={t('pagekitec.nav')} description={t('pagekitec.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('pagekitec.read_only')}</p>{/if}
	{#if st && !st.installed}
		<p role="alert" class="text-warning">{t('pagekitec.not_installed')}</p>
	{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="pagekitec-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="pagekitec-running"
				>{st.running ? t('pagekitec.running') : t('pagekitec.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="pagekitec-boot"
				>{st.enabled ? t('pagekitec.boot_on') : t('pagekitec.boot_off')}</span
			>
			{#if st.runtime}
				<span class="badge badge-outline" data-testid="pagekitec-runtime">
					{t('pagekitec.runtime_badge', {
						status: st.runtime.status_text || String(st.runtime.status_code ?? ''),
						kites: st.runtime.live_kites,
						frontends: st.runtime.live_frontends,
					})}
				</span>
			{/if}
		</div>
		{#if canRun}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="pagekitec-{action}">{t(`pagekitec.${action}`)}</button
					>
				{/each}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={refresh}
					data-testid="pagekitec-refresh">{t('pagekitec.refresh')}</button
				>
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('pagekitec.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

{#if loaded}
	<Section title={t('pagekitec.settings_title')}>
		<div class="grid gap-4 md:grid-cols-2">
			<TextField
				uci="pagekitec.{cfgId}.kitename"
				label={t('pagekitec.kitename')}
				description={t('pagekitec.kitename_help')}
				placeholder="router.pagekite.me"
				validate={kiteValidator}
				testid="pagekitec-kitename"
			/>
			<TextField
				uci="pagekitec.{cfgId}.kitesecret"
				label={t('pagekitec.kitesecret')}
				description={t('pagekitec.kitesecret_help')}
				type="password"
				testid="pagekitec-kitesecret"
			/>
			<TextField
				uci="pagekitec.{cfgId}.simple_ws"
				label={t('pagekitec.simple_ws')}
				description={t('pagekitec.simple_ws_help')}
				placeholder="8083"
				validate={wsValidator}
				testid="pagekitec-simple-ws"
			/>
		</div>
		<div class="mt-4 grid gap-3 md:grid-cols-3">
			<Toggle
				uci="pagekitec.{cfgId}.static"
				label={t('pagekitec.static')}
				description={t('pagekitec.static_help')}
				default={false}
				testid="pagekitec-static"
			/>
			<Toggle
				uci="pagekitec.{cfgId}.simple_http"
				label={t('pagekitec.simple_http')}
				description={t('pagekitec.simple_http_help')}
				default={false}
				testid="pagekitec-simple-http"
			/>
			<Toggle
				uci="pagekitec.{cfgId}.simple_ssh"
				label={t('pagekitec.simple_ssh')}
				description={t('pagekitec.simple_ssh_help')}
				default={false}
				testid="pagekitec-simple-ssh"
			/>
		</div>
	</Section>
{/if}
