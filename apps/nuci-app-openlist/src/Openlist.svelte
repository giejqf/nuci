<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → OpenList: the service's uci options. Accounts, storage providers
	and shares live in OpenList's own web interface.
-->
<script lang="ts">
	import { ExternalLink } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Button,
		Fields,
		getNuciContext,
		Loading,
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
	import { onMount, untrack } from 'svelte';
	import { openlistApi, type Log, type Status } from './api';
	import { isListening, path, siteUrl, socketMode, tablePrefix, url, webUrl } from './settings';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(openlistApi(host));

	let status = $state<Status | null>(null);
	let initialized = $state<boolean | null>(null);
	let log = $state<Log | null>(null);
	let error = $state('');
	let busy = $state(false);
	let rounds = 0;
	let tab = $state('access');

	const writable = $derived(host.uci.canWrite('openlist'));
	const locked = $derived(!writable || uci.busy);
	const staged = (option: string) => asString(uci.get('openlist', 'config', option));
	const http = $derived(isListening(staged('listen_http_port'), '5244'));
	const https = $derived(isListening(staged('listen_https_port'), '-1'));
	const database = $derived(staged('db_type') || 'sqlite3');
	// From the applied configuration: a staged port has no listener yet.
	const web = $derived(
		status &&
			webUrl(
				window.location.hostname,
				status.listener.http,
				status.listener.https,
				status.listener.force_https,
			),
	);

	async function refresh() {
		try {
			status = await api.status();
			// Every question is a line in OpenList's log: ask rarely, and never again
			// once there is an administrator.
			if (!status.running) initialized = null;
			else if (initialized === null || (!initialized && ++rounds % 5 === 0))
				initialized = (await api.setup()).initialized;
			if (tab === 'log') log = await api.log();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('openlist').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	// The log is read only while it is on screen: do not wait for the next round.
	$effect(() => {
		if (tab === 'log') untrack(() => void refresh());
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

	const listen = (option: string, port: string) => uci.set('openlist', 'config', option, port);
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if initialized === false}
	<Alert kind="warning" testid="ol-setup">
		{t('openlist.setup')}
		{#snippet actions()}
			{#if web}
				<Button href={web} external icon={ExternalLink}>{t('openlist.setup_open')}</Button>
			{/if}
		{/snippet}
	</Alert>
{/if}

<Section title={t('ui.service.title')} description={t('openlist.help')}>
	{#if status}
		<ServiceControls
			testid="ol"
			running={status.running}
			enabled={status.enabled}
			canControl={host.hasAccess('nuci-app-openlist', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.allowed}
			rc={status.job.rc}
			onaction={run}
		>
			{#if status.running && web}
				<Button href={web} external icon={ExternalLink} testid="ol-web"
					>{t('openlist.open_web')}</Button
				>
			{/if}
		</ServiceControls>
		{#if !status.allowed}
			<Alert testid="ol-off">{t('openlist.switched_off')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('openlist')}
	<Tabs
		bind:active={tab}
		tabs={['access', 'site', 'database', 'log'].map((id) => ({
			id,
			label: t(`openlist.tab.${id}`),
		}))}
	>
		{#if tab === 'access'}
			<Section title={t('openlist.general')}>
				<Toggle
					label={t('openlist.enabled')}
					uci="openlist.config.enabled"
					description={t('openlist.enabled_help')}
					testid="ol-enabled"
				/>
				<Fields>
					<TextField
						label={t('openlist.listen_addr')}
						uci="openlist.config.listen_addr"
						placeholder="0.0.0.0"
						validate={validators.ipaddr}
						description={t('openlist.listen_addr_help')}
						testid="ol-listen_addr"
					/>
				</Fields>
			</Section>
			<Section title="HTTP">
				<Toggle
					label={t('openlist.http')}
					checked={http}
					readonly={locked}
					testid="ol-http"
					onchange={(on) => listen('listen_http_port', on ? '5244' : '-1')}
				/>
				{#if http}
					<Fields>
						<TextField
							label={t('openlist.port')}
							uci="openlist.config.listen_http_port"
							placeholder="5244"
							validate={validators.port}
							testid="ol-listen_http_port"
						/>
					</Fields>
				{/if}
			</Section>
			<Section title="HTTPS">
				<Toggle
					label={t('openlist.https')}
					checked={https}
					readonly={locked}
					testid="ol-https"
					onchange={(on) => listen('listen_https_port', on ? '5245' : '-1')}
				/>
				{#if https}
					<Fields>
						<TextField
							label={t('openlist.port')}
							uci="openlist.config.listen_https_port"
							validate={validators.all(validators.required, validators.port)}
							testid="ol-listen_https_port"
						/>
					</Fields>
					<Fields>
						<TextField
							label={t('openlist.listen_cert_file')}
							uci="openlist.config.listen_cert_file"
							placeholder="/etc/ssl/openlist.crt"
							validate={validators.all(validators.required, path)}
							description={t('openlist.pem')}
							testid="ol-listen_cert_file"
						/>
						<TextField
							label={t('openlist.listen_key_file')}
							uci="openlist.config.listen_key_file"
							placeholder="/etc/ssl/openlist.key"
							validate={validators.all(validators.required, path)}
							description={t('openlist.pem')}
							testid="ol-listen_key_file"
						/>
					</Fields>
					{#if http}
						<Toggle
							label={t('openlist.listen_force_https')}
							uci="openlist.config.listen_force_https"
						/>
					{/if}
				{/if}
			</Section>
			<Section title={t('openlist.socket')} description={t('openlist.socket_help')}>
				<Fields>
					<TextField
						label={t('openlist.listen_unix_file')}
						uci="openlist.config.listen_unix_file"
						placeholder="/var/run/openlist/openlist.sock"
						validate={path}
					/>
					<TextField
						label={t('openlist.listen_unix_file_perm')}
						uci="openlist.config.listen_unix_file_perm"
						placeholder="660"
						validate={socketMode}
						description={t('openlist.listen_unix_file_perm_help')}
					/>
				</Fields>
			</Section>
		{:else if tab === 'site'}
			<Section title={t('openlist.site')}>
				<Fields>
					<TextField
						label={t('openlist.site_url')}
						uci="openlist.config.site_url"
						placeholder="https://files.example.org"
						validate={siteUrl}
						description={t('openlist.site_url_help')}
						testid="ol-site_url"
					/>
					<TextField
						label={t('openlist.site_cdn')}
						uci="openlist.config.site_cdn"
						validate={url}
						description={t('openlist.site_cdn_help')}
					/>
					<TextField
						label={t('openlist.site_login_expire')}
						uci="openlist.config.site_login_expire"
						placeholder="48"
						validate={validators.integer(1, 2147483647)}
						testid="ol-site_login_expire"
					/>
					<TextField
						label={t('openlist.site_max_connections')}
						uci="openlist.config.site_max_connections"
						placeholder="0"
						validate={validators.integer(0, 2147483647)}
						description={t('openlist.site_max_connections_help')}
						testid="ol-site_max_connections"
					/>
				</Fields>
				<Toggle
					label={t('openlist.site_tls_insecure')}
					uci="openlist.config.site_tls_insecure"
					description={t('openlist.site_tls_insecure_help')}
				/>
			</Section>
		{:else if tab === 'database'}
			<Section title={t('openlist.database')} description={t('openlist.database_help')}>
				<Fields>
					<Select
						label={t('openlist.db_type')}
						uci="openlist.config.db_type"
						default="sqlite3"
						options={[
							{ value: 'sqlite3', label: t('openlist.sqlite') },
							{ value: 'mysql', label: 'MySQL' },
							{ value: 'postgres', label: 'PostgreSQL' },
						]}
						testid="ol-db_type"
					/>
					<TextField
						label={t('openlist.db_table_prefix')}
						uci="openlist.config.db_table_prefix"
						placeholder="x_"
						validate={tablePrefix}
					/>
				</Fields>
				{#if database !== 'sqlite3'}
					<Fields>
						<TextField
							label={t('openlist.db_host')}
							uci="openlist.config.db_host"
							placeholder="127.0.0.1"
							testid="ol-db_host"
						/>
						<TextField
							label={t('openlist.db_port')}
							uci="openlist.config.db_port"
							placeholder={database === 'mysql' ? '3306' : '5432'}
							validate={validators.integer(0, 65535)}
							testid="ol-db_port"
						/>
						<TextField
							label={t('openlist.db_user')}
							uci="openlist.config.db_user"
							autocomplete="off"
						/>
						<TextField
							label={t('openlist.db_pass')}
							uci="openlist.config.db_pass"
							type="password"
							autocomplete="new-password"
						/>
						<TextField label={t('openlist.db_name')} uci="openlist.config.db_name" />
						<TextField
							label={t('openlist.db_ssl_mode')}
							uci="openlist.config.db_ssl_mode"
							placeholder={database === 'mysql' ? 'false' : 'disable'}
							description={t(`openlist.db_ssl_mode_${database}`)}
						/>
					</Fields>
				{/if}
			</Section>
		{:else}
			<Section title={t('openlist.logging')}>
				<Toggle
					label={t('openlist.log_enable')}
					uci="openlist.config.log_enable"
					default={true}
					testid="ol-log_enable"
				/>
				<Fields columns={3}>
					<TextField
						label={t('openlist.log_max_size')}
						uci="openlist.config.log_max_size"
						placeholder="5"
						validate={validators.integer(1, 2147483647)}
					/>
					<TextField
						label={t('openlist.log_max_backups')}
						uci="openlist.config.log_max_backups"
						placeholder="1"
						validate={validators.integer(0, 2147483647)}
					/>
					<TextField
						label={t('openlist.log_max_age')}
						uci="openlist.config.log_max_age"
						placeholder="15"
						validate={validators.integer(0, 2147483647)}
					/>
				</Fields>
				<Toggle
					label={t('openlist.debug')}
					uci="openlist.config.debug"
					description={t('openlist.debug_help')}
					testid="ol-debug"
				/>
			</Section>
			<Section
				title={t('openlist.log')}
				description={log?.truncated ? t('openlist.truncated') : undefined}
			>
				{#if log}
					<Output
						text={log.text}
						label={t('openlist.log')}
						empty={t(log.exists ? 'openlist.empty_log' : 'openlist.no_log')}
						testid="ol-log"
					/>
				{:else}
					<Loading />
				{/if}
			</Section>
		{/if}
	</Tabs>
{:else if !error}
	<Loading />
{/if}
