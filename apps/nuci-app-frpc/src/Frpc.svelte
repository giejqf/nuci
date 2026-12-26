<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → frp client: service state, the server connection and the proxies
	(frpc's uci "conf" sections; an apply restarts frpc), the proxies' state from
	frpc's local admin API, and its log.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Fields,
		getNuciContext,
		Loading,
		LogView,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		validators,
		type LogLine,
		type ServiceAction,
		type Validator,
	} from '@nuci/ui';
	import { onMount, type ComponentProps } from 'svelte';
	import { frpcApi, type Status } from './api';
	import {
		domainList,
		domains,
		endpoint,
		hostOrIp,
		LOG_LEVELS,
		proxyName,
		stateKind,
		subdomain,
		TYPES,
	} from './frpc';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(frpcApi(host));

	type Column = ComponentProps<typeof SectionList>['columns'][number];

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');

	const writable = $derived(host.uci.canWrite('frpc'));
	const loaded = $derived(uci.isLoaded('frpc'));
	const hasCommon = $derived(loaded && !!uci.getSection('frpc', 'common'));
	const { all, required, port } = validators;

	const get = (s: string, option: string) => String(uci.get('frpc', s, option) ?? '');
	const typeOf = (s: string) => get(s, 'type') || 'tcp';
	const nameOf = (s: string) => get(s, 'name') || s;
	const web = (s: string) => ['http', 'https'].includes(typeOf(s));

	/** frpc keeps one proxy per name: a second one replaces the first. */
	const uniqueName =
		(section: string): Validator =>
		(v) =>
			uci
				.sections('frpc', 'conf')
				.some((s) => s['.name'] !== section && s['.name'] !== 'common' && s.name === v)
				? 'frpc.name_taken'
				: null;
	/** The server needs a domain or a subdomain to tell web proxies apart. */
	const needsDomain =
		(section: string): Validator =>
		(v) =>
			v || get(section, 'subdomain') ? null : 'frpc.domain_required';

	const adminOn = $derived(loaded && !!uci.get('frpc', 'common', 'admin_port'));
	function setAdmin(on: boolean) {
		uci.set('frpc', 'common', 'admin_addr', on ? '127.0.0.1' : null);
		uci.set('frpc', 'common', 'admin_port', on ? '7400' : null);
	}

	const log = $derived<LogLine[]>(
		(st?.log ?? []).map((l, i) => ({
			key: i,
			time: l.time ?? '',
			level: LOG_LEVELS[l.level ?? 'I'] ?? 6,
			msg: l.text,
		})),
	);
	const proxyState = (s: string) => st?.proxies?.find((p) => p.name === nameOf(s));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error)?.message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('frpc').catch((e) => (error = String((e as Error)?.message ?? e)));
		// Every status request adds two lines to frpc's own log: not more often.
		return poll(refresh, 10_000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			// The job, then frpc's login to the server.
			for (let i = 0; i < 15 && (i < 2 || st?.job.running); i++) {
				await new Promise((done) => setTimeout(done, 1000));
				await refresh();
			}
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('frpc.help')}>
	{#if st}
		<ServiceControls
			testid="frpc"
			running={st.running}
			enabled={st.enabled}
			canControl={host.hasAccess('nuci-app-frpc', 'write')}
			busy={busy || uci.busy || st.job.running}
			rc={st.job.rc}
			onaction={run}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if hasCommon}
	<Section title={t('frpc.server')} description={t('frpc.server_help')}>
		<Fields>
			<TextField
				label={t('frpc.server_addr')}
				uci="frpc.common.server_addr"
				validate={all(required, hostOrIp)}
				testid="frpc-server"
			/>
			<TextField
				label={t('frpc.server_port')}
				uci="frpc.common.server_port"
				validate={port}
				placeholder="7000"
				testid="frpc-server-port"
			/>
			<TextField
				label={t('frpc.token')}
				uci="frpc.common.token"
				type="password"
				description={t('frpc.token_help')}
				testid="frpc-token"
			/>
			<TextField
				label={t('frpc.user')}
				uci="frpc.common.user"
				description={t('frpc.user_help')}
			/>
			<Select
				label={t('frpc.protocol')}
				uci="frpc.common.protocol"
				options={[
					{ value: 'tcp', label: 'TCP' },
					{ value: 'kcp', label: 'KCP' },
					{ value: 'quic', label: 'QUIC' },
					{ value: 'websocket', label: 'WebSocket' },
					{ value: 'wss', label: 'WebSocket (TLS)' },
				]}
				default="tcp"
			/>
			<Toggle
				label={t('frpc.tls')}
				uci="frpc.common.tls_enable"
				on="true"
				off="false"
				default={true}
				description={t('frpc.tls_help')}
			/>
			<Toggle
				label={t('frpc.keep_trying')}
				uci="frpc.common.login_fail_exit"
				on="false"
				off="true"
				default={false}
				description={t('frpc.keep_trying_help')}
				testid="frpc-keep-trying"
			/>
			<Toggle
				label={t('frpc.admin')}
				checked={adminOn}
				readonly={!writable}
				description={t('frpc.admin_help')}
				testid="frpc-admin"
				onchange={setAdmin}
			/>
		</Fields>
	</Section>
{/if}

{#if loaded}
	<Section title={t('frpc.proxies')} description={t('frpc.proxies_help')}>
		<SectionList
			config="frpc"
			type="conf"
			filter={(s) => s !== 'common'}
			testid="frpc-proxies"
			addLabel={t('frpc.add')}
			editTitle={t('frpc.proxy')}
			empty={t('frpc.proxies_empty')}
			defaults={{ type: 'tcp', local_ip: '127.0.0.1' }}
			columns={[
				{ option: 'name', label: t('frpc.name'), format: (_v, s) => nameOf(s) },
				{
					option: 'type',
					label: t('frpc.type'),
					format: (_v, s) => typeOf(s).toUpperCase(),
				},
				{
					option: 'local_port',
					label: t('frpc.local'),
					format: (v, s) => endpoint(get(s, 'local_ip') || '127.0.0.1', String(v ?? '')),
					mono: true,
				},
				{
					option: 'remote_port',
					label: t('frpc.remote'),
					format: (v, s) =>
						web(s)
							? domains(get(s, 'custom_domains'), get(s, 'subdomain'))
							: String(v ?? '—'),
					mono: true,
				},
				{ option: 'name', key: 'state', label: t('frpc.state') },
			]}
			{cell}
			{editor}
		/>
		{#if st?.running && !st.admin}
			<Alert>{t('frpc.no_admin')}</Alert>
		{/if}
	</Section>
{/if}

{#if log.length}
	<Section title={t('frpc.log')}>
		<LogView lines={log} filename="frpc.log" testid="frpc-log" />
	</Section>
{/if}

{#snippet cell(column: Column, s: string, text: string)}
	{#if column.key === 'state'}
		{@const p = proxyState(s)}
		{#if p}
			<span class="inline-flex flex-wrap items-center gap-x-2">
				<Badge kind={stateKind(p.status)}
					>{t(`frpc.state.${p.status.replaceAll(' ', '_')}`)}</Badge
				>
				{#if p.error}<span class="text-error text-xs">{p.error}</span>{/if}
			</span>
		{:else if st?.running && st.proxies}
			{t('frpc.state.none')}
		{:else}
			—
		{/if}
	{:else}
		{text}
	{/if}
{/snippet}

{#snippet editor(s: string)}
	{@const type = typeOf(s)}
	<Fields>
		<TextField
			label={t('frpc.name')}
			uci="frpc.{s}.name"
			validate={all(required, proxyName, uniqueName(s))}
			description={t('frpc.name_help')}
			testid="frpc-proxy-name"
		/>
		<Select
			label={t('frpc.type')}
			uci="frpc.{s}.type"
			options={TYPES.map((x) => ({ value: x, label: t(`frpc.type.${x}`) }))}
			testid="frpc-proxy-type"
		/>
		<TextField
			label={t('frpc.local_ip')}
			uci="frpc.{s}.local_ip"
			validate={hostOrIp}
			placeholder="127.0.0.1"
		/>
		<TextField
			label={t('frpc.local_port')}
			uci="frpc.{s}.local_port"
			validate={all(required, port)}
			testid="frpc-proxy-local-port"
		/>
		{#if type === 'tcp' || type === 'udp'}
			<TextField
				label={t('frpc.remote_port')}
				uci="frpc.{s}.remote_port"
				validate={all(required, port)}
				description={t('frpc.remote_port_help')}
				testid="frpc-proxy-remote-port"
			/>
		{:else if web(s)}
			<TextField
				label={t('frpc.custom_domains')}
				uci="frpc.{s}.custom_domains"
				validate={all(needsDomain(s), domainList)}
				description={t('frpc.custom_domains_help')}
			/>
			<TextField
				label={t('frpc.subdomain')}
				uci="frpc.{s}.subdomain"
				validate={subdomain}
				description={t('frpc.subdomain_help')}
			/>
		{:else}
			<TextField
				label={t('frpc.sk')}
				uci="frpc.{s}.sk"
				type="password"
				validate={required}
				description={t('frpc.sk_help')}
			/>
		{/if}
		<Toggle label={t('frpc.encryption')} uci="frpc.{s}.use_encryption" on="true" off="false" />
		<Toggle
			label={t('frpc.compression')}
			uci="frpc.{s}.use_compression"
			on="true"
			off="false"
		/>
	</Fields>
{/snippet}
