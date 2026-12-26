<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Mosquitto MQTT: broker, extra listeners and bridges (uci mosquitto). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		asString,
		Badge,
		Button,
		DynamicList,
		Fields,
		Form,
		getNuciContext,
		ListField,
		Loading,
		poll,
		Rule,
		Section,
		SectionList,
		Select,
		type ServiceAction,
		ServiceControls,
		Tabs,
		TextField,
		toasts,
		Toggle,
		type Validator,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { mosquittoApi, type Issue, type Status } from './api';
	import * as check from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(mosquittoApi(host));
	const C = 'mosquitto';

	let status = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');
	let tab = $state('general');

	const loaded = $derived(uci.isLoaded(C));
	const first = (type: string) => uci.sections(C, type)[0]?.['.name'];
	const owrt = $derived(first('owrt'));
	const general = $derived(first('mosquitto'));
	const persistence = $derived(first('persistence'));
	const text = (section: string, option: string) => asString(uci.get(C, section, option));

	const port = validators.all(validators.required, validators.port);
	const TLS = check.TLS_VERSIONS.map((v) => ({ value: v, label: `TLS ${v.slice(4)}` }));

	const localAddresses = $derived(
		(status?.addresses ?? []).filter((a) => !a.includes(':')).slice(0, 4),
	);

	/** What an issue of the backend is about, in the words of the form. */
	function describe(issue: Issue): string {
		if (issue.code === 'limit') return t('mosquitto.limit_reached');
		const name = asString(uci.getBase(C, issue.id, 'connection'));
		return t('mosquitto.config_issue', {
			section: name || issue.id,
			field: t(`mosquitto.field_${issue.field}`),
		});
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
		host.uci.load(C).catch((e: unknown) => (loadError = String((e as Error).message ?? e)));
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

	const otherBridges = (section: string) =>
		uci
			.sections(C, 'bridge')
			.filter((s) => s['.name'] !== section)
			.map((s) => asString(s.connection as string));

	const listenerSecurity = (section: string) =>
		[
			text(section, 'certfile') && 'TLS',
			text(section, 'psk_hint') && 'PSK',
			/^(1|true|yes|on|enabled)$/.test(text(section, 'require_certificate')) &&
				t('mosquitto.client_certificate'),
		].filter((v): v is string => !!v);
	const bridgeSecurity = (section: string) =>
		[
			(text(section, 'cafile') || text(section, 'capath')) && 'TLS',
			text(section, 'psk') && 'PSK',
			text(section, 'remote_password') && t('mosquitto.auth_password'),
		].filter((v): v is string => !!v);
</script>

{#if !host.uci.canWrite(C)}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if loadError || error}<Alert kind="error">{loadError || error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('mosquitto.help')}>
	{#if status}
		<ServiceControls
			testid="mosquitto"
			running={status.running}
			enabled={status.boot}
			canControl={host.hasAccess('nuci-app-mosquitto', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={status.foreign || status.issues.length > 0}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}<Badge mono testid="mosquitto-config-file"
					>{status?.config_file}</Badge
				>{/snippet}
		</ServiceControls>
		{#if status.foreign}
			<Alert kind="warning" testid="mosquitto-conflict"
				>{t('mosquitto.foreign_conflict')}</Alert
			>
		{:else if status.native_running && !status.running}
			<Alert testid="mosquitto-native">{t('mosquitto.native_running')}</Alert>
		{/if}
		{#if status.issues.length}
			<Alert kind="warning" testid="mosquitto-issues">
				{t('mosquitto.issues')}
				<ul class="list-inside list-disc">
					{#each status.issues.slice(0, 5) as issue, i (i)}<li>
							{describe(issue)}
						</li>{/each}
				</ul>
			</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded && status}
	<Form class="flex flex-col gap-5">
		<Section title={t('mosquitto.source_title')}>
			{#if owrt}
				<Toggle
					label={t('mosquitto.use_uci')}
					description={t('mosquitto.use_uci_help')}
					uci="{C}.{owrt}.use_uci"
					testid="mosquitto-use-uci"
				/>
				{#if !['1', 'true'].includes(text(owrt, 'use_uci'))}
					<Alert testid="mosquitto-stock-notice"
						>{t('mosquitto.stock_active_notice')}</Alert
					>
				{/if}
			{:else}{@render missing('owrt')}{/if}
		</Section>

		<Tabs
			bind:active={tab}
			tabs={(['general', 'persistence', 'listeners', 'bridges'] as const).map((id) => ({
				id,
				label: t(`mosquitto.tab_${id}`),
			}))}
		>
			{#snippet children(tab)}{#if tab === 'general'}
					<Section
						title={t('mosquitto.primary')}
						description={t('mosquitto.primary_help')}
					>
						{#if general}
							{@const at = `${C}.${general}`}
							<Fields>
								{@render value(at, 'port', validators.port, '1883')}
								{@render flag(at, 'no_remote_access', true)}
								{@render flag(at, 'allow_anonymous', true)}
								{@render value(
									at,
									'password_file',
									check.path,
									'/etc/mosquitto/passwd',
									true,
								)}
								{@render value(
									at,
									'acl_file',
									check.path,
									'/etc/mosquitto/acl',
									true,
								)}
								{@render value(at, 'sys_interval', check.count, '10', true)}
								{@render value(
									at,
									'max_inflight_messages',
									check.count,
									'20',
									true,
								)}
								{@render value(
									at,
									'max_queued_messages',
									check.count,
									'1000',
									true,
								)}
								{@render value(at, 'max_queued_bytes', check.count, '0', true)}
							</Fields>
							<ListField
								label={t('mosquitto.field_log_dest')}
								description={t('mosquitto.log_dest_help')}
								uci="{at}.log_dest"
								options={check.LOG_DESTS.map((v) => ({
									value: v,
									label: t(`mosquitto.log_${v}`),
								}))}
								testid="mosquitto-log_dest"
							/>
						{:else}{@render missing('mosquitto')}{/if}
					</Section>
				{:else if tab === 'persistence'}
					<Section
						title={t('mosquitto.tab_persistence')}
						description={t('mosquitto.persistence_help')}
					>
						{#if persistence}
							{@const at = `${C}.${persistence}`}
							<Fields>
								<Toggle
									label={t('mosquitto.field_persistence')}
									uci="{at}.persistence"
									testid="mosquitto-persistence"
								/>
								{@render value(
									at,
									'client_expiration',
									check.duration,
									t('mosquitto.never'),
									true,
								)}
								{@render value(at, 'location', check.directory, undefined, true)}
								{@render value(at, 'file', check.filename, 'mosquitto.db')}
								{@render value(at, 'autosave_interval', check.count, '1800', true)}
								{@render flag(at, 'autosave_on_changes', true)}
							</Fields>
						{:else}{@render missing('persistence')}{/if}
					</Section>
				{:else if tab === 'listeners'}
					<Section
						title={t('mosquitto.tab_listeners')}
						description={t('mosquitto.listeners_help')}
					>
						<SectionList
							config={C}
							type="listener"
							testid="mosquitto-listeners"
							addLabel={t('mosquitto.add_listener')}
							editTitle={t('mosquitto.listener')}
							empty={t('mosquitto.no_listeners')}
							columns={[
								{ option: 'port', label: t('mosquitto.field_port') },
								{
									option: 'bind_address',
									label: t('mosquitto.field_bind_address'),
									format: (v) => asString(v) || t('mosquitto.all_addresses'),
								},
								{
									option: 'protocol',
									label: t('mosquitto.field_protocol'),
									format: (v) =>
										t(
											asString(v) === 'websockets'
												? 'mosquitto.proto_websockets'
												: 'mosquitto.proto_mqtt',
										),
								},
								{
									option: 'certfile',
									key: 'security',
									label: t('mosquitto.col_security'),
									format: (_, s) => listenerSecurity(s).join(', ') || '—',
								},
							]}
							editor={listenerEditor}
						/>
					</Section>
				{:else}
					<Section
						title={t('mosquitto.tab_bridges')}
						description={t('mosquitto.bridges_help')}
					>
						<SectionList
							config={C}
							type="bridge"
							testid="mosquitto-bridges"
							addLabel={t('mosquitto.add_bridge')}
							editTitle={t('mosquitto.bridge')}
							empty={t('mosquitto.no_bridges')}
							columns={[
								{ option: 'connection', label: t('mosquitto.field_connection') },
								{
									option: 'address',
									label: t('mosquitto.field_address'),
									mono: true,
								},
								{
									option: 'topic',
									label: t('mosquitto.field_topic'),
									mono: true,
									format: (v) => asList(v).join(', ') || '—',
								},
								{
									option: 'psk',
									label: t('mosquitto.col_security'),
									format: (_, s) => bridgeSecurity(s).join(', ') || '—',
								},
							]}
							editor={bridgeEditor}
						/>
					</Section>
				{/if}{/snippet}
		</Tabs>
	</Form>
{:else if !loadError && !error && status}
	<Loading />
{/if}

{#snippet missing(type: string)}
	<Alert kind="warning">{t('mosquitto.no_section', { section: type })}</Alert>
	{#if host.uci.canWrite(C)}
		<div><Button onclick={() => uci.add(C, type, type)}>{t('ui.add')}</Button></div>
	{/if}
{/snippet}

{#snippet value(
	at: string,
	option: string,
	validate: Validator,
	placeholder?: string,
	help?: boolean,
)}
	<TextField
		label={t(`mosquitto.field_${option}`)}
		description={help ? t(`mosquitto.${option}_help`) : undefined}
		uci="{at}.{option}"
		{placeholder}
		{validate}
		testid="mosquitto-{option}"
	/>
{/snippet}

{#snippet flag(at: string, option: string, help?: boolean)}
	<Select
		label={t(`mosquitto.field_${option}`)}
		description={help ? t(`mosquitto.${option}_help`) : undefined}
		uci="{at}.{option}"
		options={[
			{ value: '', label: t('mosquitto.opt_default') },
			{ value: '1', label: t('mosquitto.opt_enabled') },
			{ value: '0', label: t('mosquitto.opt_disabled') },
		]}
		testid="mosquitto-{option}"
	/>
{/snippet}

{#snippet secret(at: string, option: string, validate: Validator)}
	<TextField
		label={t(`mosquitto.field_${option}`)}
		uci="{at}.{option}"
		type="password"
		autocomplete="new-password"
		{validate}
		testid="mosquitto-{option}"
	/>
{/snippet}

{#snippet tlsVersion(at: string)}
	<Select
		label={t('mosquitto.field_tls_version')}
		uci="{at}.tls_version"
		options={[{ value: '', label: t('mosquitto.opt_default') }, ...TLS]}
		testid="mosquitto-tls_version"
	/>
{/snippet}

{#snippet listenerEditor(section: string)}
	{@const at = `${C}.${section}`}
	<Fields>
		{@render value(at, 'port', port, '8883')}
		<TextField
			label={t('mosquitto.field_bind_address')}
			description={localAddresses.length
				? t('mosquitto.bind_help', { addresses: localAddresses.join(', ') })
				: undefined}
			uci="{at}.bind_address"
			placeholder={t('mosquitto.all_addresses')}
			suggestions={localAddresses.map((a) => ({ value: a, label: a }))}
			validate={check.host}
			testid="mosquitto-bind_address"
		/>
		<Select
			label={t('mosquitto.field_protocol')}
			uci="{at}.protocol"
			default="mqtt"
			options={[
				{ value: 'mqtt', label: t('mosquitto.proto_mqtt') },
				{ value: 'websockets', label: t('mosquitto.proto_websockets') },
			]}
			testid="mosquitto-protocol"
		/>
		{#if text(section, 'protocol') === 'websockets'}
			{@render value(at, 'http_dir', check.path)}
		{/if}
		{@render flag(at, 'use_username_as_clientid')}
		{@render value(at, 'certfile', check.path)}
		{@render value(at, 'keyfile', check.path)}
		{@render value(at, 'cafile', check.path)}
		{@render value(at, 'capath', check.path)}
		{@render value(at, 'crlfile', check.path)}
		{@render flag(at, 'require_certificate')}
		{@render flag(at, 'use_identity_as_username')}
		{@render tlsVersion(at)}
		{@render value(at, 'ciphers', check.ciphers)}
		{@render value(at, 'psk_hint', check.token)}
	</Fields>
{/snippet}

{#snippet bridgeEditor(section: string)}
	{@const at = `${C}.${section}`}
	{@const lazy = text(section, 'start_type') === 'lazy'}
	<Fields>
		{@render value(at, 'connection', check.connection(otherBridges(section)))}
		{@render value(at, 'address', check.address, 'broker.example.org:8883')}
		<div class="nuci-wide">
			<DynamicList
				label={t('mosquitto.field_topic')}
				description={t('mosquitto.topic_help')}
				uci="{at}.topic"
				placeholder="power/# out 2"
				validate={check.topic}
				testid="mosquitto-topic"
			/>
		</div>
		{@render value(at, 'remote_username', check.token)}
		{@render secret(at, 'remote_password', check.password)}
		{@render value(at, 'remote_clientid', check.token)}
		{@render value(at, 'local_clientid', check.token)}
		{@render value(at, 'identity', check.token)}
		{@render secret(at, 'psk', check.psk)}
		{@render value(at, 'cafile', check.path)}
		{@render value(at, 'capath', check.path)}
		{@render value(at, 'certfile', check.path)}
		{@render value(at, 'keyfile', check.path)}
		{@render tlsVersion(at)}
		<Select
			label={t('mosquitto.field_start_type')}
			uci="{at}.start_type"
			default="automatic"
			options={check.START_TYPES.map((v) => ({
				value: v,
				label: t(`mosquitto.start_${v}`),
			}))}
			testid="mosquitto-start_type"
		/>
		{#if lazy}
			{@render value(at, 'idle_timeout', check.count, '60')}
			{@render value(at, 'threshold', check.count, '10')}
		{/if}
		{@render value(at, 'keepalive_interval', check.count, '60')}
		{@render value(at, 'restart_timeout', check.count)}
		{@render flag(at, 'cleansession')}
		{@render flag(at, 'try_private')}
		{@render flag(at, 'notifications')}
		{@render flag(at, 'notifications_local_only')}
		{@render value(at, 'notification_topic', check.token)}
	</Fields>
	<Rule
		error={check.incomplete(
			asList(uci.get(C, section, 'topic')),
			text(section, 'identity'),
			text(section, 'psk'),
		)}
		testid="mosquitto-incomplete"
	/>
{/snippet}
