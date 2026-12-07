<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, poll, Section, toasts } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { omcproxyApi, type Action, type Status } from './api';
	import { downlinksOk, networkOk, parseDownlinks, scopeOk } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(omcproxyApi(host));
	const writable = $derived(host.uci.canWrite('omcproxy'));
	const canRun = $derived(host.hasAccess('nuci-app-omcproxy', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);

	let newScope = $state('global');
	let newUplink = $state('wan');
	let newDownlink = $state('lan');
	let formErr = $state('');

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('omcproxy'));
	const proxies = $derived(uci.sections('omcproxy', 'proxy'));

	const networkOptions = $derived.by(() => {
		const list: string[] = [];
		for (const n of st?.networks ?? ['wan', 'wan6', 'lan']) {
			if (!list.includes(n)) list.push(n);
		}
		return list;
	});

	const scopeLabels: Record<string, string> = {
		'': 'omcproxy.scope_default',
		global: 'omcproxy.scope_global',
		organization: 'omcproxy.scope_organization',
		site: 'omcproxy.scope_site',
		admin: 'omcproxy.scope_admin',
		realm: 'omcproxy.scope_realm',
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
		void host.uci.load('omcproxy').catch((e: unknown) => {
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

	function addProxy() {
		const scope = newScope.trim();
		const uplink = newUplink.trim();
		const downlinks = parseDownlinks(newDownlink);
		if (!scopeOk(scope)) {
			formErr = t('omcproxy.err_scope');
			return;
		}
		if (!networkOk(uplink)) {
			formErr = t('omcproxy.err_uplink');
			return;
		}
		if (!downlinksOk(downlinks, uplink)) {
			formErr = t('omcproxy.err_downlink');
			return;
		}
		formErr = '';
		const values: Record<string, string | string[]> = {
			uplink,
			downlink: downlinks,
		};
		if (scope) values.scope = scope;
		uci.add('omcproxy', 'proxy', undefined, values);
	}

	function formatDownlink(v: unknown): string {
		if (Array.isArray(v)) return v.join(', ');
		return String(v ?? '');
	}

	function scopeText(v: unknown): string {
		const key = String(v ?? '');
		const i18nKey = scopeLabels[key];
		return i18nKey ? t(i18nKey) : key;
	}
</script>

<Section title={t('omcproxy.nav')} description={t('omcproxy.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('omcproxy.read_only')}</p>{/if}
	{#if st && !st.installed}
		<p role="alert" class="text-warning">{t('omcproxy.not_installed')}</p>
	{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="omcproxy-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="omcproxy-running"
				>{st.running ? t('omcproxy.running') : t('omcproxy.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="omcproxy-boot"
				>{st.enabled ? t('omcproxy.boot_on') : t('omcproxy.boot_off')}</span
			>
		</div>
		{#if canRun}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="omcproxy-{action}">{t(`omcproxy.${action}`)}</button
					>
				{/each}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={refresh}
					data-testid="omcproxy-refresh">{t('omcproxy.refresh')}</button
				>
			</div>
		{/if}
		{#if st.active_proxies.length > 0}
			<div class="mt-3" data-testid="omcproxy-active">
				<span class="text-sm font-medium">{t('omcproxy.active_title')}:</span>
				<div class="mt-1 flex flex-wrap gap-1.5">
					{#each st.active_proxies as rule, idx (idx)}
						<span class="badge badge-outline font-mono text-xs">{rule}</span>
					{/each}
				</div>
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('omcproxy.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

{#if loaded}
	<Section title={t('omcproxy.instances_title')}>
		{#if proxies.length === 0}
			<p class="text-sm">{t('omcproxy.instances_empty')}</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="table table-sm" data-testid="omcproxy-table">
					<thead>
						<tr>
							<th>{t('omcproxy.scope')}</th>
							<th>{t('omcproxy.uplink')}</th>
							<th>{t('omcproxy.downlink')}</th>
							{#if writable}<th class="w-24">{t('omcproxy.actions')}</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each proxies as sec (sec['.name'])}
							<tr>
								<td>{scopeText(sec.scope)}</td>
								<td class="font-mono">{sec.uplink ?? ''}</td>
								<td class="font-mono">{formatDownlink(sec.downlink)}</td>
								{#if writable}
									<td>
										<button
											type="button"
											class="btn btn-xs btn-error btn-outline"
											onclick={() => uci.remove('omcproxy', sec['.name'])}
											data-testid="omcproxy-del-{sec['.name']}"
											>{t('omcproxy.remove')}</button
										>
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
		{#if writable}
			<div class="mt-3 flex flex-wrap items-end gap-2">
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="omcproxy-scope"
						>{t('omcproxy.scope')}</label
					>
					<select
						id="omcproxy-scope"
						class="select select-bordered select-sm"
						bind:value={newScope}
						data-testid="omcproxy-scope"
					>
						<option value="">{t('omcproxy.scope_default')}</option>
						<option value="global">{t('omcproxy.scope_global')}</option>
						<option value="organization">{t('omcproxy.scope_organization')}</option>
						<option value="site">{t('omcproxy.scope_site')}</option>
						<option value="admin">{t('omcproxy.scope_admin')}</option>
						<option value="realm">{t('omcproxy.scope_realm')}</option>
					</select>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="omcproxy-uplink"
						>{t('omcproxy.uplink')}</label
					>
					<select
						id="omcproxy-uplink"
						class="select select-bordered select-sm font-mono"
						bind:value={newUplink}
						data-testid="omcproxy-uplink"
					>
						{#each networkOptions as net (net)}
							<option value={net}>{net}</option>
						{/each}
					</select>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="omcproxy-downlink"
						>{t('omcproxy.downlink')}</label
					>
					<input
						id="omcproxy-downlink"
						class="input input-bordered input-sm font-mono"
						bind:value={newDownlink}
						placeholder="lan"
						data-testid="omcproxy-downlink"
					/>
				</div>
				<button
					type="button"
					class="btn btn-sm btn-primary"
					onclick={addProxy}
					data-testid="omcproxy-add">{t('omcproxy.add')}</button
				>
			</div>
			{#if formErr}<p role="alert" class="text-error mt-1 text-sm">{formErr}</p>{/if}
		{/if}
	</Section>
{/if}
