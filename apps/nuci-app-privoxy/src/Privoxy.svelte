<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		getNuciContext,
		poll,
		Section,
		Tabs,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { privoxyApi, type Action, type LogResult, type Status } from './api';
	import {
		aclRuleOk,
		dirPathOk,
		emailOk,
		filenameOk,
		forwardRuleOk,
		listenAddrOk,
		uintRangeOk,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(privoxyApi(host));
	const writable = $derived(host.uci.canWrite('privoxy'));
	const canRun = $derived(host.hasAccess('nuci-app-privoxy', 'write'));

	let st = $state<Status | null>(null);
	let logData = $state<LogResult | null>(null);
	let error = $state('');
	let loadError = $state('');
	let logError = $state('');
	let busy = $state(false);
	let logBusy = $state(false);
	let tab = $state('access');

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('privoxy'));
	const cfgId = $derived(uci.sections('privoxy', 'privoxy')[0]?.['.name'] ?? 'privoxy');

	const debugBits = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 32768, 65536];

	const reqDirValidator = (v: string) => (dirPathOk(v, false) ? null : t('privoxy.err_dir'));
	const optDirValidator = (v: string) => (dirPathOk(v, true) ? null : t('privoxy.err_dir'));
	const reqFileValidator = (v: string) => (filenameOk(v, false) ? null : t('privoxy.err_file'));
	const optFileValidator = (v: string) => (filenameOk(v, true) ? null : t('privoxy.err_file'));
	const listenValidator = (v: string) => (listenAddrOk(v) ? null : t('privoxy.err_listen'));
	const aclValidator = (v: string) => (aclRuleOk(v) ? null : t('privoxy.err_acl'));
	const bufValidator = (v: string) => (uintRangeOk(v, 1, 4096) ? null : t('privoxy.err_range'));
	const sockValidator = (v: string) => (uintRangeOk(v, 1, 300) ? null : t('privoxy.err_range'));
	const compValidator = (v: string) => (uintRangeOk(v, 1, 9) ? null : t('privoxy.err_range'));
	const uintValidator = (v: string) =>
		uintRangeOk(v, 0, 999999) ? null : t('privoxy.err_range');
	const emailValidator = (v: string) => (emailOk(v) ? null : t('privoxy.err_email'));
	const fwdValidator = (v: string) => (forwardRuleOk(v) ? null : t('privoxy.err_forward'));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	async function refreshLog() {
		logBusy = true;
		try {
			logData = await api.log();
			logError = '';
		} catch (e) {
			logError = String((e as Error).message ?? e);
		} finally {
			logBusy = false;
		}
	}

	onMount(() => {
		void host.uci.load('privoxy').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (tab === 'logs' && logData === null && !logBusy) void refreshLog();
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

<Section title={t('privoxy.nav')} description={t('privoxy.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('privoxy.read_only')}</p>{/if}
	{#if st && !st.installed}
		<p role="alert" class="text-warning">{t('privoxy.not_installed')}</p>
	{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="privoxy-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="privoxy-running"
				>{st.running ? t('privoxy.running') : t('privoxy.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="privoxy-boot"
				>{st.enabled ? t('privoxy.boot_on') : t('privoxy.boot_off')}</span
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
						data-testid="privoxy-{action}">{t(`privoxy.${action}`)}</button
					>
				{/each}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={refresh}
					data-testid="privoxy-refresh">{t('privoxy.refresh')}</button
				>
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('privoxy.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

{#if loaded}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'access', label: t('privoxy.tab_access') },
			{ id: 'files', label: t('privoxy.tab_files') },
			{ id: 'forward', label: t('privoxy.tab_forward') },
			{ id: 'misc', label: t('privoxy.tab_misc') },
			{ id: 'logs', label: t('privoxy.tab_logs') },
		]}
	>
		{#if tab === 'access'}
			<Section title={t('privoxy.tab_access')}>
				<DynamicList
					uci="privoxy.{cfgId}.listen_address"
					label={t('privoxy.listen_address')}
					description={t('privoxy.listen_help')}
					validate={listenValidator}
					placeholder="127.0.0.1:8118"
					testid="privoxy-listen"
				/>
				<DynamicList
					uci="privoxy.{cfgId}.permit_access"
					label={t('privoxy.permit_access')}
					validate={aclValidator}
					placeholder="192.168.1.0/24"
					testid="privoxy-permit"
				/>
				<DynamicList
					uci="privoxy.{cfgId}.deny_access"
					label={t('privoxy.deny_access')}
					validate={aclValidator}
					placeholder="10.0.0.0/8"
				/>
				<div class="mt-4 grid gap-4 md:grid-cols-2">
					<TextField
						uci="privoxy.{cfgId}.buffer_limit"
						label={t('privoxy.buffer_limit')}
						placeholder="4096"
						validate={bufValidator}
						testid="privoxy-buffer"
					/>
					<Toggle
						uci="privoxy.{cfgId}.toggle"
						label={t('privoxy.toggle')}
						default={true}
						testid="privoxy-toggle"
					/>
					<Toggle
						uci="privoxy.{cfgId}.enable_remote_toggle"
						label={t('privoxy.enable_remote_toggle')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.enable_remote_http_toggle"
						label={t('privoxy.enable_remote_http_toggle')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.enable_edit_actions"
						label={t('privoxy.enable_edit_actions')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.enforce_blocks"
						label={t('privoxy.enforce_blocks')}
						default={false}
					/>
				</div>
			</Section>
		{:else if tab === 'files'}
			<Section title={t('privoxy.tab_files')}>
				<div class="grid gap-4 md:grid-cols-2">
					<TextField
						uci="privoxy.{cfgId}.confdir"
						label={t('privoxy.confdir')}
						placeholder="/etc/privoxy"
						validate={reqDirValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.templdir"
						label={t('privoxy.templdir')}
						placeholder="/etc/privoxy/templates"
						validate={optDirValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.temporary_directory"
						label={t('privoxy.temporary_directory')}
						placeholder="/tmp"
						validate={optDirValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.logdir"
						label={t('privoxy.logdir')}
						placeholder="/var/log"
						validate={reqDirValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.logfile"
						label={t('privoxy.logfile')}
						placeholder="privoxy.log"
						validate={reqFileValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.trustfile"
						label={t('privoxy.trustfile')}
						placeholder="user.trust"
						validate={optFileValidator}
					/>
					<TextField uci="privoxy.{cfgId}.hostname" label={t('privoxy.hostname')} />
					<TextField
						uci="privoxy.{cfgId}.admin_address"
						label={t('privoxy.admin_address')}
						validate={emailValidator}
					/>
					<TextField uci="privoxy.{cfgId}.user_manual" label={t('privoxy.user_manual')} />
					<TextField
						uci="privoxy.{cfgId}.proxy_info_url"
						label={t('privoxy.proxy_info_url')}
					/>
					<TextField
						uci="privoxy.{cfgId}.trust_info_url"
						label={t('privoxy.trust_info_url')}
					/>
				</div>
				<div class="mt-4">
					<DynamicList
						uci="privoxy.{cfgId}.actionsfile"
						label={t('privoxy.actionsfile')}
						validate={reqFileValidator}
						placeholder="default.action"
					/>
					<DynamicList
						uci="privoxy.{cfgId}.filterfile"
						label={t('privoxy.filterfile')}
						validate={reqFileValidator}
						placeholder="default.filter"
					/>
				</div>
			</Section>
		{:else if tab === 'forward'}
			<Section title={t('privoxy.tab_forward')}>
				<Toggle
					uci="privoxy.{cfgId}.enable_proxy_authentication_forwarding"
					label={t('privoxy.enable_proxy_auth_fwd')}
					default={false}
				/>
				<DynamicList
					uci="privoxy.{cfgId}.forward"
					label={t('privoxy.forward')}
					validate={fwdValidator}
					placeholder="/ 127.0.0.1:8080"
				/>
				<DynamicList
					uci="privoxy.{cfgId}.forward_socks4"
					label={t('privoxy.forward_socks4')}
					validate={fwdValidator}
					placeholder="/ 127.0.0.1:9050 ."
				/>
				<DynamicList
					uci="privoxy.{cfgId}.forward_socks4a"
					label={t('privoxy.forward_socks4a')}
					validate={fwdValidator}
					placeholder="/ 127.0.0.1:9050 ."
				/>
				<DynamicList
					uci="privoxy.{cfgId}.forward_socks5"
					label={t('privoxy.forward_socks5')}
					validate={fwdValidator}
					placeholder="/ 127.0.0.1:9050 ."
				/>
				<DynamicList
					uci="privoxy.{cfgId}.forward_socks5t"
					label={t('privoxy.forward_socks5t')}
					validate={fwdValidator}
					placeholder="/ 127.0.0.1:9050 ."
				/>
			</Section>
		{:else if tab === 'misc'}
			<Section title={t('privoxy.tab_misc')}>
				<div class="grid gap-4 md:grid-cols-2">
					<Toggle
						uci="privoxy.{cfgId}.accept_intercepted_requests"
						label={t('privoxy.accept_intercepted')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.allow_cgi_request_crunching"
						label={t('privoxy.allow_cgi_crunching')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.split_large_forms"
						label={t('privoxy.split_large_forms')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.tolerate_pipelining"
						label={t('privoxy.tolerate_pipelining')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.connection_sharing"
						label={t('privoxy.connection_sharing')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.handle_as_empty_doc_returns_ok"
						label={t('privoxy.empty_doc_ok')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.enable_compression"
						label={t('privoxy.enable_compression')}
						default={false}
					/>
					<Toggle
						uci="privoxy.{cfgId}.single_threaded"
						label={t('privoxy.single_threaded')}
						default={false}
					/>
					<TextField
						uci="privoxy.{cfgId}.keep_alive_timeout"
						label={t('privoxy.keep_alive_timeout')}
						placeholder="300"
						validate={uintValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.default_server_timeout"
						label={t('privoxy.default_server_timeout')}
						validate={uintValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.socket_timeout"
						label={t('privoxy.socket_timeout')}
						placeholder="300"
						validate={sockValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.max_client_connections"
						label={t('privoxy.max_client_connections')}
						placeholder="128"
						validate={uintValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.compression_level"
						label={t('privoxy.compression_level')}
						placeholder="1"
						validate={compValidator}
					/>
					<TextField
						uci="privoxy.{cfgId}.client_header_order"
						label={t('privoxy.client_header_order')}
					/>
				</div>
				<h3 class="mt-6 mb-2 font-semibold">{t('privoxy.debug_title')}</h3>
				<div class="grid gap-2 sm:grid-cols-2 md:grid-cols-4">
					{#each debugBits as bit (bit)}
						<Toggle
							uci="privoxy.{cfgId}.debug_{bit}"
							label={t('privoxy.debug_flag', { bit })}
							default={false}
						/>
					{/each}
				</div>
			</Section>
		{:else if tab === 'logs'}
			<Section title={t('privoxy.tab_logs')}>
				<div class="mb-3">
					<button
						type="button"
						class="btn btn-sm"
						disabled={logBusy}
						onclick={refreshLog}
						data-testid="privoxy-log-refresh">{t('privoxy.refresh')}</button
					>
				</div>
				{#if logError}<p role="alert" class="text-error text-sm">{logError}</p>{/if}
				{#if logData}
					{#if logData.truncated}
						<p class="mb-2 text-xs">{t('privoxy.logs_truncated')}</p>
					{/if}
					{#if logData.lines.length === 0}
						<p class="text-sm" data-testid="privoxy-log-empty">
							{t('privoxy.logs_empty')}
						</p>
					{:else}
						<pre
							class="bg-base-200 max-h-96 overflow-auto rounded p-3 font-mono text-xs"
							data-testid="privoxy-log-output">{logData.lines.join('\n')}</pre>
					{/if}
				{/if}
			</Section>
		{/if}
	</Tabs>
{/if}
