<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Radicale3: the CalDAV/CardDAV server's service state, its users
	and its settings (uci radicale3, rendered to an ini file by the init script).
-->
<script lang="ts">
	import { ExternalLink } from '@lucide/svelte';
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
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { radicale3Api, type HashMethod, type Radicale3Status } from './api';
	import { draftSections } from './sections.svelte';
	import Users from './Users.svelte';
	import {
		absolutePath,
		charset,
		decimal,
		hostPort,
		isVolatile,
		tlsProtocols,
		webLink,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(radicale3Api(host));
	const writable = $derived(host.uci.canWrite('radicale3'));

	let status = $state<Radicale3Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	let tab = $state('server');

	const loaded = $derived(uci.isLoaded('radicale3'));
	const staged = (section: string, key: string) => asString(uci.get('radicale3', section, key));
	const committed = (section: string, key: string) => uci.getBase('radicale3', section, key);

	const choices = (values: readonly string[], label: (value: string) => string) =>
		values.map((value) => ({ value, label: label(value) }));

	const ssl = $derived(staged('server', 'ssl') === '1');
	const authType = $derived(staged('auth', 'type') || 'htpasswd');
	/** The init script compares plain text unless told otherwise. */
	const hashedAsPlain = $derived(
		authType === 'htpasswd' &&
			(staged('auth', 'htpasswd_encryption') || 'plain') === 'plain' &&
			uci
				.sections('radicale3', 'user')
				.some((u) =>
					/^\$(apr1|5|6|2[aby])\$/.test(asString(u.password as string | undefined)),
				),
	);
	const folder = $derived(staged('storage', 'filesystem_folder'));
	// From the applied configuration: a staged port has no listener yet.
	const web = $derived(
		webLink(
			asList(committed('server', 'host')),
			asString(committed('server', 'ssl')) === '1',
			window.location.hostname,
		),
	);
	const webOff = $derived(asString(committed('web', 'type')) === 'none');

	const methods = $derived<HashMethod[]>([
		'sha512',
		'sha256',
		'md5',
		...(status?.capabilities.bcrypt ? (['bcrypt'] as const) : []),
		'plain',
	]);
	const levels = ['trace', 'debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert'];

	// Settings Radicale refuses to start with: older pages (and LuCI) offered them.
	const broken = $derived([
		...(staged('server', 'ciphers') ? [{ section: 'server', option: 'ciphers' }] : []),
		...(staged('rights', 'type') === 'none' ? [{ section: 'rights', option: 'type' }] : []),
	]);

	draftSections('radicale3', 'section', [
		'server',
		'auth',
		'rights',
		'storage',
		'web',
		'headers',
		'encoding',
		'logging',
	]);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('radicale3').catch((e) => (error = String((e as Error).message ?? e)));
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
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if status?.custom_config}
	<Alert kind="warning" testid="radicale3-custom">{t('app.radicale3.customConfig')}</Alert>
{/if}
{#each broken as { section, option } (option)}
	<Alert kind="error" testid="radicale3-broken-{option}">
		{t('app.radicale3.broken', {
			option: `${section}.${option}`,
			value: staged(section, option),
		})}
		{#snippet actions()}
			{#if writable}
				<Button onclick={() => uci.set('radicale3', section, option, null)}
					>{t('app.radicale3.removeOption')}</Button
				>
			{/if}
		{/snippet}
	</Alert>
{/each}

<Section title={t('ui.service.title')} description={t('app.radicale3.subtitle')}>
	{#if status}
		<ServiceControls
			testid="radicale3"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-radicale3', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('app.radicale3.pid', { pid: status.pid })}</Badge
					>{/if}
			{/snippet}
			{#if status.running && web && !webOff}
				<Button href={web} external icon={ExternalLink} testid="radicale3-open-web"
					>{t('app.radicale3.openWeb')}</Button
				>
			{/if}
		</ServiceControls>
		{#if loaded && !web}<Alert testid="radicale3-loopback"
				>{t('app.radicale3.loopbackNote')}</Alert
			>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded}
	<Tabs
		bind:active={tab}
		tabs={['server', 'auth', 'storage', 'web'].map((id) => ({
			id,
			label: t(`app.radicale3.tab.${id}`),
		}))}
	>
		{#if tab === 'server'}
			<Section title={t('app.radicale3.server.title')}>
				<Fields>
					<DynamicList
						label={t('app.radicale3.server.host')}
						uci="radicale3.server.host"
						placeholder="192.168.1.1:5232"
						validate={hostPort}
						description={t('app.radicale3.server.hostHelp')}
						testid="radicale3-hosts"
					/>
				</Fields>
				<Fields columns={3}>
					<TextField
						label={t('app.radicale3.server.maxConnections')}
						uci="radicale3.server.max_connections"
						placeholder="8"
						validate={validators.integer(0, 65535)}
						description={t('app.radicale3.server.maxConnectionsHelp')}
						testid="radicale3-max-connections"
					/>
					<TextField
						label={t('app.radicale3.server.maxContentLength')}
						uci="radicale3.server.max_content_length"
						placeholder="100000000"
						validate={validators.integer(1, 4294967296)}
						testid="radicale3-max-length"
					/>
					<TextField
						label={t('app.radicale3.server.timeout')}
						uci="radicale3.server.timeout"
						placeholder="30"
						validate={decimal}
						description={t('app.radicale3.server.timeoutHelp')}
						testid="radicale3-timeout"
					/>
				</Fields>
			</Section>
			<Section title={t('app.radicale3.tls.title')} description={t('app.radicale3.tls.help')}>
				{#if status && !status.capabilities.ssl}
					<Alert kind="warning">{t('app.radicale3.tls.missing')}</Alert>
				{/if}
				<Toggle
					label={t('app.radicale3.tls.enable')}
					uci="radicale3.server.ssl"
					readonly={!ssl && status?.capabilities.ssl === false}
					testid="radicale3-ssl"
				/>
				{#if ssl}
					<Fields>
						<TextField
							label={t('app.radicale3.tls.certificate')}
							uci="radicale3.server.certificate"
							placeholder="/etc/ssl/radicale.cert.pem"
							validate={absolutePath}
							testid="radicale3-certificate"
						/>
						<TextField
							label={t('app.radicale3.tls.key')}
							uci="radicale3.server.key"
							placeholder="/etc/ssl/radicale.key.pem"
							validate={absolutePath}
							testid="radicale3-key"
						/>
						<TextField
							label={t('app.radicale3.tls.ca')}
							uci="radicale3.server.certificate_authority"
							validate={absolutePath}
							description={t('app.radicale3.tls.caHelp')}
						/>
						<TextField
							label={t('app.radicale3.tls.protocol')}
							uci="radicale3.server.protocol"
							placeholder="ALL -SSLv3 -TLSv1 -TLSv1.1"
							validate={tlsProtocols}
							description={t('app.radicale3.tls.protocolHelp')}
							testid="radicale3-protocol"
						/>
					</Fields>
				{/if}
			</Section>
		{:else if tab === 'auth'}
			<Section title={t('app.radicale3.auth.title')}>
				<Fields>
					<Select
						label={t('app.radicale3.auth.type')}
						uci="radicale3.auth.type"
						default="htpasswd"
						options={choices(
							[
								'htpasswd',
								'http_x_remote_user',
								'http_remote_user',
								'remote_user',
								'none',
								'denyall',
							],
							(v) => t(`app.radicale3.auth.type.${v}`),
						)}
						testid="radicale3-auth-type"
					/>
					{#if authType === 'htpasswd'}
						<Select
							label={t('app.radicale3.auth.encryption')}
							uci="radicale3.auth.htpasswd_encryption"
							default="plain"
							options={choices(['autodetect', ...methods], (v) =>
								t(`app.radicale3.method.${v}`),
							)}
							description={t('app.radicale3.auth.encryptionHelp')}
							testid="radicale3-auth-encryption"
						/>
						<TextField
							label={t('app.radicale3.auth.filename')}
							uci="radicale3.auth.htpasswd_filename"
							placeholder="/etc/radicale3/users"
							validate={absolutePath}
							description={t('app.radicale3.auth.filenameHelp')}
							testid="radicale3-auth-file"
						/>
					{/if}
					<TextField
						label={t('app.radicale3.auth.realm')}
						uci="radicale3.auth.realm"
						placeholder="Radicale - Password Required"
						testid="radicale3-realm"
					/>
					<TextField
						label={t('app.radicale3.auth.delay')}
						uci="radicale3.auth.delay"
						placeholder="1"
						validate={decimal}
					/>
				</Fields>
				{#if hashedAsPlain}
					<Alert kind="warning" testid="radicale3-hashed"
						>{t('app.radicale3.auth.hashed')}</Alert
					>
				{/if}
				{#if authType === 'none'}
					<Alert kind="warning">{t('app.radicale3.auth.open')}</Alert>
				{/if}
			</Section>
			{#if authType === 'htpasswd' && !staged('auth', 'htpasswd_filename')}
				<Users {methods} {writable} encrypt={api.encrypt} />
			{/if}
		{:else if tab === 'storage'}
			<Section title={t('app.radicale3.storage.title')}>
				{#if isVolatile(folder)}
					<Alert kind="warning" testid="radicale3-volatile"
						>{t('app.radicale3.storage.volatile')}</Alert
					>
				{/if}
				<Fields>
					<TextField
						label={t('app.radicale3.storage.folder')}
						uci="radicale3.storage.filesystem_folder"
						placeholder="/var/radicale3/data"
						validate={absolutePath}
						description={t('app.radicale3.storage.folderHelp')}
						testid="radicale3-storage-folder"
					/>
					<Select
						label={t('app.radicale3.storage.type')}
						uci="radicale3.storage.type"
						default="multifilesystem"
						options={choices(['multifilesystem', 'multifilesystem_nolock'], (v) =>
							t(`app.radicale3.storage.type.${v}`),
						)}
					/>
					<TextField
						label={t('app.radicale3.storage.maxSyncAge')}
						uci="radicale3.storage.max_sync_token_age"
						placeholder="2592000"
						validate={validators.integer(0)}
					/>
					<TextField
						label={t('app.radicale3.storage.hook')}
						uci="radicale3.storage.hook"
						description={t('app.radicale3.storage.hookHelp')}
					/>
				</Fields>
			</Section>
			<Section title={t('app.radicale3.rights.title')}>
				<Fields>
					<Select
						label={t('app.radicale3.rights.type')}
						uci="radicale3.rights.type"
						default="owner_only"
						options={choices(
							['owner_only', 'owner_write', 'authenticated', 'from_file'],
							(v) => t(`app.radicale3.rights.type.${v}`),
						)}
						testid="radicale3-rights-type"
					/>
					{#if staged('rights', 'type') === 'from_file'}
						<TextField
							label={t('app.radicale3.rights.file')}
							uci="radicale3.rights.file"
							placeholder="/etc/radicale/rights"
							validate={absolutePath}
							testid="radicale3-rights-file"
						/>
					{/if}
				</Fields>
			</Section>
		{:else}
			<Section title={t('app.radicale3.web.title')}>
				<Fields>
					<Toggle
						label={t('app.radicale3.web.enable')}
						uci="radicale3.web.type"
						on="internal"
						off="none"
						default={true}
						testid="radicale3-web"
					/>
					<TextField
						label={t('app.radicale3.web.cors')}
						uci="radicale3.headers.cors"
						placeholder="https://calendar.example.org"
						description={t('app.radicale3.web.corsHelp')}
					/>
					<TextField
						label={t('app.radicale3.web.encRequest')}
						uci="radicale3.encoding.request"
						placeholder="utf-8"
						validate={charset}
					/>
					<TextField
						label={t('app.radicale3.web.encStock')}
						uci="radicale3.encoding.stock"
						placeholder="utf-8"
						validate={charset}
					/>
				</Fields>
			</Section>
			<Section title={t('app.radicale3.logging.title')}>
				<Fields>
					<Select
						label={t('app.radicale3.logging.level')}
						uci="radicale3.logging.level"
						default="info"
						options={choices(levels, (v) => v)}
						testid="radicale3-log-level"
					/>
					<Toggle
						label={t('app.radicale3.logging.maskPasswords')}
						uci="radicale3.logging.mask_passwords"
						default={true}
						testid="radicale3-mask-passwords"
					/>
				</Fields>
			</Section>
		{/if}
	</Tabs>
{:else if !error}
	<Loading />
{/if}
