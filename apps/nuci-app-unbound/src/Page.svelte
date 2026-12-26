<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Unbound: the options /usr/lib/unbound/unbound.sh reads (uci unbound), its include files and counters. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { getLocale, t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DynamicList,
		Fields,
		formatBytes,
		formatDuration,
		formatPercent,
		getNuciContext,
		Loading,
		LogView,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Stat,
		Tabs,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { Save } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import {
		getStats,
		getStatus,
		readConfigFile,
		runService,
		writeConfigFile,
		type UnboundFileContent,
		type UnboundFileName,
		type UnboundStats,
		type UnboundStatus,
	} from './api';
	import {
		counters,
		domainName,
		fitsRequest,
		interfaceName,
		listenPort,
		localDomain,
		parseLog,
		rateLimit,
		zoneServer,
		zoneUrl,
	} from './unbound';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	let tab = $state('general');
	let status = $state<UnboundStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');

	const canEdit = $derived(host.uci.canWrite('unbound'));
	const canControl = $derived(host.hasAccess('nuci-app-unbound', 'write'));
	const main = $derived(uci.sections('unbound', 'unbound')[0]?.['.name']);
	const option = (name: string) => String((main && uci.get('unbound', main, name)) || '');
	const on = (name: string, dflt = '0') =>
		['1', 'on', 'yes', 'true', 'enabled'].includes(option(name) || dflt);
	const manual = $derived(on('manual_conf'));
	const port = $derived(Number(option('listen_port') || 53));

	// With the configuration written by hand, unbound.sh ignores all other options.
	const tabs = $derived([
		{ id: 'general', label: t('app.unbound.tab_general') },
		...(manual
			? []
			: ['resolver', 'local', 'zones'].map((id) => ({
					id,
					label: t(`app.unbound.tab_${id}`),
				}))),
		{ id: 'files', label: t('app.unbound.tab_files') },
		{ id: 'status', label: t('app.unbound.tab_status') },
	]);

	const message = (e: unknown) => String((e as Error).message ?? e);
	const choices = (prefix: string, values: string[]) =>
		values.map((value) => ({ value, label: t(`app.unbound.${prefix}_${value}`) }));

	async function refresh() {
		try {
			status = await getStatus(host);
			error = '';
		} catch (e) {
			error = message(e);
		}
	}
	onMount(() => {
		host.uci.load('unbound').catch((e) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await runService(host, action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	// Counters and local data can be long, so they are read only while shown.
	let stats = $state<UnboundStats | null>(null);
	const figures = $derived(stats ? counters(stats.stats) : null);
	const log = $derived(parseLog(stats?.log ?? ''));
	$effect(() => {
		if (tab !== 'status') return;
		return poll(async () => {
			try {
				stats = await getStats(host);
			} catch (e) {
				error = message(e);
			}
		}, 5000);
	});

	const FILES: UnboundFileName[] = ['srv', 'ext', 'manual', 'generated'];
	let selected = $state<UnboundFileName>('srv');
	/** Files as last read, and the texts edited since. */
	let files = $state<Partial<Record<UnboundFileName, UnboundFileContent>>>({});
	let drafts = $state<Partial<Record<UnboundFileName, string>>>({});
	let saving = $state(false);
	const file = $derived(files[selected]);
	const editable = $derived(canControl && !!file?.writable && !file.truncated);
	const draft = $derived(drafts[selected] ?? file?.content ?? '');
	const tooLong = (text: string) => (fitsRequest(text) ? null : 'app.unbound.file_too_long');

	async function read(name: UnboundFileName) {
		try {
			files[name] = await readConfigFile(host, name);
		} catch (e) {
			error = message(e);
		}
	}
	$effect(() => {
		if (tab === 'files') void read(selected);
	});

	async function save() {
		if (selected === 'generated' || tooLong(draft)) return;
		const name = selected;
		saving = true;
		try {
			const saved = await writeConfigFile(host, name, draft);
			await read(name);
			delete drafts[name];
			toasts.success(t('app.unbound.saved_file', { path: saved.path }));
		} catch (e) {
			toasts.error(t('app.unbound.error_save', { error: message(e) }));
		} finally {
			saving = false;
		}
	}

	const zoneText = (id: string, key: string) => {
		const v = uci.get('unbound', id, key);
		return Array.isArray(v) ? v.join(', ') : String(v ?? '');
	};
	/** What unbound.sh wants before it writes a zone into the configuration. */
	const zoneComplete = (id: string) =>
		zoneText(id, 'zone_name') !== '' &&
		(zoneText(id, 'server') !== '' ||
			(zoneText(id, 'zone_type') !== 'stub_zone' && zoneText(id, 'resolv_conf') === '1') ||
			(zoneText(id, 'zone_type') === 'auth_zone' && zoneText(id, 'url_dir') !== ''));
</script>

{#if !canEdit}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{loadError || error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.unbound.subtitle')}>
	{#if status}
		<ServiceControls
			testid="unbound"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			reload
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#each status?.instances ?? [] as inst (inst.name)}
					{#if inst.pid}<Badge mono>{t('app.unbound.pid', { pid: inst.pid })}</Badge>{/if}
				{/each}
			{/snippet}
		</ServiceControls>
		{#if main && !manual && status.dnsmasq_port === port}
			<Alert kind="warning" testid="unbound-conflict"
				>{t('app.unbound.port_conflict', { port })}</Alert
			>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if main}
	<Tabs {tabs} bind:active={tab}>
		{#snippet children(active)}
			{@const o = `unbound.${main}`}
			{#if active === 'general'}
				<Section title={t('app.unbound.sec_basic')}>
					<Toggle
						label={t('app.unbound.manual_conf')}
						description={t('app.unbound.manual_conf_help')}
						uci="{o}.manual_conf"
						testid="unbound-manual"
					/>
					{#if !manual}
						<Fields>
							<TextField
								label={t('app.unbound.listen_port')}
								description={t('app.unbound.listen_port_help')}
								uci="{o}.listen_port"
								placeholder="53"
								validate={listenPort}
								testid="unbound-port"
							/>
							<Select
								label={t('app.unbound.protocol')}
								uci="{o}.protocol"
								options={choices('protocol', [
									'default',
									'mixed',
									'ip4_only',
									'ip6_only',
									'ip6_local',
									'ip6_prefer',
								])}
								default="mixed"
							/>
							<Toggle
								label={t('app.unbound.localservice')}
								description={t('app.unbound.localservice_help')}
								uci="{o}.localservice"
								default
							/>
							<Toggle
								label={t('app.unbound.interface_auto')}
								description={t('app.unbound.interface_auto_help')}
								uci="{o}.interface_auto"
								default
							/>
							<DynamicList
								label={t('app.unbound.iface_lan')}
								description={t('app.unbound.iface_lan_help')}
								uci="{o}.iface_lan"
								validate={interfaceName}
							/>
							<DynamicList
								label={t('app.unbound.iface_wan')}
								description={t('app.unbound.iface_wan_help')}
								uci="{o}.iface_wan"
								validate={interfaceName}
							/>
							<DynamicList
								label={t('app.unbound.iface_trig')}
								description={t('app.unbound.iface_trig_help')}
								uci="{o}.iface_trig"
								validate={interfaceName}
							/>
						</Fields>
					{/if}
				</Section>
				{#if !manual}
					<Section title={t('app.unbound.sec_monitoring')}>
						<Fields>
							<Select
								label={t('app.unbound.unbound_control')}
								description={t('app.unbound.unbound_control_help')}
								uci="{o}.unbound_control"
								options={choices('ctl', ['0', '1', '2', '3', '4'])}
								default="0"
								testid="unbound-control"
							/>
							<Select
								label={t('app.unbound.verbosity')}
								uci="{o}.verbosity"
								options={choices('verbosity', ['0', '1', '2', '3', '4', '5'])}
								default="1"
							/>
							<Toggle
								label={t('app.unbound.extended_stats')}
								uci="{o}.extended_stats"
							/>
						</Fields>
					</Section>
				{/if}
			{:else if active === 'resolver'}
				<Section title={t('app.unbound.sec_dnssec')}>
					<Fields>
						<Toggle label={t('app.unbound.validator')} uci="{o}.validator" />
						{#if on('validator')}
							<Toggle
								label={t('app.unbound.validator_ntp')}
								description={t('app.unbound.validator_ntp_help')}
								uci="{o}.validator_ntp"
								default
							/>
							<DynamicList
								label={t('app.unbound.domain_insecure')}
								uci="{o}.domain_insecure"
								placeholder="ntp.example.com"
								validate={domainName}
							/>
						{/if}
					</Fields>
				</Section>
				<Section title={t('app.unbound.sec_filter')}>
					<Fields>
						<Select
							label={t('app.unbound.rebind_protection')}
							description={t('app.unbound.rebind_protection_help')}
							uci="{o}.rebind_protection"
							options={choices('rebind', ['0', '1', '2'])}
							default="1"
						/>
						<Toggle
							label={t('app.unbound.rebind_localhost')}
							description={t('app.unbound.rebind_localhost_help')}
							uci="{o}.rebind_localhost"
						/>
						<Toggle
							label={t('app.unbound.hide_binddata')}
							uci="{o}.hide_binddata"
							default
						/>
						<Toggle
							label={t('app.unbound.dns64')}
							description={t('app.unbound.dns64_help')}
							uci="{o}.dns64"
						/>
						{#if on('dns64')}
							<TextField
								label={t('app.unbound.dns64_prefix')}
								uci="{o}.dns64_prefix"
								placeholder="64:ff9b::/96"
								validate={validators.cidr6}
							/>
						{/if}
					</Fields>
				</Section>
				<Section title={t('app.unbound.sec_performance')}>
					<Fields>
						<Select
							label={t('app.unbound.recursion')}
							uci="{o}.recursion"
							options={choices('recursion', ['default', 'passive', 'aggressive'])}
							default="passive"
						/>
						<Select
							label={t('app.unbound.resource')}
							uci="{o}.resource"
							options={choices('resource', [
								'default',
								'tiny',
								'small',
								'medium',
								'large',
							])}
							default="small"
						/>
						{#if ['', 'passive', 'aggressive'].includes(option('recursion'))}
							<Toggle
								label={t('app.unbound.query_minimize')}
								description={t('app.unbound.query_minimize_help')}
								uci="{o}.query_minimize"
							/>
							{#if on('query_minimize')}
								<Toggle
									label={t('app.unbound.query_min_strict')}
									description={t('app.unbound.query_min_strict_help')}
									uci="{o}.query_min_strict"
								/>
							{/if}
						{/if}
						<Toggle
							label={t('app.unbound.num_threads')}
							uci="{o}.num_threads"
							on="2"
							off="1"
							default
						/>
						<TextField
							label={t('app.unbound.edns_size')}
							description={t('app.unbound.edns_size_help')}
							uci="{o}.edns_size"
							placeholder="1232"
							validate={validators.integer(512, 4096)}
						/>
						<TextField
							label={t('app.unbound.ttl_min')}
							description={t('app.unbound.ttl_min_help')}
							uci="{o}.ttl_min"
							placeholder="120"
							validate={validators.integer(0, 1800)}
						/>
						<TextField
							label={t('app.unbound.ttl_neg_max')}
							description={t('app.unbound.seconds')}
							uci="{o}.ttl_neg_max"
							placeholder="1000"
							validate={validators.integer(0, 86400)}
						/>
						<TextField
							label={t('app.unbound.rate_limit')}
							description={t('app.unbound.rate_limit_help')}
							uci="{o}.rate_limit"
							placeholder="0"
							validate={rateLimit}
						/>
					</Fields>
				</Section>
			{:else if active === 'local'}
				<Section title={t('app.unbound.sec_dhcp')}>
					<Fields>
						<Select
							label={t('app.unbound.dhcp_link')}
							description={t('app.unbound.dhcp_link_help')}
							uci="{o}.dhcp_link"
							options={choices('dhcp', ['none', 'dnsmasq', 'odhcpd'])}
							default="none"
						/>
						{#if option('dhcp_link') === 'odhcpd'}
							<Toggle
								label={t('app.unbound.dhcp4_slaac6')}
								description={t('app.unbound.dhcp4_slaac6_help')}
								uci="{o}.dhcp4_slaac6"
							/>
							<Toggle
								label={t('app.unbound.exclude_ipv6_ga')}
								uci="{o}.exclude_ipv6_ga"
							/>
						{/if}
						{#if option('dhcp_link') !== 'dnsmasq'}
							<Select
								label={t('app.unbound.add_extra_dns')}
								description={t('app.unbound.add_extra_dns_help')}
								uci="{o}.add_extra_dns"
								options={choices('extra', ['0', '1', '2', '3'])}
								default="0"
							/>
						{/if}
					</Fields>
				</Section>
				{#if option('dhcp_link') !== 'dnsmasq'}
					<Section title={t('app.unbound.sec_domain')}>
						<Fields>
							<TextField
								label={t('app.unbound.domain')}
								uci="{o}.domain"
								placeholder="lan"
								validate={localDomain}
							/>
							<Select
								label={t('app.unbound.domain_type')}
								uci="{o}.domain_type"
								options={choices('domain', [
									'static',
									'refuse',
									'deny',
									'inform_deny',
									'transparent',
									'typetransparent',
									'inform',
								])}
								default="static"
							/>
							<Select
								label={t('app.unbound.add_local_fqdn')}
								uci="{o}.add_local_fqdn"
								options={choices('fqdn', ['0', '1', '2', '3', '4'])}
								default="0"
							/>
							<Select
								label={t('app.unbound.add_wan_fqdn')}
								uci="{o}.add_wan_fqdn"
								options={choices('fqdn', ['0', '1', '2', '3', '4'])}
								default="0"
							/>
						</Fields>
					</Section>
				{/if}
			{:else if active === 'zones'}
				<Section
					title={t('app.unbound.zones_title')}
					description={t('app.unbound.zones_help')}
				>
					<SectionList
						config="unbound"
						type="zone"
						testid="unbound-zones"
						columns={[
							{
								option: 'zone_name',
								label: t('app.unbound.zone_names'),
								format: (_, id) => zoneText(id, 'zone_name') || '—',
							},
							{
								option: 'zone_type',
								label: t('app.unbound.zone_type'),
								format: (v) => (v ? t(`app.unbound.zone_${String(v)}`) : '—'),
							},
							{
								option: 'server',
								label: t('app.unbound.zone_servers'),
								format: (_, id) =>
									[
										zoneText(id, 'server'),
										zoneText(id, 'resolv_conf') === '1'
											? t('app.unbound.zone_isp')
											: '',
									]
										.filter(Boolean)
										.join(', ') || '—',
							},
							{ option: 'enabled', label: t('app.unbound.zone_state') },
						]}
						defaults={{ enabled: '1', fallback: '1', zone_type: 'forward_zone' }}
						addLabel={t('app.unbound.add_zone')}
						editTitle={t('app.unbound.zone_title')}
						empty={t('app.unbound.no_zones')}
					>
						{#snippet cell(column, id)}
							{#if column.option === 'enabled'}
								{#if zoneText(id, 'enabled') !== '1'}
									<Badge>{t('app.unbound.zone_off')}</Badge>
								{:else if zoneComplete(id)}
									<Badge kind="success">{t('app.unbound.zone_on')}</Badge>
								{:else}
									<Badge kind="warning">{t('app.unbound.zone_incomplete')}</Badge>
								{/if}
							{:else}
								{column.format?.(uci.get('unbound', id, column.option), id)}
							{/if}
						{/snippet}
						{#snippet editor(id)}
							{@const z = `unbound.${id}`}
							{@const type = zoneText(id, 'zone_type')}
							{@const tls =
								type === 'forward_zone' && zoneText(id, 'tls_upstream') === '1'}
							<Fields>
								<Toggle label={t('app.unbound.zone_enabled')} uci="{z}.enabled" />
								<Select
									label={t('app.unbound.zone_type')}
									uci="{z}.zone_type"
									options={choices('zone', [
										'forward_zone',
										'stub_zone',
										'auth_zone',
									])}
								/>
								<DynamicList
									label={t('app.unbound.zone_names')}
									description={t('app.unbound.zone_names_help')}
									uci="{z}.zone_name"
									placeholder="example.com."
									validate={domainName}
									testid="unbound-zone-names"
								/>
								<DynamicList
									label={t('app.unbound.zone_servers')}
									description={t(
										type === 'stub_zone'
											? 'app.unbound.zone_servers_stub'
											: 'app.unbound.zone_servers_help',
									)}
									uci="{z}.server"
									placeholder="192.0.2.53"
									validate={type === 'stub_zone' ? validators.ipaddr : zoneServer}
									testid="unbound-zone-servers"
								/>
								{#if type !== 'stub_zone'}
									<Toggle
										label={t('app.unbound.zone_resolv_conf')}
										uci="{z}.resolv_conf"
									/>
								{/if}
								<Toggle
									label={t('app.unbound.zone_fallback')}
									description={t('app.unbound.zone_fallback_help')}
									uci="{z}.fallback"
									default
								/>
								{#if type === 'forward_zone'}
									<Toggle
										label={t('app.unbound.zone_tls')}
										uci="{z}.tls_upstream"
									/>
								{/if}
								{#if tls}
									<TextField
										label={t('app.unbound.zone_tls_index')}
										description={t('app.unbound.zone_tls_index_help')}
										uci="{z}.tls_index"
										placeholder="dns.example.net"
										validate={domainName}
									/>
									<TextField
										label={t('app.unbound.zone_tls_port')}
										uci="{z}.tls_port"
										placeholder="853"
										validate={validators.port}
									/>
								{:else}
									<TextField
										label={t('app.unbound.zone_port')}
										uci="{z}.port"
										placeholder="53"
										validate={validators.port}
									/>
								{/if}
								{#if type === 'auth_zone'}
									<TextField
										label={t('app.unbound.zone_url_dir')}
										description={t('app.unbound.zone_url_dir_help')}
										uci="{z}.url_dir"
										placeholder="https://www.internic.net/domain/"
										validate={zoneUrl}
									/>
								{:else}
									<Select
										label={t('app.unbound.zone_dns_assist')}
										description={t('app.unbound.zone_dns_assist_help')}
										uci="{z}.dns_assist"
										options={[
											{ value: 'none', label: t('app.unbound.assist_none') },
											...[
												'bind',
												'dnsmasq',
												'https-dns-proxy',
												'ipset-dns',
												'nsd',
											].map((v) => ({ value: v, label: v })),
											{
												value: 'unprotected-loop',
												label: t('app.unbound.assist_loop'),
											},
										]}
										default="none"
									/>
								{/if}
							</Fields>
						{/snippet}
					</SectionList>
				</Section>
			{:else if active === 'files'}
				<Section
					title={t('app.unbound.files_title')}
					description={t('app.unbound.files_help')}
				>
					<Select
						label={t('app.unbound.file_select')}
						bind:value={() => selected, (v) => (selected = v as UnboundFileName)}
						options={choices('file', FILES)}
						testid="unbound-file"
					/>
					{#if file?.truncated}
						<Alert kind="warning">{t('app.unbound.file_truncated')}</Alert>
					{/if}
					{#if !file}
						<Loading />
					{:else if editable}
						<TextArea
							label={file.path}
							value={draft}
							onchange={(v) => (drafts[selected] = v)}
							rows={20}
							validate={tooLong}
							testid="unbound-file-editor"
						/>
						<div>
							<Button
								kind="primary"
								icon={Save}
								busy={saving}
								disabled={draft === file.content || !!tooLong(draft)}
								onclick={save}
								testid="unbound-file-save">{t('app.unbound.save_file')}</Button
							>
						</div>
					{:else}
						<Output
							text={file.content}
							label={file.path}
							empty={t('app.unbound.file_missing')}
							testid="unbound-file-text"
						/>
					{/if}
				</Section>
			{:else if active === 'status'}
				<Section title={t('app.unbound.stats_title')}>
					{#if !stats}
						<Loading />
					{:else if figures}
						<dl>
							<Stat
								label={t('app.unbound.queries')}
								value={figures.queries.toLocaleString(getLocale())}
								testid="unbound-queries"
							/>
							<Stat
								label={t('app.unbound.hits')}
								value={formatPercent(
									figures.queries ? figures.hits / figures.queries : null,
								)}
							/>
							<Stat
								label={t('app.unbound.recursion_time')}
								value={t('app.unbound.ms', {
									ms: Math.round(figures.recursion * 1000),
								})}
							/>
							<Stat
								label={t('app.unbound.cache_size')}
								value={formatBytes(figures.cache)}
							/>
							<Stat
								label={t('app.unbound.uptime')}
								value={formatDuration(figures.uptime)}
							/>
						</dl>
						<Output
							text={stats.stats}
							label={t('app.unbound.counters')}
							testid="unbound-stats-output"
						/>
					{:else}
						<Alert testid="unbound-no-stats"
							>{t(
								!stats.has_control
									? 'app.unbound.no_control'
									: stats.running
										? 'app.unbound.control_off'
										: 'app.unbound.no_stats',
							)}</Alert
						>
					{/if}
				</Section>
				{#if figures && stats}
					<Section
						title={t('app.unbound.local_zones')}
						description={t('app.unbound.local_zones_help')}
					>
						<Output text={stats.local_zones} label={t('app.unbound.local_zones')} />
						<Output text={stats.local_data} label={t('app.unbound.local_data')} />
					</Section>
				{/if}
				{#if stats}
					<Section title={t('app.unbound.syslog')}>
						<LogView lines={log} filename="unbound.log" testid="unbound-log" />
					</Section>
				{/if}
			{/if}
		{/snippet}
	</Tabs>
{:else if uci.isLoaded('unbound')}
	<Alert kind="warning">{t('app.unbound.no_section')}</Alert>
{/if}
