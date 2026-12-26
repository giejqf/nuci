<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → WeeChat: a headless IRC client with relay listeners. Its init
	script writes WeeChat's own files from uci weechat and refuses to start on
	anything it does not like; `problems` says so before that happens.
-->
<script lang="ts">
	import { ShieldCheck } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		Fields,
		getNuciContext,
		Loading,
		Modal,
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
	import { weechatApi, type WeechatCert, type WeechatStatus } from './api';
	import {
		certName,
		certNames,
		DEFAULT_CERT,
		listenerProblem,
		LOG_DIR,
		nicks,
		password,
		path,
		plain,
		relayAddress,
		serverAddress,
		serverName,
		type Listener,
	} from './weechat';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(weechatApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-weechat', 'write'));

	let status = $state<WeechatStatus | null>(null);
	let cert = $state<WeechatCert | null>(null);
	let busy = $state(false);
	let generating = $state(false);
	let replacing = $state(false);
	let error = $state('');
	let tab = $state('relay');
	const here = window.location.hostname.replace(/^\[(.*)\]$/, '$1');
	let cn = $state(here);
	let names = $state(here);

	const text = (id: string, option: string) => String(uci.get('weechat', id, option) ?? '');
	const isOn = (id: string, option: string, unset = false) => {
		const v = text(id, option);
		return v === '' ? unset : ['1', 'on', 'true', 'yes', 'enabled'].includes(v);
	};
	const loaded = $derived(uci.isLoaded('weechat'));
	const off = $derived(loaded && uci.getBase('weechat', 'weechat', 'enabled') !== '1');
	const relay = $derived(isOn('weechat', 'relay_enabled'));
	const main = $derived<Listener>({
		port: text('weechat', 'relay_port') || '9000',
		tls: isOn('weechat', 'relay_tls'),
	});
	const listener = (id: string): Listener => ({ port: text(id, 'port'), tls: isOn(id, 'tls') });
	const extra = $derived(
		uci
			.sections('weechat', 'relay')
			.map((s) => s['.name'])
			.filter((id) => isOn(id, 'enabled', true)),
	);
	const listeners = $derived([main, ...extra.map(listener)]);
	const certPath = $derived(text('weechat', 'relay_cert_key') || DEFAULT_CERT);

	const problems = $derived.by(() => {
		const out: string[] = [];
		if (relay) {
			if (text('weechat', 'relay_password').trim() === '')
				out.push(t('app.weechat.problem.password'));
			const wrong = listenerProblem(listeners);
			if (wrong) out.push(t(wrong));
			if (listeners.some((l) => l.tls) && cert?.managed && !cert.exists)
				out.push(t('app.weechat.problem.cert', { path: cert.path }));
		}
		for (const s of uci.sections('weechat', 'server'))
			if (serverName(s['.name']) && isOn(s['.name'], 'enabled', true))
				out.push(
					t('app.weechat.problem.unnamed', { address: text(s['.name'], 'address') }),
				);
		return out;
	});

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('weechat').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	$effect(() => {
		const wanted = certPath;
		api.cert(wanted)
			.then((info) => {
				if (certPath === wanted) cert = info;
			})
			.catch(() => {
				if (certPath === wanted) cert = null;
			});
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

	async function generate() {
		replacing = false;
		generating = true;
		try {
			const made = await api.generate(cn, names, certPath);
			cert = made.cert;
			toasts.success(t('app.weechat.cert.done', { path: made.path }));
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			generating = false;
		}
	}

	const AUTH = ['none', 'nickserv', 'sasl_plain', 'sasl_scram_sha_256', 'sasl_scram_sha_512'];
	const AUTH_LABEL: Record<string, string> = {
		none: t('app.weechat.none'),
		nickserv: 'NickServ',
		sasl_plain: 'SASL PLAIN',
		sasl_scram_sha_256: 'SASL SCRAM-SHA-256',
		sasl_scram_sha_512: 'SASL SCRAM-SHA-512',
	};
	const stateOf = (id: string) =>
		t(isOn(id, 'enabled', true) ? 'app.weechat.on' : 'app.weechat.off');
</script>

{#if !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.weechat.subtitle')}>
	{#if status}
		<ServiceControls
			testid="weechat"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || uci.busy || !!status.job.running}
			blocked={off || problems.length > 0}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.version}
					<Badge mono testid="weechat-version"
						>{t('app.weechat.version', { version: status.version })}</Badge
					>
				{/if}
				{#each status?.instances ?? [] as i (i.name)}
					{#if i.pid}<Badge mono>{t('app.weechat.pid', { pid: i.pid })}</Badge>{/if}
				{/each}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
	{#if loaded}
		<Toggle
			label={t('app.weechat.enabled')}
			description={t('app.weechat.enabled_help')}
			uci="weechat.weechat.enabled"
			testid="weechat-enabled"
		/>
	{/if}
</Section>

{#if problems.length}
	<Alert kind="warning" testid="weechat-problems">
		<p>{t('app.weechat.problems')}</p>
		<ul class="list-disc ps-5">
			{#each problems as problem (problem)}<li>{problem}</li>{/each}
		</ul>
	</Alert>
{/if}

{#if loaded}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'relay', label: t('app.weechat.relay') },
			{ id: 'irc', label: t('app.weechat.servers') },
		]}
	>
		{#if tab === 'relay'}
			<Section title={t('app.weechat.relay')} description={t('app.weechat.relay_help')}>
				<Toggle
					label={t('app.weechat.relay_enabled')}
					uci="weechat.weechat.relay_enabled"
					testid="weechat-relay-enabled"
				/>
				{#if relay}
					<Fields>
						<TextField
							label={t('app.weechat.address')}
							description={t('app.weechat.address_help')}
							uci="weechat.weechat.relay_address"
							validate={relayAddress}
							placeholder="192.168.1.1"
							testid="weechat-relay-address"
						/>
						<TextField
							label={t('app.weechat.port')}
							uci="weechat.weechat.relay_port"
							validate={validators.port}
							placeholder="9000"
							testid="weechat-relay-port"
						/>
						<TextField
							label={t('app.weechat.password')}
							type="password"
							autocomplete="new-password"
							uci="weechat.weechat.relay_password"
							validate={validators.required}
							testid="weechat-relay-password"
						/>
						<Toggle
							label={t('app.weechat.tls')}
							description={t('app.weechat.tls_help')}
							uci="weechat.weechat.relay_tls"
							testid="weechat-relay-tls"
						/>
					</Fields>
				{/if}
			</Section>
			{#if relay}
				<Section title={t('app.weechat.extra')} description={t('app.weechat.extra_help')}>
					<SectionList
						config="weechat"
						type="relay"
						testid="weechat-listeners"
						columns={[
							{ option: 'port', label: t('app.weechat.port'), mono: true },
							{
								option: 'tls',
								label: t('app.weechat.tls'),
								format: (_, id) =>
									t(isOn(id, 'tls') ? 'app.weechat.yes' : 'app.weechat.no'),
							},
							{
								option: 'enabled',
								label: t('app.weechat.state'),
								format: (_, id) => stateOf(id),
							},
						]}
						defaults={{ enabled: '1', port: '9001', tls: main.tls ? '0' : '1' }}
						addLabel={t('app.weechat.add_listener')}
						editTitle={t('app.weechat.listener')}
						empty={t('app.weechat.no_listeners')}
						editor={extraListener}
					/>
				</Section>
			{/if}
			<Section title={t('app.weechat.cert')} description={t('app.weechat.cert.help')}>
				{#if cert}
					<div>
						{#if !cert.managed}
							<Badge testid="weechat-cert-badge"
								>{t('app.weechat.cert.external')}</Badge
							>
						{:else if cert.has_cert && cert.has_key}
							<Badge kind="success" testid="weechat-cert-badge"
								>{t('app.weechat.cert.present')}</Badge
							>
						{:else}
							<Badge
								kind={cert.exists ? 'error' : 'warning'}
								testid="weechat-cert-badge"
								>{t(
									cert.exists
										? 'app.weechat.cert.incomplete'
										: 'app.weechat.cert.missing',
								)}</Badge
							>
						{/if}
					</div>
				{/if}
				<Fields columns={3}>
					<TextField
						label={t('app.weechat.cert.path')}
						uci="weechat.weechat.relay_cert_key"
						validate={path()}
						placeholder={DEFAULT_CERT}
						testid="weechat-cert-path"
					/>
					{#if canControl && cert?.managed}
						<TextField
							label={t('app.weechat.cert.name')}
							bind:value={cn}
							validate={certName}
							testid="weechat-cert-cn"
						/>
						<TextField
							label={t('app.weechat.cert.names')}
							description={t('app.weechat.cert.names_help')}
							bind:value={names}
							validate={certNames}
							testid="weechat-cert-san"
						/>
					{/if}
				</Fields>
				{#if canControl && cert?.managed}
					{#if cert.has_generator}
						<div>
							<Button
								icon={ShieldCheck}
								busy={generating}
								disabled={!!certName(cn) || !!certNames(names)}
								onclick={() => (cert?.exists ? (replacing = true) : generate())}
								testid="weechat-generate-cert"
								>{t('app.weechat.cert.generate')}</Button
							>
						</div>
					{:else}
						<Alert>{t('app.weechat.cert.no_generator')}</Alert>
					{/if}
				{/if}
			</Section>
		{:else}
			<Section title={t('app.weechat.servers')}>
				<SectionList
					config="weechat"
					type="server"
					testid="weechat-servers"
					named={{
						label: t('app.weechat.server_name'),
						placeholder: 'libera',
						validate: serverName,
					}}
					columns={[
						{ option: '.name', label: t('app.weechat.server_name') },
						{
							option: 'address',
							label: t('app.weechat.address'),
							mono: true,
							format: (v, id) => `${v ?? ''}:${text(id, 'port') || '6697'}`,
						},
						{ option: 'nicks', label: t('app.weechat.nicks') },
						{
							option: 'enabled',
							label: t('app.weechat.state'),
							format: (_, id) => stateOf(id),
						},
					]}
					defaults={{
						enabled: '1',
						port: '6697',
						ssl: '1',
						ipv6: 'auto',
						autoconnect: '1',
						auth_method: 'none',
					}}
					addLabel={t('app.weechat.add_server')}
					editTitle={t('app.weechat.server')}
					empty={t('app.weechat.no_servers')}
					editor={server}
				/>
			</Section>
			<Section title={t('app.weechat.logs')}>
				<Fields>
					<Toggle
						label={t('app.weechat.logs_enabled')}
						uci="weechat.weechat.log_enabled"
					/>
					<TextField
						label={t('app.weechat.logs_dir')}
						description={t('app.weechat.logs_help', { dir: LOG_DIR })}
						uci="weechat.weechat.log_dir"
						validate={path(true)}
						placeholder={LOG_DIR}
					/>
				</Fields>
			</Section>
		{/if}
	</Tabs>
{/if}

<Modal bind:open={replacing} title={t('app.weechat.cert.replace')} testid="weechat-replace">
	<p>{t('app.weechat.cert.replace_help', { path: certPath })}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (replacing = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={generate} testid="weechat-replace-confirm"
			>{t('app.weechat.cert.replace')}</Button
		>
	{/snippet}
</Modal>

{#snippet extraListener(id: string)}
	{@const others = extra.filter((x) => x !== id).map(listener)}
	<Fields>
		<TextField
			label={t('app.weechat.port')}
			uci="weechat.{id}.port"
			validate={validators.all(validators.required, validators.port, (v) =>
				listenerProblem([main, ...others, { port: v, tls: isOn(id, 'tls') }]),
			)}
			placeholder="9001"
		/>
		<Toggle label={t('app.weechat.tls')} uci="weechat.{id}.tls" />
		<Toggle label={t('app.weechat.use')} uci="weechat.{id}.enabled" default={true} />
	</Fields>
{/snippet}

{#snippet server(id: string)}
	{@const at = `weechat.${id}`}
	{@const auth = text(id, 'auth_method') || 'none'}
	<Fields>
		<TextField
			label={t('app.weechat.address')}
			uci="{at}.address"
			validate={serverAddress}
			placeholder="irc.libera.chat"
			testid="weechat-server-address"
		/>
		<TextField
			label={t('app.weechat.port')}
			uci="{at}.port"
			validate={validators.port}
			placeholder="6697"
		/>
		<Toggle label={t('app.weechat.tls')} uci="{at}.ssl" default={true} />
		<Select
			label={t('app.weechat.ipv6')}
			uci="{at}.ipv6"
			options={['auto', 'force', 'disable'].map((value) => ({
				value,
				label: t(`app.weechat.ipv6.${value}`),
			}))}
			default="auto"
		/>
		<TextField
			label={t('app.weechat.nicks')}
			description={t('app.weechat.nicks_help')}
			uci="{at}.nicks"
			validate={nicks}
			placeholder="nuci,nuci_"
		/>
		<TextField
			label={t('app.weechat.channels')}
			description={t('app.weechat.channels_help')}
			uci="{at}.autojoin"
			validate={plain}
			placeholder="#openwrt,#openwrt-devel"
		/>
		<TextField label={t('app.weechat.username')} uci="{at}.username" validate={plain} />
		<TextField label={t('app.weechat.realname')} uci="{at}.realname" validate={plain} />
		<Select
			label={t('app.weechat.auth')}
			uci="{at}.auth_method"
			options={AUTH.map((value) => ({ value, label: AUTH_LABEL[value]! }))}
			default="none"
			testid="weechat-server-auth"
		/>
		{#if auth !== 'none'}
			<TextField
				label={t('app.weechat.password')}
				type="password"
				autocomplete="new-password"
				uci="{at}.password"
				validate={password(auth)}
				testid="weechat-server-password"
			/>
		{/if}
		{#if auth.startsWith('sasl')}
			<TextField
				label={t('app.weechat.account')}
				description={t('app.weechat.account_help')}
				uci="{at}.sasl_username"
				validate={text(id, 'nicks') || text(id, 'username')
					? plain
					: validators.all(validators.required, plain)}
			/>
		{/if}
		<Toggle label={t('app.weechat.autoconnect')} uci="{at}.autoconnect" default={true} />
		<Toggle label={t('app.weechat.use')} uci="{at}.enabled" default={true} />
	</Fields>
{/snippet}
