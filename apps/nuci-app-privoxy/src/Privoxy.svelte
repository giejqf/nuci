<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Privoxy: service, access, filter files, forwarding, connections and log. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		LogView,
		poll,
		Section,
		ServiceControls,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { privoxyApi, type LogResult, type Status } from './api';
	import { logLines } from './log';
	import {
		access,
		configDir,
		email,
		fileName,
		forward,
		forwardSocks,
		headers,
		listen,
		logDir,
		manual,
		url,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(privoxyApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-privoxy', 'write'));

	let status = $state<Status | null>(null);
	let log = $state<LogResult | null>(null);
	let error = $state('');
	let busy = $state(false);
	let tab = $state('access');

	const { all, hostname, integer, required } = validators;
	const seconds = integer(1, 999999);
	const CFG = 'privoxy.privoxy';
	const SOCKS = ['socks5', 'socks5t', 'socks4a', 'socks4'];
	/** Kinds of messages; each is a `debug_<number>` option. */
	const DEBUG = [1, 1024, 512, 4096, 8192, 2, 4, 8, 64, 65536, 128, 2048, 256, 32, 16, 32768];

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('privoxy').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (tab !== 'log') return;
		return poll(async () => {
			try {
				log = await api.log();
			} catch (e) {
				error = String((e as Error).message ?? e);
			}
		}, 3000);
	});

	async function run(action: ServiceAction) {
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

{#if !host.uci.canWrite('privoxy')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('privoxy.help')}>
	{#if status}
		<ServiceControls
			testid="privoxy"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('privoxy.pid', { pid: status.pid })}</Badge>{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('privoxy')}
	<Tabs
		bind:active={tab}
		tabs={['access', 'files', 'forward', 'connections', 'log'].map((id) => ({
			id,
			label: t(`privoxy.tab.${id}`),
		}))}
	>
		{#if tab === 'access'}{@render accessTab()}
		{:else if tab === 'files'}{@render filesTab()}
		{:else if tab === 'forward'}{@render forwardTab()}
		{:else if tab === 'connections'}{@render connectionsTab()}
		{:else}{@render logTab()}{/if}
	</Tabs>
{/if}

{#snippet flag(option: string, unset = false)}
	<Toggle label={t(`privoxy.${option}`)} uci="{CFG}.{option}" default={unset} />
{/snippet}

{#snippet accessTab()}
	<Section title={t('privoxy.tab.access')}>
		<Fields>
			<DynamicList
				label={t('privoxy.listen_address')}
				description={t('privoxy.listen_address_help')}
				uci="{CFG}.listen_address"
				validate={listen}
				placeholder="192.168.1.1:8118"
				testid="privoxy-listen"
			/>
			<DynamicList
				label={t('privoxy.permit_access')}
				description={t('privoxy.permit_access_help')}
				uci="{CFG}.permit_access"
				validate={access}
				placeholder="192.168.1.0/24"
				testid="privoxy-permit"
			/>
			<DynamicList
				label={t('privoxy.deny_access')}
				description={t('privoxy.deny_access_help')}
				uci="{CFG}.deny_access"
				validate={access}
				placeholder="192.168.1.64/26"
			/>
		</Fields>
	</Section>
	<Section title={t('privoxy.filtering')}>
		<Fields>
			{@render flag('toggle', true)}
			{@render flag('enforce_blocks')}
			<TextField
				label={t('privoxy.buffer_limit')}
				description={t('privoxy.buffer_limit_help')}
				uci="{CFG}.buffer_limit"
				placeholder="4096"
				validate={integer(1, 1048576)}
				testid="privoxy-buffer"
			/>
		</Fields>
	</Section>
	<Section title={t('privoxy.web')} description={t('privoxy.web_help')}>
		<Fields>
			{@render flag('enable_remote_toggle')}
			{@render flag('enable_edit_actions')}
			{@render flag('enable_remote_http_toggle')}
			{@render flag('allow_cgi_request_crunching')}
			<TextField
				label={t('privoxy.hostname')}
				uci="{CFG}.hostname"
				placeholder="router.lan"
				validate={hostname}
			/>
			<TextField
				label={t('privoxy.admin_address')}
				uci="{CFG}.admin_address"
				placeholder="admin@example.org"
				validate={email}
			/>
			<TextField
				label={t('privoxy.proxy_info_url')}
				uci="{CFG}.proxy_info_url"
				placeholder="https://example.org/proxy"
				validate={url}
			/>
			<TextField
				label={t('privoxy.user_manual')}
				uci="{CFG}.user_manual"
				placeholder="https://www.privoxy.org/user-manual/"
				validate={manual}
			/>
		</Fields>
	</Section>
{/snippet}

{#snippet filesTab()}
	<Section title={t('privoxy.rules')} description={t('privoxy.rules_help')}>
		<Fields>
			<DynamicList
				label={t('privoxy.actionsfile')}
				uci="{CFG}.actionsfile"
				validate={fileName}
				placeholder="user.action"
			/>
			<DynamicList
				label={t('privoxy.filterfile')}
				uci="{CFG}.filterfile"
				validate={fileName}
				placeholder="user.filter"
			/>
			<TextField
				label={t('privoxy.trustfile')}
				description={t('privoxy.trustfile_help')}
				uci="{CFG}.trustfile"
				placeholder="user.trust"
				validate={fileName}
			/>
			<TextField
				label={t('privoxy.trust_info_url')}
				uci="{CFG}.trust_info_url"
				placeholder="https://example.org/trust"
				validate={url}
			/>
		</Fields>
	</Section>
	<Section title={t('privoxy.places')}>
		<Fields>
			<TextField
				label={t('privoxy.confdir')}
				description={t('privoxy.confdir_help')}
				uci="{CFG}.confdir"
				placeholder="/etc/privoxy"
				validate={all(required, configDir)}
			/>
			<TextField
				label={t('privoxy.templdir')}
				uci="{CFG}.templdir"
				placeholder="/etc/privoxy/templates"
				validate={configDir}
			/>
			<TextField
				label={t('privoxy.logdir')}
				uci="{CFG}.logdir"
				placeholder="/var/log"
				validate={all(required, logDir)}
			/>
			<TextField
				label={t('privoxy.logfile')}
				uci="{CFG}.logfile"
				placeholder="privoxy.log"
				validate={all(required, fileName)}
			/>
		</Fields>
	</Section>
{/snippet}

{#snippet forwardTab()}
	<Section title={t('privoxy.tab.forward')} description={t('privoxy.forward_help')}>
		<Fields>
			<DynamicList
				label={t('privoxy.forward')}
				description={t('privoxy.forward_syntax')}
				uci="{CFG}.forward"
				validate={forward}
				placeholder="/ proxy.example:3128"
			/>
			{#each SOCKS as kind (kind)}
				<DynamicList
					label={t(`privoxy.forward_${kind}`)}
					description={t('privoxy.forward_socks_syntax')}
					uci="{CFG}.forward_{kind}"
					validate={forwardSocks}
					placeholder="/ 127.0.0.1:9050 ."
				/>
			{/each}
			<TextField
				label={t('privoxy.forwarded_connect_retries')}
				uci="{CFG}.forwarded_connect_retries"
				placeholder="0"
				validate={integer(0, 100)}
			/>
			{@render flag('enable_proxy_authentication_forwarding')}
		</Fields>
	</Section>
{/snippet}

{#snippet connectionsTab()}
	<Section title={t('privoxy.tab.connections')}>
		<Fields>
			<TextField
				label={t('privoxy.max_client_connections')}
				uci="{CFG}.max_client_connections"
				placeholder="128"
				validate={integer(1, 999999)}
			/>
			<TextField
				label={t('privoxy.socket_timeout')}
				uci="{CFG}.socket_timeout"
				placeholder="300"
				validate={seconds}
			/>
			<TextField
				label={t('privoxy.keep_alive_timeout')}
				uci="{CFG}.keep_alive_timeout"
				placeholder="300"
				validate={integer(0, 999999)}
			/>
			<TextField
				label={t('privoxy.default_server_timeout')}
				uci="{CFG}.default_server_timeout"
				validate={seconds}
			/>
			{@render flag('connection_sharing')}
			{@render flag('tolerate_pipelining')}
			{@render flag('accept_intercepted_requests')}
			{@render flag('split_large_forms')}
			{@render flag('handle_as_empty_doc_returns_ok')}
			{@render flag('single_threaded')}
			<TextField
				label={t('privoxy.client_header_order')}
				uci="{CFG}.client_header_order"
				placeholder="Host User-Agent Accept"
				validate={headers}
			/>
		</Fields>
	</Section>
{/snippet}

{#snippet logTab()}
	<Section title={t('privoxy.tab.log')}>
		{#if status && !status.log_file}
			<Alert kind="warning">{t('privoxy.log_elsewhere')}</Alert>
		{:else if log}
			<LogView lines={logLines(log.lines)} filename="privoxy.log" testid="privoxy-log" />
		{:else if !error}
			<Loading />
		{/if}
	</Section>
	<Section title={t('privoxy.log_what')} description={t('privoxy.log_what_help')}>
		<Fields columns={3}>
			{#each DEBUG as bit (bit)}
				<Toggle label={t(`privoxy.debug.${bit}`)} uci="{CFG}.debug_{bit}" />
			{/each}
		</Fields>
	</Section>
{/snippet}
