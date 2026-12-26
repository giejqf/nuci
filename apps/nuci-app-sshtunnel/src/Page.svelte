<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → SSH tunnels: servers, their tunnels, client keys and known hosts (uci sshtunnel). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Badge,
		Button,
		DataTable,
		Fields,
		Form,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { Eye, KeyRound } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { sshtunnelApi, type SshKeyEntry, type SshTunnelStatus } from './api';
	import * as x from './sshtunnel';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(sshtunnelApi(host));

	let status = $state<SshTunnelStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let advanced = $state(false);
	let newKey = $state<string | null>(null);
	let generating = $state(false);
	let keyForm = $state<{ reveal(): boolean }>();
	let shownKey = $state<SshKeyEntry | null>(null);

	const message = (e: unknown) => String((e as Error).message ?? e);
	const canControl = $derived(host.hasAccess('nuci-app-sshtunnel', 'write'));
	const { all, required, integer, port } = validators;

	const servers = $derived(uci.sections('sshtunnel', 'server').map((s) => s['.name']));
	const tabs = $derived([
		{ id: 'servers', label: t('app.sshtunnel.servers') },
		{ id: 'tunnels', label: t('app.sshtunnel.tunnels') },
		{ id: 'keys', label: t('app.sshtunnel.keys') },
		{ id: 'hosts', label: t('app.sshtunnel.known_hosts') },
	]);

	const YES_NO = [
		{ value: 'yes', label: t('app.sshtunnel.yes') },
		{ value: 'no', label: t('app.sshtunnel.no') },
	];
	const LOG_LEVELS = ['QUIET', 'FATAL', 'ERROR', 'INFO', 'VERBOSE', 'DEBUG', 'DEBUG2', 'DEBUG3'];

	const get = (id: string, option: string) => asString(uci.get('sshtunnel', id, option));
	const enabledColumn = $derived({
		option: 'enabled',
		label: t('app.sshtunnel.enabled'),
		format: (v: unknown) => t(v === '0' ? 'app.sshtunnel.no' : 'app.sshtunnel.yes'),
	});
	function serverText(option: string, id: string): string {
		if (option === 'hostname')
			return `${get(id, 'user') || 'root'}@${get(id, 'hostname') || '—'}:${get(id, 'port') || '22'}`;
		if (option === 'IdentityFile')
			return get(id, option).replace('/root/.ssh/', '') || t('app.sshtunnel.key_default');
		return id;
	}
	const endpoint = (id: string, address: string, portOption: string) =>
		`${get(id, address) || '—'}:${get(id, portOption) || '—'}`;

	/** The tunnels that would lose their server. */
	const tunnelsOf = (server: string) =>
		x.TUNNEL_TYPES.flatMap((type) => uci.sections('sshtunnel', type)).filter(
			(s) => get(s['.name'], 'server') === server,
		).length;
	/** SSH gives tunnel devices to root only, and the init script checks it. */
	const needsRoot = (server: string) =>
		servers.includes(server) && get(server, 'user') !== 'root'
			? 'app.sshtunnel.err_root'
			: null;

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('sshtunnel').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	async function generate() {
		if (newKey === null || !keyForm?.reveal()) return;
		generating = true;
		try {
			const result = await api.generateKey(newKey);
			if (!result.ok) return void toasts.error(t(`app.sshtunnel.key_${result.error}`));
			newKey = null;
			await refresh();
			shownKey = status?.keys.find((k) => k.name === result.name) ?? null;
		} catch (e) {
			toasts.error(message(e));
		} finally {
			generating = false;
		}
	}
</script>

{#if !host.uci.canWrite('sshtunnel')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.sshtunnel.help')}>
	{#if status}
		<ServiceControls
			testid="sshtunnel"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.client}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if !status.client}
			<Alert kind="warning">{t('app.sshtunnel.no_client')}</Alert>
		{:else if status.client === 'dropbear'}
			<Alert>{t('app.sshtunnel.dropbear')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('sshtunnel')}
	<Tabs {tabs}>
		{#snippet children(tab)}
			{#if tab === 'servers'}
				<Section
					title={t('app.sshtunnel.servers')}
					description={t('app.sshtunnel.servers_help')}
				>
					<SectionList
						config="sshtunnel"
						type="server"
						testid="sshtunnel-servers"
						named={{
							label: t('app.sshtunnel.name'),
							description: t('app.sshtunnel.name_help'),
							placeholder: 'office',
						}}
						columns={[
							{ option: '.name', label: t('app.sshtunnel.name') },
							{
								option: 'hostname',
								label: t('app.sshtunnel.address'),
								mono: true,
								format: (_, id) => serverText('hostname', id),
							},
							{
								option: 'IdentityFile',
								label: t('app.sshtunnel.key'),
								format: (_, id) => serverText('IdentityFile', id),
							},
							{ option: 'status', label: t('app.sshtunnel.status') },
						]}
						cell={serverCell}
						defaults={{ user: 'root', port: '22' }}
						canRemove={(id) =>
							tunnelsOf(id) ? t('app.sshtunnel.server_used', { name: id }) : null}
						addLabel={t('app.sshtunnel.add_server')}
						editTitle={t('app.sshtunnel.server')}
						empty={t('app.sshtunnel.no_servers')}
						editor={server}
					/>
				</Section>
			{:else if tab === 'tunnels'}
				{#if !servers.length}<Alert>{t('app.sshtunnel.server_first')}</Alert>{/if}
				<Section
					title={t('app.sshtunnel.local')}
					description={t('app.sshtunnel.local_help')}
				>
					<SectionList
						config="sshtunnel"
						type="tunnelL"
						testid="sshtunnel-local"
						columns={[
							{
								option: 'localport',
								label: t('app.sshtunnel.listens_router'),
								mono: true,
								format: (_, id) => endpoint(id, 'localaddress', 'localport'),
							},
							{
								option: 'remoteport',
								label: t('app.sshtunnel.target_server'),
								mono: true,
								format: (_, id) => endpoint(id, 'remoteaddress', 'remoteport'),
							},
							{ option: 'server', label: t('app.sshtunnel.server') },
							enabledColumn,
						]}
						defaults={{
							server: servers[0] ?? '',
							localaddress: '127.0.0.1',
							remoteaddress: '127.0.0.1',
						}}
						addLabel={t('app.sshtunnel.add_local')}
						editTitle={t('app.sshtunnel.local')}
						empty={t('app.sshtunnel.no_tunnels')}
						editor={local}
					/>
				</Section>
				<Section
					title={t('app.sshtunnel.remote')}
					description={t('app.sshtunnel.remote_help')}
				>
					<SectionList
						config="sshtunnel"
						type="tunnelR"
						testid="sshtunnel-remote"
						columns={[
							{
								option: 'remoteport',
								label: t('app.sshtunnel.listens_server'),
								mono: true,
								format: (_, id) => endpoint(id, 'remoteaddress', 'remoteport'),
							},
							{
								option: 'localport',
								label: t('app.sshtunnel.target_router'),
								mono: true,
								format: (_, id) => endpoint(id, 'localaddress', 'localport'),
							},
							{ option: 'server', label: t('app.sshtunnel.server') },
							enabledColumn,
						]}
						defaults={{
							server: servers[0] ?? '',
							remoteaddress: '127.0.0.1',
							localaddress: '127.0.0.1',
						}}
						addLabel={t('app.sshtunnel.add_remote')}
						editTitle={t('app.sshtunnel.remote')}
						empty={t('app.sshtunnel.no_tunnels')}
						editor={remote}
					/>
				</Section>
				<Section
					title={t('app.sshtunnel.socks')}
					description={t('app.sshtunnel.socks_help')}
				>
					<SectionList
						config="sshtunnel"
						type="tunnelD"
						testid="sshtunnel-socks"
						columns={[
							{
								option: 'localport',
								label: t('app.sshtunnel.listens_router'),
								mono: true,
								format: (_, id) => endpoint(id, 'localaddress', 'localport'),
							},
							{ option: 'server', label: t('app.sshtunnel.server') },
							enabledColumn,
						]}
						defaults={{
							server: servers[0] ?? '',
							localaddress: '127.0.0.1',
							localport: '1080',
						}}
						addLabel={t('app.sshtunnel.add_socks')}
						editTitle={t('app.sshtunnel.socks')}
						empty={t('app.sshtunnel.no_tunnels')}
						editor={socks}
					/>
				</Section>
				<Section title={t('app.sshtunnel.vpn')} description={t('app.sshtunnel.vpn_help')}>
					<SectionList
						config="sshtunnel"
						type="tunnelW"
						testid="sshtunnel-vpn"
						columns={[
							{
								option: 'vpntype',
								label: t('app.sshtunnel.vpn_type'),
								format: (v) =>
									t(
										asString(v) === 'ethernet'
											? 'app.sshtunnel.vpn_ethernet'
											: 'app.sshtunnel.vpn_ptp',
									),
							},
							{ option: 'localdev', label: t('app.sshtunnel.local_dev') },
							{ option: 'remotedev', label: t('app.sshtunnel.remote_dev') },
							{ option: 'server', label: t('app.sshtunnel.server') },
							enabledColumn,
						]}
						defaults={{
							server: servers[0] ?? '',
							vpntype: 'point-to-point',
							localdev: 'any',
							remotedev: 'any',
						}}
						addLabel={t('app.sshtunnel.add_vpn')}
						editTitle={t('app.sshtunnel.vpn')}
						empty={t('app.sshtunnel.no_tunnels')}
						editor={vpn}
					/>
				</Section>
			{:else if tab === 'keys'}
				<Section title={t('app.sshtunnel.keys')} description={t('app.sshtunnel.keys_help')}>
					<DataTable
						testid="sshtunnel-keys"
						rows={status?.keys ?? []}
						rowKey={(k) => k.name}
						columns={[
							{ key: 'name', label: t('app.sshtunnel.name') },
							{ key: 'type', label: t('app.sshtunnel.key_type') },
							{ key: 'state', label: t('app.sshtunnel.status') },
							{ key: 'actions', label: '', align: 'right' },
						]}
						empty={t('app.sshtunnel.no_keys')}
					>
						{#snippet cell(key, column)}
							{#if column.key === 'name'}{key.name}
							{:else if column.key === 'type'}
								{x.keyType(key.public_key)}
							{:else if column.key === 'state'}
								{#if status?.client && key.format !== status.client}
									<Badge kind="warning">{t('app.sshtunnel.key_unreadable')}</Badge
									>
								{:else}
									<Badge>{t('app.sshtunnel.key_usable')}</Badge>
								{/if}
							{:else if key.public_key}
								<Button
									kind="ghost"
									size="xs"
									icon={Eye}
									label={t('app.sshtunnel.show_key', { name: key.name })}
									onclick={() => (shownKey = key)}
								/>
							{/if}
						{/snippet}
					</DataTable>
					{#if canControl}
						<div>
							<Button
								icon={KeyRound}
								disabled={!status?.can_generate}
								onclick={() => (newKey = '')}
								testid="sshtunnel-key-new">{t('app.sshtunnel.generate')}</Button
							>
						</div>
					{/if}
				</Section>
			{:else}
				<Section
					title={t('app.sshtunnel.known_hosts')}
					description={t('app.sshtunnel.known_hosts_help')}
				>
					<DataTable
						testid="sshtunnel-hosts"
						rows={(status?.known_hosts ?? []).map((h, i) => ({ ...h, i }))}
						rowKey={(h) => h.i}
						columns={[
							{ key: 'host', label: t('app.sshtunnel.host') },
							{
								key: 'key',
								label: t('app.sshtunnel.public_key'),
								class: 'font-mono',
							},
						]}
						empty={t('app.sshtunnel.no_known_hosts')}
					/>
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

<Modal
	bind:open={() => newKey !== null, (open) => (newKey = open ? newKey : null)}
	title={t('app.sshtunnel.generate')}
	locked={generating}
	testid="sshtunnel-key-dialog"
>
	{#if newKey !== null}
		<Form bind:this={keyForm} onsubmit={generate}>
			<TextField
				label={t('app.sshtunnel.name')}
				bind:value={newKey}
				validate={all(required, x.keyName)}
				placeholder="id_tunnel"
				description={t('app.sshtunnel.key_name_help')}
				testid="sshtunnel-key-name"
			/>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" disabled={generating} onclick={() => (newKey = null)}
			>{t('ui.cancel')}</Button
		>
		<Button kind="primary" busy={generating} onclick={generate} testid="sshtunnel-key-generate"
			>{t('app.sshtunnel.generate')}</Button
		>
	{/snippet}
</Modal>

<Modal
	bind:open={() => shownKey !== null, (open) => (shownKey = open ? shownKey : null)}
	title={t('app.sshtunnel.public_key')}
	testid="sshtunnel-key-shown"
>
	{#if shownKey}
		<p class="mb-3 text-sm">{t('app.sshtunnel.public_key_help', { path: shownKey.path })}</p>
		<Output text={shownKey.public_key} label={t('app.sshtunnel.public_key')} />
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (shownKey = null)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>

{#snippet serverCell(column: { option: string }, id: string)}
	{#if column.option === 'status'}
		{@const up = status?.instances.find((i) => i.name === id)?.running}
		<Badge kind={up ? 'success' : 'neutral'}
			>{t(up ? 'ui.service.running' : 'ui.service.stopped')}</Badge
		>
	{:else}{serverText(column.option, id)}{/if}
{/snippet}

{#snippet server(id: string)}
	{@const at = `sshtunnel.${id}`}
	{@const identity = get(id, 'IdentityFile')}
	<Fields>
		<TextField
			label={t('app.sshtunnel.host')}
			uci="{at}.hostname"
			validate={all(required, x.hostOrIpv4)}
			placeholder="server.example.com"
			testid="sshtunnel-hostname"
		/>
		<TextField
			label={t('app.sshtunnel.port')}
			uci="{at}.port"
			validate={port}
			placeholder="22"
			testid="sshtunnel-port"
		/>
		<TextField
			label={t('app.sshtunnel.user')}
			uci="{at}.user"
			validate={x.oneWord}
			placeholder="root"
			testid="sshtunnel-user"
		/>
		<Select
			label={t('app.sshtunnel.key')}
			uci="{at}.IdentityFile"
			options={[
				{ value: '', label: t('app.sshtunnel.key_default') },
				...(status?.keys ?? [])
					.filter((k) => k.format === status?.client || k.path === identity)
					.map((k) => ({ value: k.path, label: k.name })),
			]}
			description={t('app.sshtunnel.key_help')}
			testid="sshtunnel-identity"
		/>
		<Toggle
			label={t('app.sshtunnel.advanced')}
			bind:checked={advanced}
			testid="sshtunnel-advanced"
		/>
	</Fields>
	{#if advanced}
		<Fields>
			<Select
				label={t('app.sshtunnel.host_key_check')}
				uci="{at}.StrictHostKeyChecking"
				options={[
					{ value: '', label: t('app.sshtunnel.check_new') },
					{ value: 'yes', label: t('app.sshtunnel.check_yes') },
					{ value: 'no', label: t('app.sshtunnel.check_no') },
				]}
				description={t('app.sshtunnel.host_key_check_help')}
			/>
			<TextField
				label={t('app.sshtunnel.retry_delay')}
				uci="{at}.retrydelay"
				validate={integer(1, 86400)}
				placeholder="60"
			/>
			<TextField
				label={t('app.sshtunnel.alive_interval')}
				uci="{at}.ServerAliveInterval"
				validate={integer(0, 86400)}
				placeholder="0"
				description={t('app.sshtunnel.alive_interval_help')}
			/>
			<TextField
				label={t('app.sshtunnel.alive_count')}
				uci="{at}.ServerAliveCountMax"
				validate={integer(1, 1000)}
				placeholder="3"
			/>
			<Select
				label={t('app.sshtunnel.tcp_keepalive')}
				uci="{at}.TCPKeepAlive"
				options={YES_NO}
				default="yes"
			/>
			<Select
				label={t('app.sshtunnel.compression')}
				uci="{at}.Compression"
				options={YES_NO}
				default="no"
			/>
			<Select
				label={t('app.sshtunnel.check_ip')}
				uci="{at}.CheckHostIP"
				options={YES_NO}
				default="no"
			/>
			<Select
				label={t('app.sshtunnel.verify_dns')}
				uci="{at}.VerifyHostKeyDNS"
				options={YES_NO}
				default="no"
			/>
			<Select
				label={t('app.sshtunnel.log_level')}
				uci="{at}.LogLevel"
				options={LOG_LEVELS.map((value) => ({ value, label: value }))}
				default="INFO"
			/>
			<TextField
				label={t('app.sshtunnel.pkcs11')}
				uci="{at}.PKCS11Provider"
				validate={x.oneWord}
				placeholder="/usr/lib/opensc-pkcs11.so"
			/>
			<TextField
				label={t('app.sshtunnel.proxy_command')}
				uci="{at}.ProxyCommand"
				placeholder="ssh -W %h:%p jump.example.com"
				description={t('app.sshtunnel.proxy_command_help')}
			/>
		</Fields>
	{/if}
{/snippet}

{#snippet common(at: string, validate: typeof required)}
	<Select
		label={t('app.sshtunnel.server')}
		uci="{at}.server"
		options={servers.map((value) => ({ value, label: value }))}
		placeholder={t('app.sshtunnel.choose_server')}
		{validate}
		testid="sshtunnel-tunnel-server"
	/>
	<Toggle label={t('app.sshtunnel.enabled')} uci="{at}.enabled" default={true} />
{/snippet}

{#snippet local(id: string)}
	{@const at = `sshtunnel.${id}`}
	<Fields>
		{@render common(at, required)}
		<TextField
			label={t('app.sshtunnel.listen_address')}
			uci="{at}.localaddress"
			validate={all(required, x.listenAddress)}
			description={t('app.sshtunnel.listen_help')}
			testid="sshtunnel-localaddress"
		/>
		<TextField
			label={t('app.sshtunnel.listen_port')}
			uci="{at}.localport"
			validate={all(required, port)}
			placeholder="8080"
			testid="sshtunnel-localport"
		/>
		<TextField
			label={t('app.sshtunnel.target_address')}
			uci="{at}.remoteaddress"
			validate={all(required, x.hostOrIpv4)}
			description={t('app.sshtunnel.target_server_help')}
			testid="sshtunnel-remoteaddress"
		/>
		<TextField
			label={t('app.sshtunnel.target_port')}
			uci="{at}.remoteport"
			validate={all(required, port)}
			placeholder="80"
			testid="sshtunnel-remoteport"
		/>
	</Fields>
{/snippet}

{#snippet remote(id: string)}
	{@const at = `sshtunnel.${id}`}
	<Fields>
		{@render common(at, required)}
		<TextField
			label={t('app.sshtunnel.listen_address')}
			uci="{at}.remoteaddress"
			validate={all(required, x.listenAddress)}
			description={t('app.sshtunnel.listen_remote_help')}
			testid="sshtunnel-remoteaddress"
		/>
		<TextField
			label={t('app.sshtunnel.listen_port')}
			uci="{at}.remoteport"
			validate={all(required, port)}
			placeholder="8080"
			testid="sshtunnel-remoteport"
		/>
		<TextField
			label={t('app.sshtunnel.target_address')}
			uci="{at}.localaddress"
			validate={all(required, x.hostOrIpv4)}
			description={t('app.sshtunnel.target_router_help')}
			testid="sshtunnel-localaddress"
		/>
		<TextField
			label={t('app.sshtunnel.target_port')}
			uci="{at}.localport"
			validate={all(required, port)}
			placeholder="80"
			testid="sshtunnel-localport"
		/>
	</Fields>
{/snippet}

{#snippet socks(id: string)}
	{@const at = `sshtunnel.${id}`}
	<Fields>
		{@render common(at, required)}
		<TextField
			label={t('app.sshtunnel.listen_address')}
			uci="{at}.localaddress"
			validate={all(required, x.listenAddress)}
			description={t('app.sshtunnel.listen_help')}
			testid="sshtunnel-localaddress"
		/>
		<TextField
			label={t('app.sshtunnel.listen_port')}
			uci="{at}.localport"
			validate={all(required, port)}
			placeholder="1080"
			testid="sshtunnel-localport"
		/>
	</Fields>
{/snippet}

{#snippet vpn(id: string)}
	{@const at = `sshtunnel.${id}`}
	<Fields>
		{@render common(at, all(required, needsRoot))}
		<Select
			label={t('app.sshtunnel.vpn_type')}
			uci="{at}.vpntype"
			options={[
				{ value: 'point-to-point', label: t('app.sshtunnel.vpn_ptp') },
				{ value: 'ethernet', label: t('app.sshtunnel.vpn_ethernet') },
			]}
		/>
		<TextField
			label={t('app.sshtunnel.local_dev')}
			uci="{at}.localdev"
			validate={all(required, x.tunnelDevice)}
			description={t('app.sshtunnel.dev_help')}
		/>
		<TextField
			label={t('app.sshtunnel.remote_dev')}
			uci="{at}.remotedev"
			validate={all(required, x.tunnelDevice)}
			description={t('app.sshtunnel.dev_help')}
		/>
	</Fields>
{/snippet}
