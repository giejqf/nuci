<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → Policy routing: pbr's service state (gateways, errors and
	warnings of the last run), the routing and DNS policies, the global
	settings (uci "pbr", staged in the host; an apply reloads the running
	service) and pbr's own status report.
-->
<script lang="ts">
	import { RefreshCw } from '@lucide/svelte';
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
		type SelectOption,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { pbrApi, type Message, type Report, type Status } from './api';
	import {
		destinations,
		deviceName,
		dnsTarget,
		interfaceName,
		mark,
		MESSAGES,
		ports,
		protocolHint,
		sources,
	} from './pbr';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(pbrApi(host));

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	let tab = $state('policies');
	let report = $state<Report | null>(null);

	const loaded = $derived(uci.isLoaded('pbr'));
	const uplink = $derived(option('config', 'uplink_interface') || 'wan');
	/** Started by hand, no error reported, and still not routing anything. */
	const waiting = $derived(
		!!st &&
			!st.running &&
			!st.job.running &&
			!st.errors.length &&
			/pbr (re)?start$/.test(st.job.command ?? ''),
	);

	const text = (e: unknown) => String((e as Error)?.message ?? e);
	// The rest shows its code; errorNoUplinkInterfaceHint is only a web address.
	// pbr repeats a message for every rule it concerns.
	const messages = (list: Message[]) => [
		...new Set(
			list
				.filter((m) => m.code !== 'errorNoUplinkInterfaceHint')
				.map((m) =>
					MESSAGES.has(m.code)
						? t(`pbr.msg.${m.code}`, { info: m.info })
						: m.info
							? t('pbr.msg.unknown', { code: m.code, info: m.info })
							: m.code,
				),
		),
	];

	async function refresh() {
		try {
			const jobRan = st?.job.running;
			st = await api.status();
			error = '';
			// Starting and enabling also change pbr's own `enabled` option.
			if (jobRan && !st.job.running) await host.uci.load('pbr');
			if (report?.running) report = await api.report(false);
		} catch (e) {
			error = text(e);
		}
	}

	async function loadReport() {
		try {
			report = await api.report(true);
		} catch (e) {
			toasts.error(text(e));
		}
	}
	$effect(() => {
		if (tab === 'report') void loadReport();
	});

	onMount(() => {
		host.uci.load('pbr').catch((e) => (error = text(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(text(e));
		} finally {
			busy = false;
		}
	}

	function option(section: string, name: string): string {
		const v = uci.get('pbr', section, name);
		return Array.isArray(v) ? v.join(' ') : String(v ?? '');
	}
	// The choices, plus the stored value when it is not one of them.
	const withCurrent = (options: SelectOption[], current: string): SelectOption[] =>
		current === '' || options.some((o) => o.value === current)
			? options
			: [...options, { value: current, label: current }];

	const targets = $derived((st?.interfaces ?? []).map((n) => ({ value: n, label: n })));
	const gatewayNames = $derived(
		(st?.interfaces ?? []).filter((n) => !/^(ignore|tor|xray_.*)$/.test(n)),
	);
	const resolverMissing = $derived(
		!!st &&
			!st.platform.dnsmasq_nftset &&
			option('config', 'resolver_set') === 'dnsmasq.nftset',
	);
	const PROTOCOLS = [
		{ value: 'tcp', label: 'TCP' },
		{ value: 'udp', label: 'UDP' },
		{ value: 'tcp udp', label: 'TCP + UDP' },
		{ value: 'sctp', label: 'SCTP' },
		{ value: 'dccp', label: 'DCCP' },
		{ value: 'udplite', label: 'UDP-Lite' },
	];
	const isAll = (proto: string) => ['', 'all', 'auto'].includes(proto);
	const protocolName = (proto: string) =>
		isAll(proto)
			? t('pbr.proto.all')
			: (PROTOCOLS.find((p) => p.value === proto)?.label ?? proto);
	const protocols = (current: string) =>
		withCurrent(
			[{ value: isAll(current) ? current : '', label: t('pbr.proto.all') }, ...PROTOCOLS],
			current,
		);

	/** What a policy may match besides the source address; it needs one of the four. */
	const OTHERS = ['src_port', 'dest_addr', 'dest_port'];
	const name = validators.all(validators.required, (v) =>
		v.length <= 64 ? null : 'pbr.name_invalid',
	);
	/** Addresses and ports; the protocol says something about the ports only. */
	const traffic = (s: string, side: 'src' | 'dest') => {
		const port = option(s, `${side}_port`);
		const proto = option(s, 'proto');
		return join(
			option(s, `${side}_addr`),
			port && (isAll(proto) ? port : `${protocolName(proto)} ${port}`),
		);
	};
	const join = (...parts: string[]) => parts.filter(Boolean).join(' · ') || '—';
	const yes = (v: unknown) => t(v === undefined || String(v) !== '0' ? 'pbr.yes' : 'pbr.no');
</script>

{#if loaded && !host.uci.canWrite('pbr')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('pbr.help')}>
	{#if st}
		<ServiceControls
			testid="pbr"
			running={st.running}
			enabled={st.boot && st.enabled}
			installed={st.installed}
			canControl={host.hasAccess('nuci-app-pbr', 'write')}
			busy={busy || uci.busy || st.job.running}
			rc={st.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if st?.version}<Badge mono>{t('pbr.version', { version: st.version })}</Badge
					>{/if}
			{/snippet}
		</ServiceControls>
		{#each [{ kind: 'error' as const, title: t('pbr.errors'), list: messages(st.errors) }, { kind: 'warning' as const, title: t('pbr.warnings'), list: messages(st.warnings) }] as group (group.kind)}
			{#if group.list.length}
				<Alert kind={group.kind} testid="pbr-{group.kind}s">
					{#if group.list.length === 1}
						{group.list[0]}
					{:else}
						{group.title}
						<ul class="mt-1 list-disc pl-5">
							{#each group.list as line, i (i)}<li>{line}</li>{/each}
						</ul>
					{/if}
				</Alert>
			{/if}
		{/each}
		{#if waiting}<Alert kind="warning" testid="pbr-waiting">{t('pbr.not_active')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if st?.running}
	<Section title={t('pbr.gateways')} description={t('pbr.gateways_help')}>
		<DataTable
			testid="pbr-gateways"
			caption={t('pbr.gateways')}
			rows={st.gateways}
			rowKey={(g) => g.name}
			empty={t('pbr.no_gateways')}
			columns={[
				{ key: 'name', label: t('pbr.interface') },
				{ key: 'device_ipv4', label: t('pbr.device'), mono: true },
				{ key: 'gateway', label: t('pbr.gateway'), mono: true },
				{ key: 'mark', label: t('pbr.mark'), mono: true },
			]}
		>
			{#snippet cell(g, col)}
				{#if col.key === 'name'}
					<span class="inline-flex flex-wrap items-center gap-2"
						>{g.name}{#if g.default}<Badge>{t('pbr.default')}</Badge>{/if}</span
					>
				{:else if col.key === 'gateway'}
					{join(
						g.device_ipv4 && g.gateway_ipv4,
						g.device_ipv6 && g.gateway_ipv6 !== '::0' ? g.gateway_ipv6 : '',
					)}
				{:else if col.key === 'mark'}
					{g.mark || '—'}
				{:else}
					{join(g.device_ipv4, g.device_ipv6 === g.device_ipv4 ? '' : g.device_ipv6)}
				{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

{#if loaded}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'policies', label: t('pbr.policies') },
			{ id: 'settings', label: t('pbr.settings') },
			{ id: 'report', label: t('pbr.report') },
		]}
	>
		{#if tab === 'policies'}
			<Section title={t('pbr.policies')} description={t('pbr.policies_help')}>
				<!-- pbr adds its rules in this order, and the first match wins. -->
				<SectionList
					config="pbr"
					type="policy"
					testid="pbr-policies"
					addLabel={t('pbr.add_policy')}
					editTitle={t('pbr.policy')}
					empty={t('pbr.no_policies')}
					defaults={{
						enabled: '1',
						interface: gatewayNames.find((n) => n !== uplink) ?? uplink,
					}}
					columns={[
						{ option: 'name', label: t('pbr.name') },
						{
							option: 'src_addr',
							label: t('pbr.source'),
							format: (_v, s) => traffic(s, 'src'),
						},
						{
							option: 'dest_addr',
							label: t('pbr.destination'),
							format: (_v, s) => traffic(s, 'dest'),
						},
						{ option: 'interface', label: t('pbr.interface') },
						{ option: 'enabled', label: t('pbr.enabled'), format: yes },
					]}
					movable
					editor={policy}
				/>
			</Section>
			<Section title={t('pbr.dns_policies')} description={t('pbr.dns_policies_help')}>
				<SectionList
					config="pbr"
					type="dns_policy"
					testid="pbr-dns-policies"
					addLabel={t('pbr.add_dns_policy')}
					editTitle={t('pbr.dns_policy')}
					empty={t('pbr.no_dns_policies')}
					defaults={{ enabled: '1' }}
					columns={[
						{ option: 'name', label: t('pbr.name') },
						{ option: 'src_addr', label: t('pbr.source'), mono: true },
						{
							option: 'dest_dns',
							label: t('pbr.dest_dns'),
							format: (_v, s) =>
								join(option(s, 'dest_dns'), option(s, 'dest_dns_port')),
						},
						{ option: 'enabled', label: t('pbr.enabled'), format: yes },
					]}
					editor={dnsPolicy}
				/>
			</Section>
		{:else if tab === 'settings'}
			{@render settings()}
		{:else}
			<Section title={t('pbr.report')} description={t('pbr.report_help')}>
				{#snippet actions()}
					<Button
						icon={RefreshCw}
						kind="ghost"
						busy={!report || report.running}
						onclick={loadReport}
						testid="pbr-report-refresh">{t('ui.refresh')}</Button
					>
				{/snippet}
				{#if report && !report.running}
					<Output
						text={report.output}
						label={t('pbr.report')}
						empty={t('pbr.report_empty')}
						testid="pbr-report"
					/>
				{:else}
					<Loading />
				{/if}
			</Section>
		{/if}
	</Tabs>
{/if}

{#snippet policy(s: string)}
	{@const at = `pbr.${s}`}
	{@const hint = protocolHint(
		option(s, 'proto'),
		!!option(s, 'src_port') || !!option(s, 'dest_port'),
	)}
	<Fields>
		<TextField label={t('pbr.name')} uci="{at}.name" validate={name} testid="pbr-policy-name" />
		<Toggle
			label={t('pbr.enabled')}
			uci="{at}.enabled"
			default={true}
			testid="pbr-policy-enabled"
		/>
		<Select
			label={t('pbr.interface')}
			uci="{at}.interface"
			options={withCurrent(targets, option(s, 'interface'))}
			placeholder={t('pbr.choose')}
			description={t('pbr.interface_help')}
			testid="pbr-policy-interface"
		/>
		<Select
			label={t('pbr.protocol')}
			uci="{at}.proto"
			options={protocols(option(s, 'proto'))}
			testid="pbr-policy-proto"
		/>
		{#if hint}<Alert kind="warning" testid="pbr-policy-hint">{t(hint)}</Alert>{/if}
		<TextField
			label={t('pbr.src_addr')}
			uci="{at}.src_addr"
			validate={(v) =>
				sources(v) ??
				(v.trim() || OTHERS.some((o) => option(s, o)) ? null : 'pbr.policy_incomplete')}
			placeholder="192.168.1.20"
			description={t('pbr.src_addr_help')}
			testid="pbr-policy-src-addr"
			wide
		/>
		<TextField
			label={t('pbr.dest_addr')}
			uci="{at}.dest_addr"
			validate={destinations}
			placeholder="203.0.113.0/24"
			description={t('pbr.dest_addr_help')}
			testid="pbr-policy-dest-addr"
			wide
		/>
		<TextField
			label={t('pbr.src_port')}
			uci="{at}.src_port"
			validate={ports}
			description={t('pbr.ports_help')}
			testid="pbr-policy-src-port"
		/>
		<TextField
			label={t('pbr.dest_port')}
			uci="{at}.dest_port"
			validate={ports}
			description={t('pbr.ports_help')}
			testid="pbr-policy-dest-port"
		/>
		<Select
			label={t('pbr.chain')}
			uci="{at}.chain"
			options={withCurrent(
				['prerouting', 'forward', 'output'].map((c) => ({ value: c, label: c })),
				option(s, 'chain'),
			)}
			placeholder="prerouting"
			description={t('pbr.chain_help')}
		/>
	</Fields>
{/snippet}

{#snippet dnsPolicy(s: string)}
	{@const at = `pbr.${s}`}
	<Fields>
		<TextField label={t('pbr.name')} uci="{at}.name" validate={name} testid="pbr-dns-name" />
		<Toggle
			label={t('pbr.enabled')}
			uci="{at}.enabled"
			default={true}
			testid="pbr-dns-enabled"
		/>
		<TextField
			label={t('pbr.src_addr')}
			uci="{at}.src_addr"
			validate={validators.all(validators.required, sources)}
			placeholder="192.168.1.20"
			description={t('pbr.src_addr_help')}
			testid="pbr-dns-src-addr"
		/>
		<TextField
			label={t('pbr.dest_dns')}
			uci="{at}.dest_dns"
			validate={validators.all(validators.required, dnsTarget(st?.interfaces ?? []))}
			placeholder="9.9.9.9"
			description={t('pbr.dest_dns_help')}
			testid="pbr-dns-dest"
		/>
		<TextField
			label={t('pbr.dest_dns_port')}
			uci="{at}.dest_dns_port"
			validate={validators.port}
			placeholder="53"
		/>
	</Fields>
{/snippet}

{#snippet settings()}
	<Section title={t('pbr.settings')} description={t('pbr.settings_help')}>
		<Fields>
			<Toggle
				label={t('pbr.strict_enforcement')}
				uci="pbr.config.strict_enforcement"
				default={true}
				description={t('pbr.strict_help')}
				testid="pbr-strict-enforcement"
			/>
			<Toggle
				label={t('pbr.ipv6')}
				uci="pbr.config.ipv6_enabled"
				description={t('pbr.ipv6_help')}
				testid="pbr-ipv6"
			/>
			<Select
				label={t('pbr.resolver_set')}
				uci="pbr.config.resolver_set"
				options={withCurrent(
					[
						{ value: 'none', label: t('pbr.resolver.none') },
						...(st?.platform.dnsmasq_nftset
							? [{ value: 'dnsmasq.nftset', label: t('pbr.resolver.nftset') }]
							: []),
					],
					option('config', 'resolver_set'),
				).map((o) =>
					o.value === 'dnsmasq.nftset' ? { ...o, label: t('pbr.resolver.nftset') } : o,
				)}
				placeholder={t('pbr.resolver.none')}
				description={t(resolverMissing ? 'pbr.resolver_missing' : 'pbr.resolver_help')}
				testid="pbr-resolver"
			/>
			<Select
				label={t('pbr.icmp_interface')}
				uci="pbr.config.icmp_interface"
				options={withCurrent(
					[
						{ value: '', label: t('pbr.no_change') },
						...gatewayNames.map((n) => ({ value: n, label: n })),
					],
					option('config', 'icmp_interface'),
				)}
				description={t('pbr.icmp_help')}
			/>
			<DynamicList
				label={t('pbr.supported_interface')}
				uci="pbr.config.supported_interface"
				description={t('pbr.supported_help')}
				validate={interfaceName}
				testid="pbr-supported"
			/>
			<DynamicList
				label={t('pbr.ignored_interface')}
				uci="pbr.config.ignored_interface"
				description={t('pbr.ignored_help')}
				validate={interfaceName}
				testid="pbr-ignored"
			/>
			<Select
				label={t('pbr.verbosity')}
				uci="pbr.config.verbosity"
				options={['0', '1', '2'].map((v) => ({
					value: v,
					label: t(`pbr.verbosity.${v}`),
				}))}
				placeholder={t('pbr.verbosity.2')}
				description={t('pbr.verbosity_help')}
				testid="pbr-verbosity"
			/>
			<Toggle
				label={t('pbr.counters')}
				uci="pbr.config.nft_rule_counter"
				description={t('pbr.counters_help')}
				testid="pbr-counters"
			/>
		</Fields>
	</Section>

	<Section title={t('pbr.uplink')} description={t('pbr.uplink_card_help')}>
		<Fields>
			<TextField
				label={t('pbr.uplink_interface')}
				uci="pbr.config.uplink_interface"
				validate={interfaceName}
				placeholder="wan"
				description={t('pbr.uplink_help')}
			/>
			<TextField
				label={t('pbr.uplink_interface6')}
				uci="pbr.config.uplink_interface6"
				validate={interfaceName}
				placeholder="wan6"
			/>
			<DynamicList
				label={t('pbr.lan_device')}
				uci="pbr.config.lan_device"
				validate={deviceName}
				placeholder="br-lan"
				description={t('pbr.lan_device_help')}
			/>
			<TextField
				label={t('pbr.boot_delay')}
				uci="pbr.config.procd_boot_trigger_delay"
				validate={validators.integer(1000, 10000)}
				placeholder="5000"
				description={t('pbr.boot_delay_help')}
			/>
			<TextField
				label={t('pbr.uplink_mark')}
				uci="pbr.config.uplink_mark"
				validate={mark}
				placeholder="00010000"
				description={t('pbr.mark_help')}
			/>
			<TextField
				label={t('pbr.fw_mask')}
				uci="pbr.config.fw_mask"
				validate={mark}
				placeholder="00ff0000"
				testid="pbr-mask"
			/>
			<TextField
				label={t('pbr.priority')}
				uci="pbr.config.uplink_ip_rules_priority"
				validate={validators.integer(99, 32765)}
				placeholder="30000"
				description={t('pbr.priority_help')}
			/>
		</Fields>
	</Section>

	{#if gatewayNames.length}
		<Section title={t('pbr.dscp')} description={t('pbr.dscp_help')}>
			<Fields columns={3}>
				{#each gatewayNames as n (n)}
					<TextField
						label={t('pbr.dscp_tag', { name: n })}
						uci="pbr.config.{n}_dscp"
						validate={validators.integer(1, 63)}
						testid="pbr-dscp-{n}"
					/>
				{/each}
			</Fields>
		</Section>
	{/if}
{/snippet}
