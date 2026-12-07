<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		getNuciContext,
		poll,
		Section,
		Select,
		TextField,
		Toggle,
		toasts,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { frpsApi, type Action, type Status } from './api';
	import { allowPorts } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(frpsApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-frps', 'write'));
	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');
	const working = $derived(busy || uci.busy || !!st?.job.running);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('frps').catch((e: unknown) => {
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
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('frps.nav')} description={t('frps.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if !host.uci.canWrite('frps')}<p>{t('frps.read_only')}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if st}
		<div class="flex flex-wrap gap-2">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="frps-running"
				>{st.running ? t('frps.running') : t('frps.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="frps-boot"
				>{st.enabled ? t('frps.boot_on') : t('frps.boot_off')}</span
			>
		</div>
		{#if canRun}
			<div class="flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="frps-{action}">{t(`frps.${action}`)}</button
					>
				{/each}
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error">{t('frps.job_failed', { code: st.job.rc })}</p>
		{/if}
	{:else if !error}
		<span class="loading loading-spinner" role="status" aria-label={t('frps.loading')}></span>
	{/if}
</Section>

{#if uci.isLoaded('frps') && uci.getSection('frps', 'common')}
	<Section title={t('frps.listener')}>
		<TextField
			label={t('frps.bind_addr')}
			uci="frps.common.bind_addr"
			validate={validators.ipaddr}
			placeholder="0.0.0.0"
			testid="frps-address"
		/>
		<TextField
			label={t('frps.bind_port')}
			uci="frps.common.bind_port"
			validate={validators.all(validators.required, validators.port)}
			placeholder="7000"
			testid="frps-port"
		/>
		<TextField
			label={t('frps.token')}
			uci="frps.common.token"
			type="password"
			autocomplete="new-password"
			description={t('frps.token_help')}
			testid="frps-token"
		/>
		<Toggle label={t('frps.tls_force')} uci="frps.common.tls_only" on="true" off="false" />
		<TextField
			label={t('frps.kcp_port')}
			uci="frps.common.kcp_bind_port"
			validate={validators.integer(0, 65535)}
		/>
		<TextField
			label={t('frps.quic_port')}
			uci="frps.common.quic_bind_port"
			validate={validators.integer(0, 65535)}
		/>
		<TextField
			label={t('frps.proxy_addr')}
			uci="frps.common.proxy_bind_addr"
			validate={validators.ipaddr}
		/>
		<TextField
			label={t('frps.allow_ports')}
			uci="frps.common.allow_ports"
			validate={allowPorts}
			description={t('frps.allow_ports_help')}
			testid="frps-allow-ports"
		/>
		<TextField
			label={t('frps.max_ports')}
			uci="frps.common.max_ports_per_client"
			validate={validators.integer(0, 65535)}
		/>
	</Section>
	<Section title={t('frps.http')}>
		<TextField
			label={t('frps.http_port')}
			uci="frps.common.vhost_http_port"
			validate={validators.integer(0, 65535)}
		/>
		<TextField
			label={t('frps.https_port')}
			uci="frps.common.vhost_https_port"
			validate={validators.integer(0, 65535)}
		/>
		<TextField
			label={t('frps.subdomain')}
			uci="frps.common.subdomain_host"
			validate={validators.hostname}
		/>
	</Section>
	<Section title={t('frps.dashboard')} description={t('frps.dashboard_help')}>
		<TextField
			label={t('frps.dashboard_addr')}
			uci="frps.common.dashboard_addr"
			validate={validators.ipaddr}
			placeholder="0.0.0.0"
		/>
		<TextField
			label={t('frps.dashboard_port')}
			uci="frps.common.dashboard_port"
			validate={validators.integer(0, 65535)}
		/>
		<TextField label={t('frps.dashboard_user')} uci="frps.common.dashboard_user" />
		<TextField
			label={t('frps.dashboard_pwd')}
			uci="frps.common.dashboard_pwd"
			type="password"
			autocomplete="new-password"
		/>
	</Section>
	<Section title={t('frps.transport')}>
		<Toggle
			label={t('frps.tcp_mux')}
			uci="frps.common.tcp_mux"
			on="true"
			off="false"
			default={true}
		/>
		<TextField
			label={t('frps.max_pool')}
			uci="frps.common.max_pool_count"
			validate={validators.integer(0, 65535)}
		/>
		<TextField
			label={t('frps.heartbeat')}
			uci="frps.common.heartbeat_timeout"
			validate={validators.integer(1, 86400)}
		/>
		<Select
			label={t('frps.log_level')}
			uci="frps.common.log_level"
			options={['trace', 'debug', 'info', 'warn', 'error'].map((value) => ({
				value,
				label: value,
			}))}
			placeholder="info"
		/>
	</Section>
{/if}
