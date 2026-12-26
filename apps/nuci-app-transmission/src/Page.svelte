<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Transmission: service state and the settings the stock init
	script writes into settings.json (uci transmission). The daemon reads them
	only when it starts, so the page offers a restart after an apply.
-->
<script lang="ts">
	import { ExternalLink } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		Fields,
		getNuciContext,
		Loading,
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
		type Validator,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { getStatus, runService, type TransmissionStatus } from './api';
	import { count, directory, ratio, text, url, webPath, whitelist } from './transmission';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	let status = $state<TransmissionStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	const canControl = $derived(host.hasAccess('nuci-app-transmission', 'write'));
	const id = $derived(uci.sections('transmission', 'transmission')[0]?.['.name']);
	const at = $derived(`transmission.${id}`);

	const get = (option: string) => String((id && uci.get('transmission', id, option)) ?? '');
	const isOn = (option: string, unset: boolean) => {
		const v = get(option);
		return v === '' ? unset : v === 'true' || v === '1';
	};
	// Transmission's defaults: remote control on, password off, whitelist on.
	const openToAll = $derived(
		isOn('rpc_enabled', true) &&
			!isOn('rpc_authentication_required', false) &&
			!isOn('rpc_whitelist_enabled', true),
	);

	async function refresh() {
		try {
			status = await getStatus(host);
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('transmission').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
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

{#snippet flag(option: string, label: string, unset = false, description?: string)}
	<Toggle
		{label}
		{description}
		uci="{at}.{option}"
		on="true"
		off="false"
		default={unset}
		testid="transmission-{option}"
	/>
{/snippet}

{#snippet input(
	option: string,
	label: string,
	placeholder: string,
	validate: Validator,
	description?: string,
)}
	<TextField
		{label}
		{description}
		{placeholder}
		{validate}
		uci="{at}.{option}"
		testid="transmission-{option}"
	/>
{/snippet}

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if !host.uci.canWrite('transmission')}<Alert>{t('ui.readonly')}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.transmission.subtitle')}>
	{#if status}
		<ServiceControls
			testid="transmission"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			blocked={!status.active}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>PID {status.pid}</Badge>{/if}
			{/snippet}
			{#if status.running && status.web_installed && isOn('rpc_enabled', true)}
				<Button
					icon={ExternalLink}
					href="http://{window.location.hostname}:{status.rpc_port}"
					external
					testid="transmission-open">{t('app.transmission.open_web')}</Button
				>
			{/if}
		</ServiceControls>
		{#if status.running && status.restart_needed}
			<Alert kind="warning" testid="transmission-restart-needed">
				{t('app.transmission.restart_needed')}
			</Alert>
		{:else if status.installed && !status.active}
			<Alert testid="transmission-off">{t('app.transmission.off')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if id}
	<Tabs
		tabs={[
			{ id: 'general', label: t('app.transmission.tab_general') },
			{ id: 'speed', label: t('app.transmission.tab_speed') },
			{ id: 'peers', label: t('app.transmission.tab_peers') },
			{ id: 'web', label: t('app.transmission.tab_web') },
		]}
	>
		{#snippet children(tab)}
			{#if tab === 'general'}
				{@render general()}
			{:else if tab === 'speed'}
				{@render speed()}
			{:else if tab === 'peers'}
				{@render peers()}
			{:else}
				{@render web()}
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet general()}
	<Section title={t('app.transmission.daemon')}>
		<Fields>
			<Toggle
				label={t('app.transmission.enabled')}
				uci="{at}.enabled"
				testid="transmission-enabled"
			/>
			{@render input(
				'config_dir',
				t('app.transmission.config_dir'),
				'/var/etc/transmission',
				directory,
				t('app.transmission.config_dir_help'),
			)}
			{@render input('user', t('app.transmission.user'), 'root', text)}
			{@render input('group', t('app.transmission.group'), 'root', text)}
		</Fields>
	</Section>
	<Section title={t('app.transmission.folders')}>
		<Fields>
			{@render input(
				'download_dir',
				t('app.transmission.download_dir'),
				'/var/etc/transmission',
				directory,
				t('app.transmission.download_dir_help'),
			)}
			<Select
				label={t('app.transmission.preallocation')}
				uci="{at}.preallocation"
				options={[
					{ value: '0', label: t('app.transmission.prealloc_off') },
					{ value: '1', label: t('app.transmission.prealloc_fast') },
					{ value: '2', label: t('app.transmission.prealloc_full') },
				]}
				placeholder={t('app.transmission.prealloc_fast')}
				description={t('app.transmission.preallocation_help')}
			/>
			{@render flag('incomplete_dir_enabled', t('app.transmission.incomplete_enabled'))}
			{@render input(
				'incomplete_dir',
				t('app.transmission.incomplete_dir'),
				'/var/etc/transmission',
				directory,
			)}
			{@render flag('watch_dir_enabled', t('app.transmission.watch_enabled'))}
			{@render input(
				'watch_dir',
				t('app.transmission.watch_dir'),
				'/var/etc/transmission',
				directory,
			)}
		</Fields>
	</Section>
	<Section title={t('app.transmission.files')}>
		<Fields>
			{@render flag('start_added_torrents', t('app.transmission.start_added'), true)}
			{@render flag('trash_original_torrent_files', t('app.transmission.trash_original'))}
			{@render flag('rename_partial_files', t('app.transmission.rename_partial'), true)}
			{@render input(
				'umask',
				t('app.transmission.umask'),
				'18',
				validators.integer(0, 511),
				t('app.transmission.umask_help'),
			)}
		</Fields>
	</Section>
{/snippet}

{#snippet speed()}
	<Section title={t('app.transmission.limits')} description={t('app.transmission.limits_help')}>
		<Fields>
			{@render flag('speed_limit_down_enabled', t('app.transmission.down_enabled'))}
			{@render input('speed_limit_down', t('app.transmission.down'), '100', count)}
			{@render flag('speed_limit_up_enabled', t('app.transmission.up_enabled'))}
			{@render input('speed_limit_up', t('app.transmission.up'), '100', count)}
		</Fields>
	</Section>
	<Section title={t('app.transmission.alt')} description={t('app.transmission.alt_help')}>
		<Fields>
			{@render input('alt_speed_down', t('app.transmission.down'), '50', count)}
			{@render input('alt_speed_up', t('app.transmission.up'), '50', count)}
			{@render flag('alt_speed_enabled', t('app.transmission.alt_enabled'))}
		</Fields>
	</Section>
	<Section title={t('app.transmission.queue')}>
		<Fields>
			{@render flag('download_queue_enabled', t('app.transmission.down_queue_enabled'), true)}
			{@render input('download_queue_size', t('app.transmission.down_queue'), '5', count)}
			{@render flag('seed_queue_enabled', t('app.transmission.seed_queue_enabled'))}
			{@render input('seed_queue_size', t('app.transmission.seed_queue'), '10', count)}
			{@render flag('queue_stalled_enabled', t('app.transmission.stalled_enabled'), true)}
			{@render input('queue_stalled_minutes', t('app.transmission.stalled'), '30', count)}
		</Fields>
	</Section>
	<Section title={t('app.transmission.seeding')}>
		<Fields>
			{@render flag('ratio_limit_enabled', t('app.transmission.ratio_enabled'))}
			{@render input('ratio_limit', t('app.transmission.ratio'), '2', ratio)}
			{@render flag('idle_seeding_limit_enabled', t('app.transmission.idle_enabled'))}
			{@render input('idle_seeding_limit', t('app.transmission.idle'), '30', count)}
			{@render input('upload_slots_per_torrent', t('app.transmission.slots'), '8', count)}
		</Fields>
	</Section>
{/snippet}

{#snippet peers()}
	<Section title={t('app.transmission.connections')}>
		<Fields>
			{@render input('peer_port', t('app.transmission.peer_port'), '51413', validators.port)}
			<Select
				label={t('app.transmission.encryption')}
				uci="{at}.encryption"
				options={[
					{ value: '0', label: t('app.transmission.encryption_plain') },
					{ value: '1', label: t('app.transmission.encryption_prefer') },
					{ value: '2', label: t('app.transmission.encryption_require') },
				]}
				placeholder={t('app.transmission.encryption_prefer')}
			/>
			{@render flag('peer_port_random_on_start', t('app.transmission.peer_random'))}
			{@render flag('port_forwarding_enabled', t('app.transmission.forwarding'), true)}
			{@render input('peer_limit_global', t('app.transmission.peers_global'), '200', count)}
			{@render input(
				'peer_limit_per_torrent',
				t('app.transmission.peers_torrent'),
				'50',
				count,
			)}
		</Fields>
	</Section>
	<Section title={t('app.transmission.finding')}>
		<Fields>
			{@render flag('dht_enabled', t('app.transmission.dht'), true)}
			{@render flag('pex_enabled', t('app.transmission.pex'), true)}
			{@render flag('lpd_enabled', t('app.transmission.lpd'), true)}
			{@render flag('utp_enabled', t('app.transmission.utp'), true)}
		</Fields>
	</Section>
	<Section title={t('app.transmission.blocklist')}>
		<Fields>
			{@render flag('blocklist_enabled', t('app.transmission.blocklist_enabled'))}
			{@render input(
				'blocklist_url',
				t('app.transmission.blocklist_url'),
				'https://example.com/blocklist',
				url,
			)}
		</Fields>
	</Section>
{/snippet}

{#snippet web()}
	{#if openToAll}
		<Alert kind="warning" testid="transmission-open-to-all"
			>{t('app.transmission.open_to_all')}</Alert
		>
	{/if}
	<Section title={t('app.transmission.rpc')} description={t('app.transmission.rpc_help')}>
		<Fields>
			{@render flag('rpc_enabled', t('app.transmission.rpc_enabled'), true)}
			{@render input('rpc_port', t('app.transmission.rpc_port'), '9091', validators.port)}
			{@render input(
				'rpc_bind_address',
				t('app.transmission.rpc_bind'),
				'0.0.0.0',
				validators.ipaddr,
				t('app.transmission.rpc_bind_help'),
			)}
			{@render input(
				'rpc_url',
				t('app.transmission.rpc_url'),
				'/transmission/',
				webPath,
				t('app.transmission.rpc_url_help'),
			)}
			{@render input(
				'web_home',
				t('app.transmission.web_home'),
				'/usr/share/transmission/public_html',
				directory,
				t('app.transmission.web_home_help'),
			)}
		</Fields>
	</Section>
	<Section title={t('app.transmission.access')}>
		{@render flag('rpc_authentication_required', t('app.transmission.auth'))}
		<Fields>
			{@render input('rpc_username', t('app.transmission.username'), '', text)}
			<TextField
				label={t('app.transmission.password')}
				uci="{at}.rpc_password"
				type="password"
				autocomplete="new-password"
				validate={text}
				testid="transmission-rpc_password"
			/>
		</Fields>
		<Fields>
			{@render flag('rpc_whitelist_enabled', t('app.transmission.ip_enabled'), true)}
			{@render input(
				'rpc_whitelist',
				t('app.transmission.ip'),
				'127.0.0.1,192.168.1.*',
				whitelist,
				t('app.transmission.list_help'),
			)}
			{@render flag('rpc_host_whitelist_enabled', t('app.transmission.host_enabled'), true)}
			{@render input(
				'rpc_host_whitelist',
				t('app.transmission.host'),
				'router.lan',
				whitelist,
				t('app.transmission.list_help'),
			)}
		</Fields>
	</Section>
{/snippet}
