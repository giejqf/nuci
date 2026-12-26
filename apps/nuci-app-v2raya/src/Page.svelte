<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → v2rayA: service state, uci v2raya.config and the daemon's own log file. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { ExternalLink } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		Fields,
		getNuciContext,
		Loading,
		LogView,
		poll,
		Section,
		Select,
		ServiceControls,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { getLog, getStatus, runService, type V2rayaStatus } from './api';
	import { absolutePath, DEFAULT_ADDRESS, listenAddress, parseLog, webUiUrl } from './v2raya';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const at = 'v2raya.config';

	let status = $state<V2rayaStatus | null>(null);
	let log = $state('');
	let tab = $state('settings');
	let busy = $state(false);
	let error = $state('');

	const loaded = $derived(uci.isLoaded('v2raya'));
	const writable = $derived(host.uci.canWrite('v2raya'));
	// The init script starts nothing while the option is off.
	const active = $derived(uci.getBase('v2raya', 'config', 'enabled') === '1');
	const webUi = $derived(
		webUiUrl(
			window.location.hostname,
			String(uci.getBase('v2raya', 'config', 'address') ?? DEFAULT_ADDRESS),
		),
	);
	const auto = $derived([
		{ value: 'auto', label: t('app.v2raya.opt_auto') },
		{ value: 'on', label: t('app.v2raya.opt_on') },
		{ value: 'off', label: t('app.v2raya.opt_off') },
	]);
	const levels = ['trace', 'debug', 'info', 'warn', 'error'].map((v) => ({ value: v, label: v }));

	async function refresh() {
		try {
			status = await getStatus(host);
			if (tab === 'log') log = (await getLog(host)).content;
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('v2raya').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});
	$effect(() => {
		if (tab === 'log') void refresh();
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await runService(host, action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

{#if loaded && !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.v2raya.subtitle')}>
	{#if status}
		<ServiceControls
			testid="v2raya"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-v2raya', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={loaded && !active}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#each status?.instances ?? [] as inst (inst.name)}
					{#if inst.pid}<Badge mono>{t('app.v2raya.pid', { pid: inst.pid })}</Badge>{/if}
				{/each}
			{/snippet}
			{#if status.running && loaded && webUi}
				<Button icon={ExternalLink} href={webUi} external testid="v2raya-webui-link"
					>{t('app.v2raya.open_ui')}</Button
				>
			{/if}
		</ServiceControls>
		{#if loaded && !active}
			<Alert testid="v2raya-off">{t('app.v2raya.off')}</Alert>
		{:else if status.running && loaded && !webUi}
			<Alert testid="v2raya-local">{t('app.v2raya.local_only')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded}
	<Tabs
		tabs={[
			{ id: 'settings', label: t('app.v2raya.tab_settings') },
			{ id: 'log', label: t('app.v2raya.tab_log') },
		]}
		bind:active={tab}
	>
		{#snippet children(id)}
			{#if id === 'settings'}
				<Section title={t('app.v2raya.sec_general')}>
					<Fields>
						<Toggle
							label={t('app.v2raya.enabled')}
							uci="{at}.enabled"
							testid="v2raya-enabled"
						/>
						<TextField
							label={t('app.v2raya.address')}
							uci="{at}.address"
							placeholder={DEFAULT_ADDRESS}
							description={t('app.v2raya.address_help')}
							validate={listenAddress}
							testid="v2raya-address"
						/>
						<Select
							label={t('app.v2raya.ipv6_support')}
							uci="{at}.ipv6_support"
							options={auto}
							placeholder={t('app.v2raya.opt_auto')}
						/>
						<Select
							label={t('app.v2raya.nftables_support')}
							uci="{at}.nftables_support"
							options={auto}
							placeholder={t('app.v2raya.opt_auto')}
						/>
						<Select
							label={t('app.v2raya.log_level')}
							uci="{at}.log_level"
							options={levels}
							placeholder="info"
						/>
						<TextField
							label={t('app.v2raya.log_max_days')}
							uci="{at}.log_max_days"
							placeholder="3"
							validate={validators.integer(0, 3650)}
						/>
					</Fields>
				</Section>
				<Section
					title={t('app.v2raya.sec_advanced')}
					description={t('app.v2raya.advanced_help')}
				>
					<Fields>
						<TextField
							label={t('app.v2raya.v2ray_bin')}
							uci="{at}.v2ray_bin"
							placeholder="/usr/bin/xray"
							validate={absolutePath}
						/>
						<TextField
							label={t('app.v2raya.v2ray_confdir')}
							uci="{at}.v2ray_confdir"
							validate={absolutePath}
						/>
						<TextField
							label={t('app.v2raya.transparent_hook')}
							uci="{at}.transparent_hook"
							description={t('app.v2raya.transparent_hook_help')}
							validate={absolutePath}
						/>
						<TextField
							label={t('app.v2raya.core_hook')}
							uci="{at}.core_hook"
							description={t('app.v2raya.core_hook_help')}
							validate={absolutePath}
						/>
						<TextField
							label={t('app.v2raya.plugin_manager')}
							uci="{at}.plugin_manager"
							description={t('app.v2raya.plugin_manager_help')}
							validate={absolutePath}
						/>
					</Fields>
				</Section>
			{:else}
				<Section title={t('app.v2raya.log_title')}>
					<LogView
						lines={parseLog(log)}
						filename="v2raya.log"
						testid="v2raya-log-output"
					/>
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}
