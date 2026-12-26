<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → RustDesk Server: hbbs (ID server) and hbbr (relay), uci rustdesk-server. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Copy, KeyRound } from '@lucide/svelte';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		Modal,
		Output,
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
	import { rustdeskApi, type RustdeskLog, type RustdeskStatus } from './api';
	import { key, network, ports, positive, server, url } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(rustdeskApi(host));

	let status = $state<RustdeskStatus | null>(null);
	let log = $state<RustdeskLog | null>(null);
	let error = $state('');
	/** The settings cannot be read, for example without their file. */
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state('hbbs');
	let confirming = $state(false);

	const writable = $derived(host.uci.canWrite('rustdesk-server'));
	const canControl = $derived(host.hasAccess('nuci-app-rustdesk-server', 'write'));
	const ready = $derived(uci.isLoaded('rustdesk-server'));
	const id = $derived(
		(ready && uci.sections('rustdesk-server', 'rustdesk-server')[0]?.['.name']) || '',
	);
	const working = $derived(busy || uci.busy || !!status?.job.running);
	const base = (option: string) =>
		String((id && uci.getBase('rustdesk-server', id, option)) || '');
	/** Applied settings: at least one of the two programs is on and installed. */
	const startable = $derived(
		(base('enabled') === '1' && !!status?.hbbs.exists) ||
			(base('enabled_relay') === '1' && !!status?.hbbr.exists),
	);
	const open = $derived(ports(base('server_port'), base('relay_port')));
	const daemons = $derived(
		status
			? (['hbbs', 'hbbr'] as const).map((name) => ({
					name,
					on: base(name === 'hbbs' ? 'enabled' : 'enabled_relay') === '1',
					...status![name],
				}))
			: [],
	);
	const levels = ['', 'error', 'warn', 'info', 'debug', 'trace'].map((value) => ({
		value,
		label: value || t('app.rustdesk.level_default'),
	}));
	// Only on HTTPS; elsewhere the key can be selected and copied by hand.
	const clipboard = globalThis.navigator?.clipboard;

	const message = (e: unknown) => String((e as Error)?.message ?? e);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('rustdesk-server').catch((e: unknown) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (tab !== 'log') return;
		return poll(async () => {
			try {
				log = await api.log();
			} catch (e) {
				error = message(e);
			}
		}, 5000);
	});

	async function act(fn: () => Promise<unknown>) {
		busy = true;
		try {
			await fn();
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction) => void act(() => api.service(action));

	function regenerate() {
		confirming = false;
		void act(() => api.regenerateKey());
	}

	async function copy(text: string) {
		try {
			await clipboard?.writeText(text);
			toasts.success(t('app.rustdesk.copied'));
		} catch (e) {
			toasts.error(message(e));
		}
	}
</script>

{#if !writable && !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.rustdesk.help')}>
	{#if status && ready}
		{#if !status.hbbs.exists || !status.hbbr.exists}
			<Alert kind="warning" testid="rustdesk-missing"
				>{t('app.rustdesk.missing', {
					files: daemons
						.filter((d) => !d.exists)
						.map((d) => `/usr/bin/${d.name}`)
						.join(', '),
				})}</Alert
			>
		{/if}
		{#if !daemons.some((d) => d.on)}
			<Alert testid="rustdesk-nothing-on">{t('app.rustdesk.nothing_on')}</Alert>
		{/if}
		<ServiceControls
			testid="rustdesk"
			running={status.hbbs.running || status.hbbr.running}
			enabled={status.enabled}
			{canControl}
			busy={working}
			blocked={!startable}
			rc={status.job.rc}
			onaction={run}
		/>
		<DataTable
			columns={[
				{ key: 'name', label: t('app.rustdesk.program') },
				{ key: 'state', label: t('app.rustdesk.state') },
				{ key: 'version', label: t('app.rustdesk.version') },
				{ key: 'pid', label: t('app.rustdesk.pid'), align: 'right' },
			]}
			rows={daemons}
			rowKey={(d) => d.name}
			rowTestid={(d) => `rustdesk-row-${d.name}`}
		>
			{#snippet cell(d, column)}
				{#if column.key === 'name'}{t(`app.rustdesk.${d.name}`)}
				{:else if column.key === 'state'}
					<Badge kind={d.running ? 'success' : d.exists ? 'neutral' : 'warning'}
						>{t(
							d.running
								? 'ui.service.running'
								: !d.exists
									? 'app.rustdesk.not_installed'
									: d.on
										? 'ui.service.stopped'
										: 'app.rustdesk.off',
						)}</Badge
					>
				{:else if column.key === 'version'}{d.version ?? '—'}
				{:else}{d.pid ?? '—'}{/if}
			{/snippet}
		</DataTable>
		<Alert testid="rustdesk-ports">{t('app.rustdesk.firewall', open)}</Alert>
	{:else if !error && !loadError}
		<Loading />
	{/if}
</Section>

{#if status}
	<Section title={t('app.rustdesk.key')} description={t('app.rustdesk.key_help')}>
		{#if status.key.public_key}
			<p class="font-mono text-sm break-all" data-testid="rustdesk-pubkey">
				{status.key.public_key}
			</p>
		{:else}
			<Alert testid="rustdesk-pubkey-missing">{t('app.rustdesk.key_missing')}</Alert>
		{/if}
		<div class="flex flex-wrap gap-2">
			{#if clipboard && status.key.public_key}
				<Button icon={Copy} onclick={() => copy(status!.key.public_key!)}
					>{t('app.rustdesk.copy')}</Button
				>
			{/if}
			{#if canControl && status.key.public_key}
				<Button
					icon={KeyRound}
					disabled={working}
					onclick={() => (confirming = true)}
					testid="rustdesk-regen-btn">{t('app.rustdesk.regenerate')}</Button
				>
			{/if}
		</div>
	</Section>
{/if}

<Tabs
	tabs={[
		{ id: 'hbbs', label: t('app.rustdesk.hbbs') },
		{ id: 'hbbr', label: t('app.rustdesk.hbbr') },
		{ id: 'log', label: t('app.rustdesk.log') },
	]}
	bind:active={tab}
>
	{#snippet children(active)}
		{#if active === 'log'}
			<Section title={t('app.rustdesk.log')}>
				{#if log}
					{#if log.truncated}<Alert>{t('app.rustdesk.log_truncated')}</Alert>{/if}
					<Output
						text={log.text}
						label={t('app.rustdesk.log')}
						empty={t('app.rustdesk.log_empty')}
						testid="rustdesk-logs-output"
					/>
				{:else}
					<Loading />
				{/if}
			</Section>
		{:else if !ready}
			{#if !loadError}<Loading />{/if}
		{:else if !id}
			<Alert kind="warning">
				{t('app.rustdesk.no_settings')}
				{#snippet actions()}
					{#if writable}
						<Button
							onclick={() =>
								uci.add('rustdesk-server', 'rustdesk-server', undefined, {
									enabled: '0',
									enabled_relay: '0',
								})}>{t('app.rustdesk.create')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{:else if active === 'hbbs'}
			{@const S = `rustdesk-server.${id}`}
			<Section title={t('app.rustdesk.hbbs')} description={t('app.rustdesk.hbbs_help')}>
				<Toggle
					label={t('app.rustdesk.enable_hbbs')}
					uci="{S}.enabled"
					testid="rustdesk-hbbs-enabled"
				/>
				<Fields>
					<TextField
						label={t('app.rustdesk.port')}
						description={t('app.rustdesk.port_help')}
						uci="{S}.server_port"
						placeholder="21116"
						validate={validators.integer(2, 65533)}
						testid="rustdesk-server-port"
					/>
					<TextField
						label={t('app.rustdesk.access_key')}
						description={t('app.rustdesk.access_key_help')}
						uci="{S}.server_key"
						validate={key}
						testid="rustdesk-server-key"
					/>
					<DynamicList
						label={t('app.rustdesk.relays')}
						description={t('app.rustdesk.relays_help')}
						uci="{S}.server_relay_servers"
						placeholder="relay.example.com:21117"
						validate={server}
						testid="rustdesk-relays"
					/>
					<DynamicList
						label={t('app.rustdesk.peers')}
						description={t('app.rustdesk.peers_help')}
						uci="{S}.server_rendezvous_servers"
						placeholder="id2.example.com"
						validate={server}
						testid="rustdesk-peers"
					/>
					<TextField
						label={t('app.rustdesk.network')}
						description={t('app.rustdesk.network_help')}
						uci="{S}.server_mask"
						placeholder="192.168.0.0/16"
						validate={network}
						testid="rustdesk-server-mask"
					/>
					<Toggle
						label={t('app.rustdesk.always_relay')}
						description={t('app.rustdesk.always_relay_help')}
						uci="{S}.server_env_always_use_relay"
					/>
				</Fields>
			</Section>
			<Section title={t('app.rustdesk.advanced')}>
				<Fields>
					<TextField
						label={t('app.rustdesk.software_url')}
						description={t('app.rustdesk.software_url_help')}
						uci="{S}.server_software_url"
						validate={url}
					/>
					<TextField
						label={t('app.rustdesk.serial')}
						description={t('app.rustdesk.serial_help')}
						uci="{S}.server_serial"
						placeholder="0"
						validate={validators.integer(0, 2147483647)}
					/>
					<TextField
						label={t('app.rustdesk.rmem')}
						description={t('app.rustdesk.rmem_help')}
						uci="{S}.server_rmem"
						placeholder="0"
						validate={validators.integer(0, 2147483647)}
					/>
					<Select
						label={t('app.rustdesk.level')}
						uci="{S}.server_env_rust_log"
						options={levels}
						testid="rustdesk-server-log"
					/>
				</Fields>
			</Section>
		{:else}
			{@const S = `rustdesk-server.${id}`}
			<Section title={t('app.rustdesk.hbbr')} description={t('app.rustdesk.hbbr_help')}>
				<Toggle
					label={t('app.rustdesk.enable_hbbr')}
					uci="{S}.enabled_relay"
					testid="rustdesk-hbbr-enabled"
				/>
				<Fields>
					<TextField
						label={t('app.rustdesk.port')}
						description={t('app.rustdesk.relay_port_help')}
						uci="{S}.relay_port"
						placeholder="21117"
						validate={validators.integer(1, 65533)}
						testid="rustdesk-relay-port"
					/>
					<TextField
						label={t('app.rustdesk.access_key')}
						description={t('app.rustdesk.access_key_help')}
						uci="{S}.relay_key"
						validate={key}
					/>
				</Fields>
			</Section>
			<Section title={t('app.rustdesk.limits')} description={t('app.rustdesk.limits_help')}>
				<Fields columns={3}>
					{#each ['total_bandwidth', 'single_bandwidth', 'limit_speed'] as option (option)}
						<TextField
							label={t(`app.rustdesk.${option}`)}
							description={option === 'limit_speed'
								? t('app.rustdesk.limit_speed_help')
								: undefined}
							uci="{S}.relay_env_{option}"
							validate={positive}
							testid="rustdesk-{option}"
						/>
					{/each}
				</Fields>
				<Fields>
					<TextField
						label={t('app.rustdesk.downgrade_threshold')}
						description={t('app.rustdesk.downgrade_threshold_help')}
						uci="{S}.relay_env_downgrade_threshold"
						placeholder="0.66"
						validate={positive}
					/>
					<TextField
						label={t('app.rustdesk.downgrade_start_check')}
						description={t('app.rustdesk.downgrade_start_check_help')}
						uci="{S}.relay_env_downgrade_start_check"
						placeholder="1800"
						validate={validators.integer(1, 86400)}
					/>
					<Select
						label={t('app.rustdesk.level')}
						uci="{S}.relay_env_rust_log"
						options={levels}
					/>
				</Fields>
			</Section>
		{/if}
	{/snippet}
</Tabs>

<Modal
	open={confirming}
	title={t('app.rustdesk.regenerate_title')}
	onclose={() => (confirming = false)}
	testid="rustdesk-regen"
>
	<p>{t('app.rustdesk.regenerate_text')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirming = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={regenerate} testid="rustdesk-regen-confirm"
			>{t('app.rustdesk.regenerate')}</Button
		>
	{/snippet}
</Modal>
