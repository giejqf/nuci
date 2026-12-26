<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → NextDNS: the DNS over HTTPS client of nextdns.io. -->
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
		type LogLine,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { nextdnsApi, type Status } from './api';
	import {
		cacheSize,
		forwarder,
		listen,
		logLines,
		profileId,
		profileRule,
		ttl,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(nextdnsApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-nextdns', 'write'));

	let status = $state<Status | null>(null);
	let log = $state<LogLine[] | null>(null);
	let busy = $state(false);
	let error = $state('');
	let tab = $state('settings');

	const main = $derived(uci.sections('nextdns', 'nextdns')[0]?.['.name'] ?? 'main');
	const at = $derived(`nextdns.${main}`);
	const loaded = $derived(uci.isLoaded('nextdns'));
	const off = $derived(loaded && uci.getBase('nextdns', main, 'enabled') === '0');
	const standalone = $derived(uci.get('nextdns', main, 'setup_router') === '0');
	const cached = $derived(!/^0*$/.test(String(uci.get('nextdns', main, 'cache_size') ?? '')));

	const failed = (e: unknown) => (error = String((e as Error).message ?? e));

	async function refresh() {
		try {
			status = await api.status();
			if (tab === 'log') log = logLines((await api.log()).lines);
			error = '';
		} catch (e) {
			failed(e);
		}
	}

	onMount(() => {
		host.uci.load('nextdns').catch(failed);
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (tab === 'log')
			api.log()
				.then((r) => (log = logLines(r.lines)))
				.catch(failed);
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

{#if !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('nextdns.help')}>
	{#if status}
		<ServiceControls
			testid="nextdns"
			running={status.running}
			enabled={status.enabled}
			{canControl}
			busy={busy || uci.busy || !!status.job.running}
			blocked={off}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('nextdns.pid', { pid: status.pid })}</Badge>{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
	{#if loaded}
		<Toggle
			label={t('nextdns.enabled')}
			description={t('nextdns.enabled_help')}
			uci="{at}.enabled"
			default={true}
			testid="nextdns-enabled"
		/>
	{/if}
</Section>

{#if loaded}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'settings', label: t('nextdns.tab_settings') },
			{ id: 'log', label: t('nextdns.tab_log') },
		]}
	>
		{#if tab === 'settings'}
			<Section title={t('nextdns.profiles')} description={t('nextdns.profiles_help')}>
				<Fields>
					<TextField
						label={t('nextdns.config_id')}
						description={t('nextdns.config_id_help')}
						uci="{at}.config"
						validate={profileId}
						placeholder="abcdef"
						testid="nextdns-config"
					/>
					<div>
						<DynamicList
							label={t('nextdns.profile')}
							description={t('nextdns.profile_help')}
							uci="{at}.profile"
							validate={profileRule}
							placeholder="192.168.10.0/24=abcdef"
							testid="nextdns-profile"
						/>
					</div>
					<Toggle
						label={t('nextdns.report_client_info')}
						description={t('nextdns.report_client_info_help')}
						uci="{at}.report_client_info"
						default={true}
						testid="nextdns-report-client"
					/>
				</Fields>
			</Section>
			<Section title={t('nextdns.router')}>
				<Fields>
					<Toggle
						label={t('nextdns.setup_router')}
						description={t('nextdns.setup_router_help')}
						uci="{at}.setup_router"
						default={true}
						testid="nextdns-setup-router"
					/>
					{#if standalone}
						<TextField
							label={t('nextdns.listen')}
							description={t('nextdns.listen_help')}
							uci="{at}.listen"
							validate={listen}
							placeholder="192.168.1.1:5353"
							testid="nextdns-listen"
						/>
					{/if}
					<Toggle
						label={t('nextdns.use_hosts')}
						description={t('nextdns.use_hosts_help')}
						uci="{at}.use_hosts"
						default={true}
					/>
					<Toggle
						label={t('nextdns.bogus_priv')}
						description={t('nextdns.bogus_priv_help')}
						uci="{at}.bogus_priv"
						default={true}
					/>
					<Toggle
						label={t('nextdns.detect_captive_portals')}
						description={t('nextdns.detect_captive_portals_help')}
						uci="{at}.detect_captive_portals"
					/>
					<Toggle
						label={t('nextdns.log_queries')}
						description={t('nextdns.log_queries_help')}
						uci="{at}.log_queries"
						testid="nextdns-log-queries"
					/>
					<div>
						<DynamicList
							label={t('nextdns.forwarder')}
							description={t('nextdns.forwarder_help')}
							uci="{at}.forwarder"
							validate={forwarder}
							placeholder="corp.example=10.0.2.2"
							testid="nextdns-forwarder"
						/>
					</div>
				</Fields>
			</Section>
			<Section title={t('nextdns.cache')}>
				<Fields>
					<TextField
						label={t('nextdns.cache_size')}
						description={t('nextdns.cache_size_help')}
						uci="{at}.cache_size"
						validate={cacheSize}
						placeholder="0"
						testid="nextdns-cache-size"
					/>
					{#if cached}
						<TextField
							label={t('nextdns.max_ttl')}
							description={t('nextdns.max_ttl_help')}
							uci="{at}.max_ttl"
							validate={ttl}
							placeholder="5s"
							testid="nextdns-max-ttl"
						/>
					{/if}
				</Fields>
			</Section>
		{:else}
			<Section title={t('nextdns.tab_log')} description={t('nextdns.log_help')}>
				{#if log}
					<LogView lines={log} filename="nextdns.log" testid="nextdns-log" />
				{:else if !error}
					<Loading />
				{/if}
			</Section>
		{/if}
	</Tabs>
{/if}
