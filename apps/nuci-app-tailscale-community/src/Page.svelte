<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Tailscale: service, connection, devices, preferences and daemon settings. -->
<script lang="ts">
	import { Check, Link, LogOut, Unplug } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatBytes,
		formatDateTime,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		Select,
		ServiceControls,
		Stat,
		Tabs,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		tailscaleApi,
		type TailscaleOp,
		type TailscalePrefs,
		type TailscaleStatus,
	} from './api';
	import { lastSeen, listenPort, path, subnet } from './tailscale';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(tailscaleApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-tailscale-community', 'write'));

	let status = $state<TailscaleStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let tab = $state('status');
	let loginUrl = $state('');
	/** The question that is open: leaving the tailnet can cut off this browser. */
	let asking = $state<'down' | 'logout' | null>(null);
	let question = $state<'down' | 'logout'>('down');

	const working = $derived(busy || !!status?.job.running || !!status?.cli.running);
	const connected = $derived(status?.backend_state === 'Running');
	const signedIn = $derived(!['', 'NoState', 'NeedsLogin'].includes(status?.backend_state ?? ''));

	/** Preferences changed here; Tailscale keeps them itself, not uci. */
	let edits = $state<Partial<TailscalePrefs>>({});
	const current = $derived(status?.prefs ? { ...status.prefs, ...edits } : null);
	const changed = $derived(
		Object.fromEntries(
			Object.entries(edits).filter(
				([key, value]) =>
					String(value) !== String(status?.prefs?.[key as keyof TailscalePrefs]),
			),
		) as Partial<TailscalePrefs>,
	);
	const dirty = $derived(Object.keys(changed).length > 0);
	const routesOk = $derived((current?.advertise_routes ?? []).every((r) => subnet(r) === null));
	const exitNodes = $derived([
		{ value: '', label: t('app.tailscale.prefs.exit_none') },
		{ value: 'auto:any', label: t('app.tailscale.prefs.exit_auto') },
		...(status?.peers ?? [])
			.filter((p) => p.exit_node_option && p.ips[0])
			.map((p) => ({ value: p.ips[0]!, label: `${p.hostname} (${p.ips[0]})` })),
	]);

	async function refresh() {
		try {
			status = await api.status();
			loginUrl = status.login_pending && canControl ? (await api.loginUrl()).url : '';
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('tailscale').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	/** Start a job and follow it to its end; true when it succeeded. */
	async function follow(start: () => Promise<unknown>, job: 'job' | 'cli'): Promise<boolean> {
		busy = true;
		try {
			await start();
			do {
				await new Promise((r) => setTimeout(r, 500));
				await refresh();
			} while (!error && status?.[job].running);
			return !error && status?.[job].rc === 0;
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
			return false;
		} finally {
			busy = false;
		}
	}

	const service = (action: ServiceAction) => follow(() => api.service(action), 'job');

	function connection(op: TailscaleOp) {
		asking = null;
		void follow(() => api.action(op), 'cli');
	}

	async function savePrefs() {
		const sent = $state.snapshot(changed) as Partial<TailscalePrefs>;
		if (await follow(() => api.applyPrefs(sent), 'cli')) {
			// Keep what was changed while this was being saved.
			edits = Object.fromEntries(
				Object.entries(edits).filter(
					([key, value]) => String(value) !== String(sent[key as keyof TailscalePrefs]),
				),
			);
			toasts.success(t('app.tailscale.prefs.saved'));
		}
	}

	function ask(op: 'down' | 'logout') {
		question = op;
		asking = op;
	}

	const STATES = ['NoState', 'NeedsLogin', 'NeedsMachineAuth', 'Stopped', 'Starting', 'Running'];
	const stateLabel = (state: string) =>
		!state || STATES.includes(state) ? t(`app.tailscale.is.${state || 'NoState'}`) : state;
	const HELP = ['accept_dns', 'ssh', 'run_webclient', 'shields_up', 'snat_subnet_routes'];
</script>

{#if !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.tailscale.subtitle')}>
	{#if status}
		<ServiceControls
			testid="tailscale"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={working || uci.busy}
			rc={status.job.rc}
			onaction={(action) => void service(action)}
		>
			{#snippet badges()}
				{#if status?.version}
					<Badge mono testid="tailscale-version">{status.version}</Badge>
				{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if status?.installed}
	<Tabs
		bind:active={tab}
		tabs={['status', 'prefs', 'daemon'].map((id) => ({
			id,
			label: t(`app.tailscale.tab.${id}`),
		}))}
	>
		{#if tab === 'status'}{@render connectionTab(status)}
		{:else if tab === 'prefs'}{@render prefsTab()}
		{:else}{@render daemonTab()}{/if}
	</Tabs>
{/if}

{#snippet connectionTab(st: TailscaleStatus)}
	<Section title={t('app.tailscale.connection')}>
		{#if !st.running}
			<Alert>{t('app.tailscale.not_running')}</Alert>
		{:else}
			{#if loginUrl}
				<Alert>
					{t('app.tailscale.login_help')}
					{#snippet actions()}
						<Button kind="primary" icon={Link} href={loginUrl} external
							>{t('app.tailscale.login')}</Button
						>
					{/snippet}
				</Alert>
			{/if}
			{#if st.cli.error}
				<Alert kind="error" testid="tailscale-cli-error">{st.cli.error}</Alert>
			{/if}
			{#each st.health as message (message)}
				<Alert kind="warning">{message}</Alert>
			{/each}
			<dl class="max-w-2xl" data-testid="tailscale-summary">
				<Stat
					label={t('app.tailscale.state')}
					value={stateLabel(st.backend_state)}
					testid="tailscale-backend-state"
				/>
				<Stat label={t('app.tailscale.tailnet')} value={st.tailnet || '—'} />
				<Stat label={t('app.tailscale.addresses')}>
					{#each st.ips as ip (ip)}
						<div class="font-mono text-xs leading-5">{ip}</div>
					{:else}—{/each}
				</Stat>
				<Stat
					label={t('app.tailscale.tun')}
					value={t(st.tun ? 'app.tailscale.tun_kernel' : 'app.tailscale.tun_userspace')}
				/>
			</dl>
			{#if canControl}
				<div class="flex flex-wrap gap-2">
					<Button
						icon={Link}
						disabled={working || connected}
						onclick={() => connection('up')}
						testid="tailscale-up">{t('app.tailscale.connect')}</Button
					>
					<Button
						icon={Unplug}
						disabled={working || !connected}
						onclick={() => ask('down')}
						testid="tailscale-down">{t('app.tailscale.disconnect')}</Button
					>
					<Button
						kind="ghost"
						icon={LogOut}
						disabled={working || !signedIn}
						onclick={() => ask('logout')}
						testid="tailscale-logout">{t('app.tailscale.logout')}</Button
					>
				</div>
			{/if}
		{/if}
	</Section>
	{#if st.running}
		<Section title={t('app.tailscale.devices')}>
			{#if st.peer_count > st.peers.length}
				<Alert>
					{t('app.tailscale.devices_cut', {
						shown: st.peers.length,
						total: st.peer_count,
					})}
				</Alert>
			{/if}
			<DataTable
				testid="tailscale-peers"
				rows={st.peers}
				rowKey={(p) => p.id}
				filter={st.peers.length > 5}
				empty={t('app.tailscale.devices_none')}
				columns={[
					{
						key: 'hostname',
						label: t('app.tailscale.name'),
						sortable: true,
						value: (p) => `${p.hostname} ${p.ips[0] ?? ''}`,
					},
					{ key: 'os', label: t('app.tailscale.os'), sortable: true },
					{
						key: 'online',
						label: t('app.tailscale.state'),
						sortable: true,
						value: (p) => (p.online ? Infinity : (lastSeen(p.last_seen) ?? 0)),
					},
					{ key: 'address', label: t('app.tailscale.path') },
					{
						key: 'rx_bytes',
						label: t('app.tailscale.received'),
						align: 'right',
						sortable: true,
					},
					{
						key: 'tx_bytes',
						label: t('app.tailscale.sent'),
						align: 'right',
						sortable: true,
					},
				]}
			>
				{#snippet cell(p, column)}
					{#if column.key === 'hostname'}
						<div>{p.hostname || '—'}</div>
						<div class="font-mono text-xs">{p.ips[0]}</div>
					{:else if column.key === 'online'}
						{#if p.online}
							<Badge kind="success">{t('app.tailscale.online')}</Badge>
						{:else if lastSeen(p.last_seen)}
							{t('app.tailscale.last_seen', {
								time: formatDateTime(lastSeen(p.last_seen)),
							})}
						{:else}
							{t('app.tailscale.offline')}
						{/if}
					{:else if column.key === 'address'}
						{#if p.address}
							<span class="font-mono text-xs">{p.address}</span>
						{:else if p.relay && p.online}
							{t('app.tailscale.relay', { name: p.relay })}
						{:else}
							—
						{/if}
					{:else if column.key === 'rx_bytes'}
						{formatBytes(p.rx_bytes)}
					{:else if column.key === 'tx_bytes'}
						{formatBytes(p.tx_bytes)}
					{:else}
						{p.os || '—'}
					{/if}
				{/snippet}
			</DataTable>
		</Section>
	{/if}
{/snippet}

{#snippet flag(
	key: Exclude<keyof TailscalePrefs, 'exit_node' | 'advertise_routes'>,
	locked = false,
)}
	<Toggle
		label={t(`app.tailscale.prefs.${key}`)}
		description={HELP.includes(key) ? t(`app.tailscale.prefs.${key}_help`) : undefined}
		bind:checked={() => !!current?.[key], (v) => (edits[key] = v)}
		readonly={!canControl || locked}
		testid="tailscale-pref-{key}"
	/>
{/snippet}

{#snippet prefsTab()}
	{#if !current}
		<Section title={t('app.tailscale.tab.prefs')}>
			<Alert>{t('app.tailscale.not_running')}</Alert>
		</Section>
	{:else}
		<Section title={t('app.tailscale.prefs.this')} description={t('app.tailscale.prefs.help')}>
			<Fields>
				{@render flag('accept_dns')}
				{@render flag('ssh')}
				{@render flag('run_webclient')}
				{@render flag('shields_up')}
			</Fields>
		</Section>
		<Section title={t('app.tailscale.prefs.routing')}>
			<Fields>
				<DynamicList
					label={t('app.tailscale.prefs.advertise_routes')}
					description={t('app.tailscale.prefs.advertise_routes_help')}
					bind:values={
						() => current?.advertise_routes ?? [], (v) => (edits.advertise_routes = v)
					}
					placeholder="192.168.1.0/24"
					validate={subnet}
					readonly={!canControl}
					testid="tailscale-pref-routes"
				/>
				<Select
					label={t('app.tailscale.prefs.exit_node')}
					description={t('app.tailscale.prefs.exit_node_help')}
					options={exitNodes}
					bind:value={() => current?.exit_node ?? '', (v) => (edits.exit_node = v)}
					readonly={!canControl || current.advertise_exit_node}
					testid="tailscale-pref-exit-node"
				/>
				{@render flag('accept_routes')}
				{@render flag('exit_node_allow_lan_access')}
				{@render flag('snat_subnet_routes')}
				{@render flag('advertise_exit_node', current.exit_node !== '')}
			</Fields>
		</Section>
		{#if status?.cli.error}
			<Alert kind="error">{status.cli.error}</Alert>
		{/if}
		{#if canControl}
			<div class="flex flex-wrap justify-end gap-2">
				<Button kind="ghost" disabled={!dirty || working} onclick={() => (edits = {})}
					>{t('app.tailscale.prefs.discard')}</Button
				>
				<Button
					kind="primary"
					icon={Check}
					busy={working && dirty}
					disabled={!dirty || !routesOk || working}
					onclick={() => void savePrefs()}
					testid="tailscale-apply-prefs">{t('app.tailscale.prefs.save')}</Button
				>
			</div>
		{/if}
	{/if}
{/snippet}

{#snippet daemonTab()}
	<Section title={t('app.tailscale.tab.daemon')} description={t('app.tailscale.daemon.help')}>
		{#if uci.isLoaded('tailscale')}
			<Fields>
				<TextField
					label={t('app.tailscale.daemon.port')}
					description={t('app.tailscale.daemon.port_help')}
					uci="tailscale.settings.port"
					placeholder="41641"
					validate={listenPort}
					testid="tailscale-port"
				/>
				<Select
					label={t('app.tailscale.daemon.firewall')}
					uci="tailscale.settings.fw_mode"
					default="nftables"
					options={[
						{ value: 'nftables', label: 'nftables' },
						{ value: 'iptables', label: 'iptables' },
					]}
					testid="tailscale-fw-mode"
				/>
				<TextField
					label={t('app.tailscale.daemon.state_file')}
					description={t('app.tailscale.daemon.state_file_help')}
					uci="tailscale.settings.state_file"
					placeholder="/etc/tailscale/tailscaled.state"
					validate={path}
				/>
				<Toggle
					label={t('app.tailscale.daemon.log')}
					uci="tailscale.settings.log_stdout"
					default={true}
				/>
				<Toggle
					label={t('app.tailscale.daemon.log_errors')}
					uci="tailscale.settings.log_stderr"
					default={true}
				/>
			</Fields>
		{:else if !error}
			<Loading />
		{/if}
	</Section>
{/snippet}

<Modal
	open={asking !== null}
	title={t(`app.tailscale.${question}_title`)}
	onclose={() => (asking = null)}
	testid="tailscale-confirm"
>
	{t(`app.tailscale.${question}_text`)}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (asking = null)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={() => connection(question)} testid="tailscale-confirm-do"
			>{t(question === 'down' ? 'app.tailscale.disconnect' : 'app.tailscale.logout')}</Button
		>
	{/snippet}
</Modal>
