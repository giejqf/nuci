<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Terminal (ttyd): the service, its instances (uci ttyd, staged in
	the host; an apply reloads a running service) and a running terminal in a
	frame, reached at the applied port, not at a staged one.
-->
<script lang="ts">
	import { ExternalLink } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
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
	import { ttydApi, type Status } from './api';
	import {
		bindTo,
		command,
		clientOption,
		credential,
		DEFAULT_PORT,
		file,
		port,
		terminalTarget,
		urlOverride,
	} from './ttyd';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(ttydApi(host));

	let status = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	let selected = $state('');

	const writable = $derived(host.uci.canWrite('ttyd'));
	const on = (v: unknown) => ['1', 'on', 'true', 'yes', 'enabled'].includes(String(v));
	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const instances = $derived(uci.isLoaded('ttyd') ? uci.sections('ttyd', 'ttyd') : []);
	const portOf = (s: string) => String(uci.get('ttyd', s, 'port') ?? '') || DEFAULT_PORT;

	const freePort = $derived.by(() => {
		const used = instances.map((s) => Number(portOf(s['.name'])));
		let p = Number(DEFAULT_PORT);
		while (used.includes(p)) p++;
		return String(p);
	});
	// Two instances cannot share a port, except on different addresses.
	const unusedPort = (section: string) => (v: string) => {
		const where = (s: string) => String(uci.get('ttyd', s, 'interface') ?? '');
		return v !== '0' &&
			!where(section).startsWith('/') &&
			instances.some(
				(s) =>
					s['.name'] !== section &&
					portOf(s['.name']) === (v || DEFAULT_PORT) &&
					where(s['.name']) === where(section),
			)
			? 'app.ttyd.port_used'
			: null;
	};

	/** What runs: the applied options of the instances the init script starts. */
	const applied = (s: string, option: string) => String(uci.getBase('ttyd', s, option) ?? '');
	const terminals = $derived(
		instances
			.map((s) => s['.name'])
			.filter((s) => applied(s, 'command') && on(applied(s, 'enable') || '1')),
	);
	const current = $derived(terminals.includes(selected) ? selected : (terminals[0] ?? ''));
	const target = $derived(
		current
			? terminalTarget(window.location, {
					port: applied(current, 'port'),
					interface: applied(current, 'interface'),
					ssl: on(applied(current, 'ssl')),
					override: applied(current, 'url_override'),
				})
			: null,
	);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('ttyd').catch((e: unknown) => (error = message(e)));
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
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.ttyd.help')}>
	{#if status}
		{@const active = status.instances.filter((i) => i.running).length}
		<ServiceControls
			testid="ttyd"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-ttyd', 'write')}
			busy={busy || uci.busy || status.job.running}
			reload
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if active > 1}<Badge>{t('app.ttyd.active', { count: active })}</Badge>{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	tabs={[
		{ id: 'config', label: t('app.ttyd.instances') },
		{ id: 'terminal', label: t('app.ttyd.terminal') },
	]}
>
	{#snippet children(tab)}
		{#if tab === 'config'}
			{#if uci.isLoaded('ttyd')}
				<Section title={t('app.ttyd.instances')} description={t('app.ttyd.instances_help')}>
					<SectionList
						config="ttyd"
						type="ttyd"
						testid="ttyd-instances"
						addLabel={t('app.ttyd.add')}
						editTitle={t('app.ttyd.instance')}
						empty={t('app.ttyd.no_instances')}
						defaults={{
							enable: '1',
							interface: '@lan',
							port: freePort,
							command: '/bin/login',
						}}
						columns={[
							{
								option: 'port',
								label: t('app.ttyd.port'),
								mono: true,
								format: (v) =>
									v === '0'
										? t('app.ttyd.port_random')
										: String(v || DEFAULT_PORT),
							},
							{
								option: 'interface',
								label: t('app.ttyd.interface'),
								mono: true,
								format: (v) => String(v || t('app.ttyd.interface_all')),
							},
							{ option: 'command', label: t('app.ttyd.command'), mono: true },
							{
								option: 'enable',
								label: t('app.ttyd.enable'),
								format: (v, s) =>
									t(
										on(v ?? '1') && uci.get('ttyd', s, 'command')
											? 'app.ttyd.yes'
											: 'app.ttyd.no',
									),
							},
						]}
						editor={instance}
					/>
				</Section>
			{:else if !error}
				<Loading />
			{/if}
		{:else}
			<Section title={t('app.ttyd.terminal')}>
				{#if terminals.length > 1 || target?.url}
					<div class="flex flex-wrap items-center justify-between gap-3">
						{#if terminals.length > 1}
							<Select
								inline
								label={t('app.ttyd.instance')}
								value={current}
								options={terminals.map((s) => ({
									value: s,
									label: `${applied(s, 'port') || DEFAULT_PORT} · ${applied(s, 'command')}`,
								}))}
								onchange={(v) => (selected = v)}
								testid="ttyd-select"
							/>
						{/if}
						{#if status?.running && target?.url}
							<Button
								href={target.url}
								external
								icon={ExternalLink}
								testid="ttyd-open">{t('app.ttyd.open')}</Button
							>
						{/if}
					</div>
				{/if}
				{#if !status?.running || !target}
					<Alert testid="ttyd-not-running">{t('app.ttyd.not_running')}</Alert>
				{:else}
					{#if target.reason}
						<Alert
							kind={target.reason === 'mixed' ? 'info' : 'warning'}
							testid="ttyd-reason">{t(`app.ttyd.reason.${target.reason}`)}</Alert
						>
					{/if}
					{#if target.embed}
						<iframe
							src={target.url}
							title={t('app.ttyd.terminal')}
							class="border-base-300 rounded-box h-[60vh] min-h-80 w-full border"
							data-testid="ttyd-iframe"
						></iframe>
					{/if}
				{/if}
			</Section>
		{/if}
	{/snippet}
</Tabs>

{#snippet instance(s: string)}
	{@const at = `ttyd.${s}`}
	{@const tls = on(uci.get('ttyd', s, 'ssl'))}
	<Fields>
		<Toggle
			label={t('app.ttyd.enable')}
			uci="{at}.enable"
			default={true}
			testid="ttyd-enable"
		/>
		<Toggle label={t('app.ttyd.once')} uci="{at}.once" description={t('app.ttyd.once_help')} />
		<TextField
			label={t('app.ttyd.command')}
			uci="{at}.command"
			validate={validators.all(validators.required, command)}
			placeholder="/bin/login"
			description={t('app.ttyd.command_help')}
			testid="ttyd-command"
		/>
		<TextField
			label={t('app.ttyd.interface')}
			uci="{at}.interface"
			validate={bindTo}
			placeholder={t('app.ttyd.interface_all')}
			description={t('app.ttyd.interface_help')}
			testid="ttyd-interface"
		/>
		<TextField
			label={t('app.ttyd.port')}
			uci="{at}.port"
			validate={validators.all(port, unusedPort(s))}
			placeholder={DEFAULT_PORT}
			description={t('app.ttyd.port_help')}
			testid="ttyd-port"
		/>
		<TextField
			label={t('app.ttyd.credential')}
			uci="{at}.credential"
			type="password"
			autocomplete="off"
			validate={credential}
			description={t('app.ttyd.credential_help')}
			testid="ttyd-credential"
		/>
		<TextField
			label={t('app.ttyd.max_clients')}
			uci="{at}.max_clients"
			validate={validators.integer(0, 1000)}
			placeholder="0"
			description={t('app.ttyd.max_clients_help')}
		/>
		<TextField
			label={t('app.ttyd.url_override')}
			uci="{at}.url_override"
			validate={urlOverride}
			placeholder="https://router.example/ttyd"
			description={t('app.ttyd.url_override_help')}
			testid="ttyd-url-override"
		/>
		<Toggle
			label={t('app.ttyd.ssl')}
			uci="{at}.ssl"
			description={t('app.ttyd.ssl_help')}
			testid="ttyd-ssl"
		/>
		<Toggle label={t('app.ttyd.ipv6')} uci="{at}.ipv6" />
		{#if tls}
			<TextField
				label={t('app.ttyd.ssl_cert')}
				uci="{at}.ssl_cert"
				validate={validators.all(validators.required, file)}
				placeholder="/etc/ssl/ttyd.crt"
				description={t('app.ttyd.ssl_cert_help')}
				testid="ttyd-ssl-cert"
			/>
			<TextField
				label={t('app.ttyd.ssl_key')}
				uci="{at}.ssl_key"
				validate={validators.all(validators.required, file)}
				placeholder="/etc/ssl/ttyd.key"
				description={t('app.ttyd.ssl_cert_help')}
				testid="ttyd-ssl-key"
			/>
			<TextField
				label={t('app.ttyd.ssl_ca')}
				uci="{at}.ssl_ca"
				validate={file}
				description={t('app.ttyd.ssl_ca_help')}
			/>
		{/if}
		<Toggle
			label={t('app.ttyd.check_origin')}
			uci="{at}.check_origin"
			description={t('app.ttyd.check_origin_help')}
		/>
		<Toggle
			label={t('app.ttyd.url_arg')}
			uci="{at}.url_arg"
			description={t('app.ttyd.url_arg_help')}
		/>
		<TextField
			label={t('app.ttyd.terminal_type')}
			uci="{at}.terminal_type"
			validate={(v) =>
				v === '' || /^[A-Za-z0-9+._-]+$/.test(v) ? null : 'app.ttyd.type_invalid'}
			placeholder="xterm-256color"
		/>
		<TextField
			label={t('app.ttyd.debug')}
			uci="{at}.debug"
			validate={validators.integer(0, 1023)}
			placeholder="7"
			description={t('app.ttyd.debug_help')}
		/>
		<DynamicList
			label={t('app.ttyd.client_option')}
			uci="{at}.client_option"
			validate={clientOption}
			placeholder="fontSize=16"
			description={t('app.ttyd.client_option_help')}
			testid="ttyd-client-options"
		/>
		<!-- ttyd's init script (1.7.7) passes "1" on as the program to start. -->
		{#if on(uci.get('ttyd', s, 'readonly'))}
			<Toggle
				label={t('app.ttyd.readonly')}
				uci="{at}.readonly"
				description={t('app.ttyd.readonly_help')}
				testid="ttyd-readonly"
			/>
		{/if}
	</Fields>
{/snippet}
