<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → SNMP: the Net-SNMP daemon. Its init script writes snmpd.conf from
	uci snmpd; sections this page does not show (exec, pass, engineid, ...) stay as
	they are.
-->
<script lang="ts">
	import { Download } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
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
	import { onMount } from 'svelte';
	import AccessControl from './AccessControl.svelte';
	import { snmpdApi, type SnmpdStatus } from './api';
	import {
		agentAddress,
		authTypes,
		buildAgentAddress,
		logFile,
		maskCommunity,
		oid,
		parseAgentAddress,
		passphrase,
		PRIVACY_TYPES,
		source,
		withStored,
		word,
		type Listen,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(snmpdApi(host));
	const writable = $derived(host.uci.canWrite('snmpd'));

	let status = $state<SnmpdStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let tab = $state('general');
	let customAddress = $state(false);

	const required = (v: (value: string) => string | null) =>
		validators.all(validators.required, v);
	const text = (section: string | undefined, option: string) =>
		section ? String(uci.get('snmpd', section, option) ?? '') : '';

	// One section per type; the stock configuration has them, a hand-written one may not.
	const only = (type: string) => uci.sections('snmpd', type)[0]?.['.name'];
	const ref = (type: string, option: string) => {
		const id = only(type);
		return id ? `snmpd.${id}.${option}` : undefined;
	};
	/** For a field without a section yet: the first input creates it. */
	const create = (type: string, option: string) => (v: string) => {
		if (!only(type)) uci.add('snmpd', type, undefined, { [option]: v });
	};

	const general = $derived(only('snmpd') ?? 'general');
	const off = $derived(uci.isLoaded('snmpd') && uci.getBase('snmpd', general, 'enabled') === '0');
	const addresses = $derived(text(only('agent'), 'agentaddress'));
	const agent = $derived(parseAgentAddress(addresses));
	const listen = $derived<Listen>(customAddress ? 'custom' : agent.listen);
	const agentx = $derived(only('agentx'));
	const v3 = $derived(text(general, 'snmp_version').includes('v3'));
	const ssl = $derived(status?.has_ssl_v3 ?? true);

	function setAddress(value: string) {
		const id = only('agent');
		if (id) uci.set('snmpd', id, 'agentaddress', value);
		else uci.add('snmpd', 'agent', undefined, { agentaddress: value });
	}

	function setListen(value: string) {
		customAddress = value === 'custom';
		if (!customAddress) setAddress(buildAgentAddress(value as Listen, agent.port));
	}

	function setPort(port: string) {
		if (port !== '' && !validators.port(port)) setAddress(buildAgentAddress(listen, port));
	}

	/** snmpd takes a privacy setting only with authentication, and types only with passphrases. */
	function dropSecrets(id: string, value: string, options: string[]) {
		if (value === '') for (const option of options) uci.set('snmpd', id, option, null);
	}

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('snmpd').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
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

	async function download(name: string) {
		try {
			const mib = await api.mib(name);
			if (mib.truncated) throw new Error(t('app.snmpd.mibs.too_large', { name }));
			const url = URL.createObjectURL(new Blob([mib.content], { type: 'text/plain' }));
			const a = document.createElement('a');
			a.href = url;
			a.download = mib.name;
			a.click();
			URL.revokeObjectURL(url);
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		}
	}

	const access = (v: unknown) =>
		t(v === 'rwcommunity' ? 'app.snmpd.access.rw' : 'app.snmpd.access.ro');
	const subtree = (v: unknown, id: string) =>
		text(id, 'RestrictOID') === 'yes' ? String(v ?? '—') : t('app.snmpd.oid.all');
	const TRAPS = [
		{ value: 'trapsink', label: t('app.snmpd.traps.v1') },
		{ value: 'trap2sink', label: t('app.snmpd.traps.v2') },
		{ value: 'informsink', label: t('app.snmpd.traps.inform') },
	];
	const trapType = (v: unknown) => TRAPS.find((o) => o.value === v)?.label ?? '—';
	const PRIORITIES = ['!', 'a', 'c', 'e', 'w', 'n', 'i', 'd'];
	const FACILITIES = ['d', 'u', '0', '1', '2', '3', '4', '5', '6', '7'];
</script>

{#if !host.hasAccess('nuci-app-snmpd', 'write')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.snmpd.subtitle')}>
	{#if status}
		<ServiceControls
			testid="snmpd"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-snmpd', 'write')}
			busy={busy || uci.busy || !!status.job.running}
			blocked={off}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('app.snmpd.pid', { pid: status.pid })}</Badge>{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
	{#if uci.isLoaded('snmpd')}
		<Toggle
			label={t('app.snmpd.enabled')}
			description={t('app.snmpd.enabled_help')}
			uci="snmpd.{general}.enabled"
			default={true}
			testid="snmpd-enabled"
		/>
	{/if}
</Section>

{#if uci.isLoaded('snmpd')}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'general', label: t('app.snmpd.tab.general') },
			{ id: 'communities', label: t('app.snmpd.tab.communities') },
			{ id: 'v3', label: t('app.snmpd.tab.v3') },
			{ id: 'traps', label: t('app.snmpd.tab.traps') },
			{ id: 'access', label: t('app.snmpd.tab.access') },
			{ id: 'mibs', label: t('app.snmpd.tab.mibs') },
		]}
	>
		{#if tab === 'general'}
			<Section title={t('app.snmpd.agent')}>
				<Fields>
					<Select
						label={t('app.snmpd.listen')}
						value={listen}
						options={[
							{ value: 'both', label: t('app.snmpd.listen.both') },
							{ value: 'ipv4', label: t('app.snmpd.listen.ipv4') },
							{ value: 'ipv6', label: t('app.snmpd.listen.ipv6') },
							{ value: 'custom', label: t('app.snmpd.listen.custom') },
						]}
						readonly={!writable || uci.busy}
						onchange={setListen}
						testid="snmpd-ip-protocol"
					/>
					{#if listen === 'custom'}
						<TextField
							label={t('app.snmpd.addresses')}
							description={t('app.snmpd.addresses_help')}
							uci={ref('agent', 'agentaddress')}
							value={addresses}
							readonly={!writable}
							onchange={create('agent', 'agentaddress')}
							validate={agentAddress}
							placeholder="UDP:192.168.1.1:161"
							testid="snmpd-addresses"
						/>
					{:else}
						<TextField
							label={t('app.snmpd.port')}
							value={agent.port}
							readonly={!writable || uci.busy}
							validate={required(validators.port)}
							onchange={setPort}
							testid="snmpd-port"
						/>
					{/if}
					<Toggle
						label={t('app.snmpd.agentx')}
						description={t('app.snmpd.agentx_help')}
						checked={!!agentx}
						readonly={!writable || uci.busy}
						onchange={(on) =>
							on
								? uci.add('snmpd', 'agentx', undefined, {
										agentxsocket: '/var/run/agentx.sock',
									})
								: agentx && uci.remove('snmpd', agentx)}
						testid="snmpd-agentx"
					/>
					{#if agentx}
						<TextField
							label={t('app.snmpd.agentx_socket')}
							uci="snmpd.{agentx}.agentxsocket"
							validate={word}
							placeholder="/var/run/agentx.sock"
							testid="snmpd-agentx-socket"
						/>
					{/if}
					<DynamicList
						label={t('app.snmpd.networks')}
						description={t('app.snmpd.networks_help')}
						uci="snmpd.{general}.network"
						validate={(v) =>
							/^[A-Za-z0-9_]{1,32}$/.test(v) ? null : 'app.snmpd.err.network'}
						placeholder="wan"
						testid="snmpd-networks"
					/>
				</Fields>
			</Section>
			<Section title={t('app.snmpd.system')} description={t('app.snmpd.system_help')}>
				<Fields columns={3}>
					{#each [['sysName', 'name'], ['sysContact', 'contact'], ['sysLocation', 'location']] as const as [option, key] (option)}
						<TextField
							label={t(`app.snmpd.sys_${key}`)}
							uci={ref('system', option)}
							readonly={!writable}
							onchange={create('system', option)}
							maxlength={255}
							testid="snmpd-{option.toLowerCase()}"
						/>
					{/each}
				</Fields>
			</Section>
			<Section title={t('app.snmpd.logging')} description={t('app.snmpd.logging_help')}>
				<SectionList
					config="snmpd"
					type="log"
					testid="snmpd-log"
					columns={[
						{ option: 'log_file', label: t('app.snmpd.log.file'), mono: true },
						{
							option: 'log_syslog',
							label: t('app.snmpd.log.syslog'),
							format: (v) => t(v === '1' ? 'app.snmpd.yes' : 'app.snmpd.no'),
						},
					]}
					defaults={{ log_syslog: '1', log_syslog_facility: 'd' }}
					addLabel={t('app.snmpd.log.add')}
					editTitle={t('app.snmpd.log.edit')}
					empty={t('app.snmpd.log.empty')}
					editor={logEditor}
				/>
			</Section>
		{:else if tab === 'communities'}
			<Alert>{t('app.snmpd.communities_help')}</Alert>
			<Section title={t('app.snmpd.any_host')}>
				<SectionList
					config="snmpd"
					type="access_default"
					testid="snmpd-any"
					columns={[
						{
							option: 'CommunityName',
							label: t('app.snmpd.community'),
							format: (v) => maskCommunity(String(v ?? '')),
						},
						{ option: 'Mode', label: t('app.snmpd.access'), format: access },
						{
							option: 'RestrictedOID',
							label: t('app.snmpd.oid'),
							format: subtree,
							mono: true,
						},
					]}
					defaults={{ Mode: 'rocommunity', RestrictOID: 'no' }}
					addLabel={t('app.snmpd.add_community')}
					editTitle={t('app.snmpd.community')}
					empty={t('app.snmpd.no_communities')}
					editor={community}
				/>
			</Section>
			<Section title={t('app.snmpd.by_name')}>
				<SectionList
					config="snmpd"
					type="access_HostName"
					testid="snmpd-host"
					columns={[
						{ option: 'HostName', label: t('app.snmpd.host'), mono: true },
						{
							option: 'CommunityName',
							label: t('app.snmpd.community'),
							format: (v) => maskCommunity(String(v ?? '')),
						},
						{ option: 'Mode', label: t('app.snmpd.access'), format: access },
						{
							option: 'RestrictedOID',
							label: t('app.snmpd.oid'),
							format: subtree,
							mono: true,
						},
					]}
					defaults={{ Mode: 'rocommunity', RestrictOID: 'no' }}
					addLabel={t('app.snmpd.add_community')}
					editTitle={t('app.snmpd.community')}
					empty={t('app.snmpd.no_communities')}
					editor={hostCommunity}
				/>
			</Section>
			<Section title={t('app.snmpd.by_address')}>
				<SectionList
					config="snmpd"
					type="access_HostIP"
					testid="snmpd-net"
					columns={[
						{
							option: 'HostIP',
							label: t('app.snmpd.network'),
							mono: true,
							format: (v, id) => `${v ?? ''}/${text(id, 'IPMask')}`,
						},
						{
							option: 'CommunityName',
							label: t('app.snmpd.community'),
							format: (v) => maskCommunity(String(v ?? '')),
						},
						{ option: 'Mode', label: t('app.snmpd.access'), format: access },
						{
							option: 'RestrictedOID',
							label: t('app.snmpd.oid'),
							format: subtree,
							mono: true,
						},
					]}
					defaults={{ Mode: 'rocommunity', RestrictOID: 'no', IPMask: '32' }}
					addLabel={t('app.snmpd.add_community')}
					editTitle={t('app.snmpd.community')}
					empty={t('app.snmpd.no_communities')}
					editor={netCommunity}
				/>
			</Section>
		{:else if tab === 'v3'}
			{#if !ssl}<Alert testid="snmpd-nossl">{t('app.snmpd.no_ssl')}</Alert>{/if}
			<Section title={t('app.snmpd.users')}>
				<Toggle
					label={t('app.snmpd.v3_enabled')}
					description={t('app.snmpd.v3_enabled_help')}
					checked={v3}
					readonly={!writable || uci.busy}
					onchange={(on) =>
						uci.set('snmpd', general, 'snmp_version', on ? 'v1/v2c/v3' : 'v1/v2c')}
					testid="snmpd-v3"
				/>
				<SectionList
					config="snmpd"
					type="v3"
					testid="snmpd-users"
					columns={[
						{ option: 'username', label: t('app.snmpd.username') },
						{
							option: 'allow_write',
							label: t('app.snmpd.access'),
							format: (v) =>
								t(v === '1' ? 'app.snmpd.access.rw' : 'app.snmpd.access.ro'),
						},
						{
							option: 'auth_type',
							label: t('app.snmpd.security'),
							format: (v, id) =>
								text(id, 'auth_pass')
									? [v, text(id, 'privacy_pass') && text(id, 'privacy_type')]
											.filter(Boolean)
											.join(' + ')
									: t('app.snmpd.none'),
						},
						{
							option: 'RestrictedOID',
							label: t('app.snmpd.oid'),
							format: (v) => String(v || t('app.snmpd.oid.all')),
						},
					]}
					defaults={ssl
						? { allow_write: '0', auth_type: 'SHA', privacy_type: 'AES' }
						: { allow_write: '0', auth_type: 'MD5' }}
					addLabel={t('app.snmpd.add_user')}
					editTitle={t('app.snmpd.user')}
					empty={t('app.snmpd.no_users')}
					editor={user}
				/>
			</Section>
		{:else if tab === 'traps'}
			<Section title={t('app.snmpd.traps.by_name')} description={t('app.snmpd.traps.help')}>
				<SectionList
					config="snmpd"
					type="trap_HostName"
					testid="snmpd-trap-host"
					columns={[
						{ option: 'HostName', label: t('app.snmpd.traps.receiver'), mono: true },
						{ option: 'Port', label: t('app.snmpd.port'), mono: true },
						{ option: 'Type', label: t('app.snmpd.traps.type'), format: trapType },
					]}
					defaults={{ Port: '162', Type: 'trap2sink' }}
					addLabel={t('app.snmpd.traps.add')}
					editTitle={t('app.snmpd.traps.edit')}
					empty={t('app.snmpd.traps.empty')}
					editor={trapHost}
				/>
			</Section>
			<Section title={t('app.snmpd.traps.by_address')}>
				<SectionList
					config="snmpd"
					type="trap_HostIP"
					testid="snmpd-trap-ip"
					columns={[
						{ option: 'HostIP', label: t('app.snmpd.traps.receiver'), mono: true },
						{ option: 'Port', label: t('app.snmpd.port'), mono: true },
						{ option: 'Type', label: t('app.snmpd.traps.type'), format: trapType },
					]}
					defaults={{ Port: '162', Type: 'trap2sink' }}
					addLabel={t('app.snmpd.traps.add')}
					editTitle={t('app.snmpd.traps.edit')}
					empty={t('app.snmpd.traps.empty')}
					editor={trapIp}
				/>
			</Section>
		{:else if tab === 'access'}
			<AccessControl />
		{:else}
			<Section title={t('app.snmpd.tab.mibs')} description={t('app.snmpd.mibs.help')}>
				<DataTable
					testid="snmpd-mibs"
					filter={(status?.mibs.length ?? 0) > 10}
					columns={[
						{ key: 'name', label: t('app.snmpd.mibs.file'), mono: true },
						{ key: 'actions', label: '', align: 'right' },
					]}
					rows={(status?.mibs ?? []).map((name) => ({ name }))}
					rowKey={(r) => r.name}
					empty={t('app.snmpd.mibs.empty')}
				>
					{#snippet cell(row, column)}
						{#if column.key === 'name'}
							{row.name}
						{:else}
							<Button
								kind="ghost"
								size="xs"
								icon={Download}
								label={t('app.snmpd.mibs.download', { name: row.name })}
								onclick={() => download(row.name)}
								testid="snmpd-mib-{row.name}"
							/>
						{/if}
					{/snippet}
				</DataTable>
			</Section>
		{/if}
	</Tabs>
{/if}

{#snippet communityFields(at: string, id: string)}
	<TextField
		label={t('app.snmpd.community')}
		type="password"
		autocomplete="new-password"
		uci="{at}.CommunityName"
		validate={required(word)}
		testid="snmpd-community"
	/>
	<Select
		label={t('app.snmpd.access')}
		uci="{at}.Mode"
		options={[
			{ value: 'rocommunity', label: t('app.snmpd.access.ro') },
			{ value: 'rwcommunity', label: t('app.snmpd.access.rw') },
		]}
	/>
	<Toggle label={t('app.snmpd.restrict')} uci="{at}.RestrictOID" on="yes" off="no" />
	{#if text(id, 'RestrictOID') === 'yes'}
		<TextField
			label={t('app.snmpd.oid')}
			uci="{at}.RestrictedOID"
			validate={required(oid)}
			placeholder=".1.3.6.1.2.1.1"
		/>
	{/if}
{/snippet}

{#snippet community(id: string)}
	<Fields>{@render communityFields(`snmpd.${id}`, id)}</Fields>
{/snippet}

{#snippet hostCommunity(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.host')}
			uci="snmpd.{id}.HostName"
			validate={required(source)}
			placeholder="nms.example.com"
			testid="snmpd-host-name"
		/>
		{@render communityFields(`snmpd.${id}`, id)}
	</Fields>
{/snippet}

{#snippet netCommunity(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.ipv4')}
			uci="snmpd.{id}.HostIP"
			validate={required(validators.ipv4)}
			placeholder="192.168.1.0"
		/>
		<TextField
			label={t('app.snmpd.prefix')}
			uci="snmpd.{id}.IPMask"
			validate={required(validators.integer(0, 32))}
			placeholder="24"
		/>
		{@render communityFields(`snmpd.${id}`, id)}
	</Fields>
{/snippet}

{#snippet user(id: string)}
	{@const auth = text(id, 'auth_type')}
	{@const privacy = text(id, 'privacy_type')}
	<Fields>
		<TextField
			label={t('app.snmpd.username')}
			uci="snmpd.{id}.username"
			validate={required(word)}
			autocomplete="off"
			testid="snmpd-user-name"
		/>
		<Select
			label={t('app.snmpd.access')}
			uci="snmpd.{id}.allow_write"
			options={[
				{ value: '0', label: t('app.snmpd.access.ro') },
				{ value: '1', label: t('app.snmpd.access.rw') },
			]}
			default="0"
		/>
		<Select
			label={t('app.snmpd.auth')}
			uci="snmpd.{id}.auth_type"
			options={[
				{ value: '', label: t('app.snmpd.none') },
				...withStored(authTypes(ssl), auth),
			]}
			onchange={(v) => dropSecrets(id, v, ['auth_pass', 'privacy_type', 'privacy_pass'])}
			testid="snmpd-user-auth"
		/>
		{#if auth}
			<TextField
				label={t('app.snmpd.auth_pass')}
				type="password"
				autocomplete="new-password"
				uci="snmpd.{id}.auth_pass"
				validate={passphrase}
				testid="snmpd-user-auth-pass"
			/>
			{#if ssl || privacy}
				<Select
					label={t('app.snmpd.privacy')}
					uci="snmpd.{id}.privacy_type"
					options={[
						{ value: '', label: t('app.snmpd.none') },
						...withStored(ssl ? PRIVACY_TYPES : [], privacy),
					]}
					onchange={(v) => dropSecrets(id, v, ['privacy_pass'])}
				/>
			{/if}
			{#if privacy}
				<TextField
					label={t('app.snmpd.privacy_pass')}
					type="password"
					autocomplete="new-password"
					uci="snmpd.{id}.privacy_pass"
					validate={passphrase}
					testid="snmpd-user-privacy-pass"
				/>
			{/if}
		{/if}
		<TextField
			label={t('app.snmpd.oid')}
			description={t('app.snmpd.oid.optional')}
			uci="snmpd.{id}.RestrictedOID"
			validate={oid}
			placeholder=".1.3.6.1.2.1"
		/>
	</Fields>
{/snippet}

{#snippet trapFields(at: string)}
	<TextField
		label={t('app.snmpd.port')}
		uci="{at}.Port"
		validate={required(validators.port)}
		placeholder="162"
	/>
	<TextField
		label={t('app.snmpd.community')}
		type="password"
		autocomplete="new-password"
		uci="{at}.Community"
		validate={required(word)}
	/>
	<Select label={t('app.snmpd.traps.type')} uci="{at}.Type" options={TRAPS} />
{/snippet}

{#snippet trapHost(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.host')}
			uci="snmpd.{id}.HostName"
			validate={required(validators.hostname)}
			placeholder="nms.example.com"
		/>
		{@render trapFields(`snmpd.${id}`)}
	</Fields>
{/snippet}

{#snippet trapIp(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.ipv4')}
			uci="snmpd.{id}.HostIP"
			validate={required(validators.ipv4)}
			placeholder="192.168.1.10"
		/>
		{@render trapFields(`snmpd.${id}`)}
	</Fields>
{/snippet}

{#snippet logEditor(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.log.file')}
			description={t('app.snmpd.log.file_help')}
			uci="snmpd.{id}.log_file"
			validate={logFile}
			placeholder="/var/log/snmpd.log"
			testid="snmpd-log-file"
		/>
		{#if text(id, 'log_file')}
			<Select
				label={t('app.snmpd.log.priority')}
				uci="snmpd.{id}.log_file_priority"
				options={PRIORITIES.map((value) => ({
					value,
					label: t(`app.snmpd.level.${value === '!' ? 'emerg' : value}`),
				}))}
				default="i"
			/>
		{/if}
		<Toggle label={t('app.snmpd.log.syslog')} uci="snmpd.{id}.log_syslog" />
		{#if text(id, 'log_syslog') === '1'}
			<Select
				label={t('app.snmpd.log.facility')}
				uci="snmpd.{id}.log_syslog_facility"
				options={FACILITIES.map((value) => ({
					value,
					label: value === 'd' ? 'daemon' : value === 'u' ? 'user' : `local${value}`,
				}))}
				default="d"
			/>
		{/if}
	</Fields>
{/snippet}
