<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → SmartDNS: service, server settings, upstreams, domain rules and list files. -->
<script lang="ts">
	import { Download } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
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
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { smartdnsApi, type SmartdnsAction, type SmartdnsStatus } from './api';
	import Files from './Files.svelte';
	import {
		devices,
		downloadUrl,
		fileName,
		ipset,
		nftset,
		path,
		proxyUrl,
		size,
		speedCheck,
		spkiPin,
		upstream,
		word,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(smartdnsApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-smartdns', 'write'));

	let status = $state<SmartdnsStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let tab = $state('general');

	const MAIN = 'smartdns.@smartdns[0]';
	const RULE = 'smartdns.@domain-rule[0]';
	const { all, integer, port, required } = validators;
	const ttl = integer(0, 2147483647);

	const working = $derived(busy || uci.busy || !!status?.job.running);
	const get = (id: string, key: string) => String(uci.get('smartdns', id, key) ?? '');
	const main = $derived(uci.sections('smartdns', 'smartdns')[0]?.['.name'] ?? '');
	/** The init script starts nothing while this option is off on the router. */
	const switchedOn = $derived(!!main && uci.getBase('smartdns', main, 'enabled') === '1');

	const PROTOCOLS = [
		{ value: 'udp', label: 'UDP' },
		{ value: 'tcp', label: 'TCP' },
		{ value: 'tls', label: 'DNS over TLS' },
		{ value: 'https', label: 'DNS over HTTPS' },
		{ value: 'quic', label: 'DNS over QUIC' },
		{ value: 'h3', label: 'DNS over HTTP/3' },
	];
	const BLOCK = [
		{ value: 'none', label: t('app.smartdns.rules.block_none') },
		{ value: 'all', label: t('app.smartdns.rules.block_all') },
		{ value: 'ipv4', label: 'IPv4' },
		{ value: 'ipv6', label: 'IPv6' },
	];
	const DOWNLOADS = [
		{ value: 'list', label: t('app.smartdns.downloads.list'), dir: '/etc/smartdns/domain-set' },
		{ value: 'config', label: t('app.smartdns.downloads.config'), dir: '/etc/smartdns/conf.d' },
		{ value: 'ip-set', label: t('app.smartdns.downloads.ip_set'), dir: '/etc/smartdns/ip-set' },
		{ value: 'other', label: t('app.smartdns.downloads.other'), dir: '/etc/smartdns/download' },
	];
	/** Checks and rules the second server can leave out: uci suffix, label. */
	const SKIP = [
		['no_speed_check', 'no_speed'],
		['no_cache', 'no_cache'],
		['no_rule_addr', 'no_address'],
		['no_rule_nameserver', 'no_nameserver'],
		['no_rule_ipset', 'no_ipset'],
		['no_rule_soa', 'no_soa'],
		['no_dualstack_selection', 'no_dualstack'],
		['no_ip_alias', 'no_alias'],
	];

	/** "192.0.2.53:5353", "[2001:db8::53]:853"; a URL has its own port. */
	function address(ip: string, portNumber: string): string {
		if (!ip || !portNumber || ip.includes('/')) return ip || '—';
		return ip.includes(':') ? `[${ip}]:${portNumber}` : `${ip}:${portNumber}`;
	}

	const plain = (values: string[]) => values.map((v) => ({ value: v, label: v }));
	const withDefault = (values: string[]) => [
		{ value: '', label: t('app.smartdns.default') },
		...plain(values),
	];
	const yesNo = [
		{ value: '', label: t('app.smartdns.default') },
		{ value: 'yes', label: t('app.smartdns.on') },
		{ value: 'no', label: t('app.smartdns.off') },
	];
	const onOff = (value: unknown, unset: boolean) =>
		t((value === undefined ? unset : value === '1') ? 'app.smartdns.on' : 'app.smartdns.off');
	const weekday = (day: number) =>
		new Intl.DateTimeFormat(host.locale, { weekday: 'long', timeZone: 'UTC' }).format(
			Date.UTC(2023, 0, 1 + day),
		);
	const days = [
		{ value: '*', label: t('app.smartdns.downloads.daily') },
		...[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: weekday(d) })),
	];
	const hours = Array.from({ length: 24 }, (_, h) => ({
		value: String(h),
		label: `${String(h).padStart(2, '0')}:00`,
	}));

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('smartdns').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: SmartdnsAction) {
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

{#if !host.uci.canWrite('smartdns')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.smartdns.subtitle')}>
	{#if status}
		<ServiceControls
			testid="smartdns"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={working}
			reload
			blocked={!switchedOn}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('app.smartdns.pid', { pid: status.pid })}</Badge
					>{/if}
			{/snippet}
		</ServiceControls>
		{#if status.installed && uci.isLoaded('smartdns') && !switchedOn}
			<Alert testid="smartdns-switched-off">{t('app.smartdns.switched_off')}</Alert>
		{/if}
		{#if status.dnsmasq_forwarded === false}
			<Alert kind="warning">{t('app.smartdns.dnsmasq_mismatch')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('smartdns')}
	<Tabs
		bind:active={tab}
		tabs={['general', 'answers', 'upstreams', 'rules', 'second', 'files'].map((id) => ({
			id,
			label: t(`app.smartdns.tab.${id}`),
		}))}
	>
		{#if tab === 'general'}{@render general()}
		{:else if tab === 'answers'}{@render answers()}
		{:else if tab === 'upstreams'}{@render upstreams()}
		{:else if tab === 'rules'}{@render rules()}
		{:else if tab === 'second'}{@render second()}
		{:else}<Files {host} />{/if}
	</Tabs>
{/if}

{#snippet general()}
	<Section title={t('app.smartdns.tab.general')}>
		<Fields>
			<Toggle
				label={t('app.smartdns.enabled')}
				uci="{MAIN}.enabled"
				testid="smartdns-enabled"
			/>
			<Toggle
				label={t('app.smartdns.auto_dnsmasq')}
				description={t('app.smartdns.auto_dnsmasq_help')}
				uci="{MAIN}.auto_set_dnsmasq"
				default={true}
				testid="smartdns-auto-dnsmasq"
			/>
			<TextField
				label={t('app.smartdns.server_name')}
				uci="{MAIN}.server_name"
				placeholder="smartdns"
				validate={word}
				testid="smartdns-server-name"
			/>
			<TextField
				label={t('app.smartdns.port')}
				description={t('app.smartdns.port_help')}
				uci="{MAIN}.port"
				placeholder="53"
				validate={port}
				testid="smartdns-port"
			/>
			<Toggle
				label={t('app.smartdns.local_hostnames')}
				uci="{MAIN}.resolve_local_hostnames"
				default={true}
			/>
		</Fields>
	</Section>
	<Section title={t('app.smartdns.network.title')}>
		<Fields>
			<Toggle label={t('app.smartdns.network.tcp')} uci="{MAIN}.tcp_server" default={true} />
			<Toggle
				label={t('app.smartdns.network.ipv6')}
				uci="{MAIN}.ipv6_server"
				default={true}
			/>
			<Toggle label={t('app.smartdns.network.bind')} uci="{MAIN}.bind_device" />
			<TextField
				label={t('app.smartdns.network.devices')}
				description={t('app.smartdns.network.devices_help')}
				uci="{MAIN}.bind_device_name"
				placeholder="br-lan"
				validate={devices}
			/>
			<TextField
				label={t('app.smartdns.network.proxy')}
				description={t('app.smartdns.network.proxy_help')}
				uci="{MAIN}.proxy_server"
				placeholder="socks5://127.0.0.1:1080"
				validate={proxyUrl}
			/>
			<TextField
				label={t('app.smartdns.network.flags')}
				uci="{MAIN}.server_flags"
				placeholder="-no-cache"
			/>
		</Fields>
	</Section>
	<Section title={t('app.smartdns.log.title')}>
		<Fields>
			<Select
				label={t('app.smartdns.log.level')}
				uci="{MAIN}.log_level"
				options={withDefault(['debug', 'info', 'notice', 'warn', 'error', 'fatal', 'off'])}
			/>
			<Select
				label={t('app.smartdns.log.output')}
				uci="{MAIN}.log_output_mode"
				options={[
					{ value: '', label: t('app.smartdns.log.to_file') },
					{ value: 'syslog', label: t('app.smartdns.log.to_syslog') },
				]}
			/>
			{#if get(main, 'log_output_mode') !== 'syslog'}
				<TextField
					label={t('app.smartdns.log.file')}
					uci="{MAIN}.log_file"
					placeholder="/var/log/smartdns/smartdns.log"
					validate={path}
				/>
				<TextField
					label={t('app.smartdns.log.size')}
					uci="{MAIN}.log_size"
					placeholder="64K"
					validate={size}
				/>
				<TextField
					label={t('app.smartdns.log.count')}
					uci="{MAIN}.log_num"
					placeholder="1"
					validate={integer(0, 1024)}
				/>
			{/if}
			<Toggle label={t('app.smartdns.log.coredump')} uci="{MAIN}.coredump" />
		</Fields>
	</Section>
{/snippet}

{#snippet answers()}
	<Section title={t('app.smartdns.answers.title')}>
		<Fields>
			<TextField
				label={t('app.smartdns.speed_check')}
				description={t('app.smartdns.speed_check_help')}
				uci="{MAIN}.speed_check_mode"
				placeholder="ping,tcp:80,tcp:443"
				validate={speedCheck}
				testid="smartdns-speed-check"
			/>
			<Select
				label={t('app.smartdns.answers.mode')}
				uci="{MAIN}.response_mode"
				options={[
					{ value: '', label: t('app.smartdns.default') },
					{ value: 'first-ping', label: t('app.smartdns.answers.first_ping') },
					{ value: 'fastest-ip', label: t('app.smartdns.answers.fastest_ip') },
					{
						value: 'fastest-response',
						label: t('app.smartdns.answers.fastest_response'),
					},
				]}
			/>
			<Toggle
				label={t('app.smartdns.answers.dualstack')}
				uci="{MAIN}.dualstack_ip_selection"
			/>
			<TextField
				label={t('app.smartdns.answers.dns64')}
				uci="{MAIN}.dns64"
				placeholder="64:ff9b::/96"
				validate={validators.cidr6}
			/>
			<Toggle label={t('app.smartdns.no_aaaa')} uci="{MAIN}.force_aaaa_soa" />
			<Toggle
				label={t('app.smartdns.no_https')}
				uci="{MAIN}.force_https_soa"
				default={true}
			/>
			<TextField
				label={t('app.smartdns.answers.ipset_no_speed')}
				uci="{MAIN}.ipset_no_speed"
				placeholder="#4:bypass"
				validate={ipset}
			/>
			<TextField
				label={t('app.smartdns.answers.nftset_no_speed')}
				uci="{MAIN}.nftset_no_speed"
				placeholder="#4:inet#fw4#bypass"
				validate={nftset}
			/>
		</Fields>
	</Section>
	<Section title={t('app.smartdns.cache.title')}>
		<Fields>
			<TextField
				label={t('app.smartdns.cache.size')}
				description={t('app.smartdns.cache.size_help')}
				uci="{MAIN}.cache_size"
				validate={integer(-1, 10000000)}
			/>
			<Toggle label={t('app.smartdns.cache.persist')} uci="{MAIN}.cache_persist" />
			<Toggle label={t('app.smartdns.cache.prefetch')} uci="{MAIN}.prefetch_domain" />
			<Toggle
				label={t('app.smartdns.cache.expired')}
				uci="{MAIN}.serve_expired"
				default={true}
			/>
			<TextField label={t('app.smartdns.cache.ttl')} uci="{MAIN}.rr_ttl" validate={ttl} />
			<TextField
				label={t('app.smartdns.cache.ttl_min')}
				uci="{MAIN}.rr_ttl_min"
				placeholder="600"
				validate={ttl}
			/>
			<TextField
				label={t('app.smartdns.cache.ttl_max')}
				uci="{MAIN}.rr_ttl_max"
				validate={ttl}
			/>
			<TextField
				label={t('app.smartdns.cache.ttl_reply')}
				uci="{MAIN}.rr_ttl_reply_max"
				validate={ttl}
			/>
		</Fields>
	</Section>
{/snippet}

{#snippet upstreams()}
	<Section title={t('app.smartdns.tab.upstreams')} description={t('app.smartdns.upstreams.help')}>
		<SectionList
			config="smartdns"
			type="server"
			testid="smartdns-servers"
			columns={[
				{ option: 'name', label: t('app.smartdns.name') },
				{
					option: 'ip',
					mono: true,
					label: t('app.smartdns.upstreams.address'),
					format: (_, id) => address(get(id, 'ip'), get(id, 'port')),
				},
				{
					option: 'type',
					label: t('app.smartdns.upstreams.type'),
					format: (v) =>
						PROTOCOLS.find((p) => p.value === (v ?? 'udp'))?.label ?? String(v),
				},
				{ option: 'server_group', label: t('app.smartdns.group') },
				{
					option: 'enabled',
					label: t('app.smartdns.state'),
					format: (v) => onOff(v, true),
				},
			]}
			defaults={{ enabled: '1', type: 'udp' }}
			addLabel={t('app.smartdns.upstreams.add')}
			editTitle={t('app.smartdns.upstreams.edit')}
			empty={t('app.smartdns.upstreams.empty')}
			editor={server}
		/>
	</Section>
{/snippet}

{#snippet server(id: string)}
	{@const at = `smartdns.${id}`}
	{@const type = get(id, 'type') || 'udp'}
	{@const encrypted = type !== 'udp' && type !== 'tcp'}
	{@const web = type === 'https' || type === 'h3'}
	<Fields>
		<TextField
			label={t('app.smartdns.name')}
			uci="{at}.name"
			validate={required}
			testid="smartdns-server-label"
		/>
		<Toggle label={t('app.smartdns.use')} uci="{at}.enabled" default={true} />
		<Select
			label={t('app.smartdns.upstreams.type')}
			uci="{at}.type"
			options={PROTOCOLS}
			default="udp"
			testid="smartdns-server-type"
		/>
		<TextField
			label={t(web ? 'app.smartdns.upstreams.url' : 'app.smartdns.upstreams.address')}
			uci="{at}.ip"
			placeholder={web ? 'https://dns.example/dns-query' : '192.0.2.53'}
			validate={all(required, upstream(type))}
			testid="smartdns-server-address"
		/>
		{#if !web}
			<TextField
				label={t('app.smartdns.port_plain')}
				uci="{at}.port"
				placeholder={encrypted ? '853' : '53'}
				validate={port}
				testid="smartdns-server-port"
			/>
		{/if}
		<TextField
			label={t('app.smartdns.group')}
			description={t('app.smartdns.upstreams.group_help')}
			uci="{at}.server_group"
			validate={word}
		/>
		<Toggle
			label={t('app.smartdns.upstreams.exclude_default')}
			uci="{at}.exclude_default_group"
		/>
		<Toggle label={t('app.smartdns.upstreams.fallback')} uci="{at}.fallback" />
		{#if encrypted}
			<TextField
				label={t('app.smartdns.upstreams.sni')}
				uci="{at}.host_name"
				placeholder="dns.example"
				validate={validators.hostname}
			/>
			<TextField
				label={t('app.smartdns.upstreams.verify')}
				uci="{at}.tls_host_verify"
				placeholder="dns.example"
				validate={validators.hostname}
			/>
			{#if web}
				<TextField
					label={t('app.smartdns.upstreams.http_host')}
					uci="{at}.http_host"
					placeholder="dns.example"
					validate={validators.hostname}
				/>
			{/if}
			<TextField
				label={t('app.smartdns.upstreams.spki')}
				uci="{at}.spki_pin"
				validate={spkiPin}
			/>
			<Toggle
				label={t('app.smartdns.upstreams.no_verify')}
				description={t('app.smartdns.upstreams.no_verify_help')}
				uci="{at}.no_check_certificate"
			/>
		{/if}
		<Toggle label={t('app.smartdns.upstreams.blacklist')} uci="{at}.blacklist_ip" />
		<Toggle label={t('app.smartdns.upstreams.proxy')} uci="{at}.use_proxy" />
		<TextField
			label={t('app.smartdns.upstreams.mark')}
			uci="{at}.set_mark"
			validate={integer(0, 4294967295)}
		/>
		<TextField label={t('app.smartdns.upstreams.args')} uci="{at}.addition_arg" />
	</Fields>
{/snippet}

<!-- What happens to the domains of a list: the same options for every list. -->
{#snippet treatment(at: string)}
	<TextField label={t('app.smartdns.group')} uci="{at}.server_group" validate={word} />
	<TextField
		label={t('app.smartdns.speed_check')}
		uci="{at}.speed_check_mode"
		placeholder="ping,tcp:80,tcp:443"
		validate={speedCheck}
	/>
	<Select
		label={t('app.smartdns.answers.dualstack')}
		uci="{at}.dualstack_ip_selection"
		options={yesNo}
	/>
	<Toggle label={t('app.smartdns.no_aaaa')} uci="{at}.force_aaaa_soa" />
	<TextField
		label={t('app.smartdns.ipset')}
		uci="{at}.ipset_name"
		placeholder="#4:streaming"
		validate={ipset}
	/>
	<TextField
		label={t('app.smartdns.nftset')}
		uci="{at}.nftset_name"
		placeholder="#4:inet#fw4#streaming"
		validate={nftset}
	/>
	<TextField label={t('app.smartdns.rules.flags')} uci="{at}.addition_flag" />
{/snippet}

{#snippet rules()}
	<Section
		title={t('app.smartdns.rules.forwarding')}
		description={t('app.smartdns.rules.forwarding_help')}
	>
		<Fields>
			{@render treatment(RULE)}
		</Fields>
	</Section>
	<Section title={t('app.smartdns.rules.lists')} description={t('app.smartdns.rules.lists_help')}>
		<SectionList
			config="smartdns"
			type="domain-rule-list"
			testid="smartdns-lists"
			movable
			columns={[
				{ option: 'name', label: t('app.smartdns.name') },
				{ option: 'domain_list_file', mono: true, label: t('app.smartdns.rules.file') },
				{
					option: 'block_domain_type',
					label: t('app.smartdns.rules.block'),
					format: (v) => BLOCK.find((b) => b.value === (v ?? 'none'))?.label ?? String(v),
				},
				{ option: 'server_group', label: t('app.smartdns.group') },
				{
					option: 'enabled',
					label: t('app.smartdns.state'),
					format: (v) => onOff(v, false),
				},
			]}
			defaults={{ enabled: '1', block_domain_type: 'none' }}
			addLabel={t('app.smartdns.rules.add')}
			editTitle={t('app.smartdns.rules.edit')}
			empty={t('app.smartdns.rules.empty')}
			editor={list}
		/>
	</Section>
	<Section
		title={t('app.smartdns.downloads.title')}
		description={t('app.smartdns.downloads.help')}
	>
		{#snippet actions()}
			{#if canControl}
				<Button
					icon={Download}
					disabled={working || !uci.sections('smartdns', 'download-file').length}
					onclick={() => void run('updatefiles')}
					testid="smartdns-updatefiles">{t('app.smartdns.downloads.now')}</Button
				>
			{/if}
		{/snippet}
		<SectionList
			config="smartdns"
			type="download-file"
			testid="smartdns-downloads"
			columns={[
				{ option: 'name', label: t('app.smartdns.downloads.name') },
				{
					option: 'type',
					label: t('app.smartdns.downloads.type'),
					format: (v) => DOWNLOADS.find((d) => d.value === v)?.label ?? '—',
				},
				{ option: 'url', mono: true, label: t('app.smartdns.downloads.url') },
			]}
			defaults={{ type: 'list' }}
			addLabel={t('app.smartdns.downloads.add')}
			editTitle={t('app.smartdns.downloads.edit')}
			empty={t('app.smartdns.downloads.empty')}
			editor={download}
		/>
		<Fields columns={3}>
			<Toggle
				label={t('app.smartdns.downloads.auto')}
				uci="{MAIN}.enable_auto_update"
				testid="smartdns-auto-update"
			/>
			{#if get(main, 'enable_auto_update') === '1'}
				<Select
					label={t('app.smartdns.downloads.day')}
					uci="{MAIN}.auto_update_week_time"
					options={days}
					default="*"
				/>
				<Select
					label={t('app.smartdns.downloads.hour')}
					uci="{MAIN}.auto_update_day_time"
					options={hours}
					default="5"
				/>
			{/if}
		</Fields>
	</Section>
{/snippet}

{#snippet list(id: string)}
	{@const at = `smartdns.${id}`}
	<Fields>
		<TextField label={t('app.smartdns.name')} uci="{at}.name" validate={required} />
		<Toggle label={t('app.smartdns.use')} uci="{at}.enabled" />
		<TextField
			label={t('app.smartdns.rules.file')}
			description={t('app.smartdns.rules.file_help')}
			uci="{at}.domain_list_file"
			placeholder="/etc/smartdns/domain-set/ads.list"
			validate={all(required, path)}
		/>
		<Select
			label={t('app.smartdns.rules.block')}
			uci="{at}.block_domain_type"
			options={BLOCK}
			default="none"
		/>
		{@render treatment(at)}
	</Fields>
{/snippet}

{#snippet download(id: string)}
	{@const at = `smartdns.${id}`}
	{@const kind = DOWNLOADS.find((d) => d.value === get(id, 'type'))}
	<Fields>
		<TextField
			label={t('app.smartdns.downloads.name')}
			description={kind ? t('app.smartdns.downloads.stored', { dir: kind.dir }) : undefined}
			uci="{at}.name"
			placeholder="ads.list"
			validate={all(required, fileName)}
		/>
		<Select
			label={t('app.smartdns.downloads.type')}
			uci="{at}.type"
			options={DOWNLOADS}
			placeholder="—"
		/>
		<TextField
			label={t('app.smartdns.downloads.url')}
			uci="{at}.url"
			type="url"
			placeholder="https://example.com/ads.list"
			validate={all(required, downloadUrl)}
		/>
		<Toggle label={t('app.smartdns.upstreams.proxy')} uci="{at}.use_proxy" />
	</Fields>
{/snippet}

{#snippet second()}
	<Section title={t('app.smartdns.tab.second')} description={t('app.smartdns.second.help')}>
		<Fields>
			<Toggle
				label={t('app.smartdns.second.enabled')}
				uci="{MAIN}.seconddns_enabled"
				testid="smartdns-second-enabled"
			/>
			<Toggle
				label={t('app.smartdns.network.tcp')}
				uci="{MAIN}.seconddns_tcp_server"
				default={true}
			/>
			<TextField
				label={t('app.smartdns.port')}
				uci="{MAIN}.seconddns_port"
				placeholder="6553"
				validate={port}
			/>
			<TextField
				label={t('app.smartdns.group')}
				uci="{MAIN}.seconddns_server_group"
				validate={word}
			/>
			<TextField
				label={t('app.smartdns.ipset')}
				uci="{MAIN}.seconddns_ipset_name"
				placeholder="#4:streaming"
				validate={ipset}
			/>
			<TextField
				label={t('app.smartdns.nftset')}
				uci="{MAIN}.seconddns_nftset_name"
				placeholder="#4:inet#fw4#streaming"
				validate={nftset}
			/>
			<Toggle label={t('app.smartdns.no_aaaa')} uci="{MAIN}.seconddns_force_aaaa_soa" />
			<Toggle label={t('app.smartdns.no_https')} uci="{MAIN}.seconddns_force_https_soa" />
			{#each SKIP as [option, label] (option)}
				<Toggle label={t(`app.smartdns.second.${label}`)} uci="{MAIN}.seconddns_{option}" />
			{/each}
			<TextField
				label={t('app.smartdns.network.flags')}
				uci="{MAIN}.seconddns_server_flags"
				placeholder="-no-cache"
			/>
		</Fields>
	</Section>
{/snippet}
