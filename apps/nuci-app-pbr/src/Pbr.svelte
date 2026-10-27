<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → Policy routing: pbr's service state (running, gateways, errors
	and warnings of the last run), its global settings, the routing policies
	and the DNS policies (uci "policy" and "dns_policy" sections, staged in
	the host; an apply reloads the running service) and start/stop/enable
	(nuci.pbr service, a job).
-->
<script lang="ts">
	import { Play, RotateCw, Square } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		asList,
		DataTable,
		DynamicList,
		getNuciContext,
		poll,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		toasts,
		validators,
		type SelectOption,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { pbrApi, type Action, type Message, type Report, type Status } from './api';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(pbrApi(host));

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let report = $state<Report | null>(null);
	let reportOpen = $state(false);
	const canRun = $derived(host.hasAccess('nuci-app-pbr', 'write'));
	const working = $derived(busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('pbr'));
	const hasConfig = $derived(loaded && !!uci.getSection('pbr', 'config'));

	// Messages the service reports by code; others show the code and its detail.
	const KNOWN = new Set([
		'errorConfigValidation',
		'errorNoNft',
		'errorResolverNotSupported',
		'errorServiceDisabled',
		'errorNoUplinkGateway',
		'errorNoUplinkInterface',
		'errorNftsetNameTooLong',
		'errorUnexpectedExit',
		'errorPolicyNoSrcDest',
		'errorPolicyNoInterface',
		'errorPolicyNoDns',
		'errorPolicyProcessNoInterfaceDns',
		'errorPolicyUnknownInterface',
		'errorPolicyProcessCMD',
		'errorFailedSetup',
		'errorFailedReload',
		'errorNoGateways',
		'errorPolicyProcessNoIpv6',
		'errorPolicyProcessUnknownFwmark',
		'errorPolicyProcessMismatchFamily',
		'errorPolicyProcessUnknownProtocol',
		'errorPolicyProcessInsertionFailed',
		'errorPolicyProcessInsertionFailedIpv4',
		'errorPolicyProcessUnknownEntry',
		'errorInterfaceMarkOverflow',
		'errorFailedToResolve',
		'errorNftMainFileInstall',
		'errorTryFailed',
		'errorRequiredBinaryMissing',
		'errorUplinkDown',
		'errorDefaultFw4TableMissing',
		'errorDefaultFw4ChainMissing',
		'warningResolverNotSupported',
		'warningPolicyProcessCMD',
		'warningInterfaceRoutingUnknownGateway',
		'warningDnsmasqInstanceNoConfdir',
		'warningDhcpLanForce',
		'warningUplinkDown',
		'warningIncompatibleDHCPOption6',
		'warningNetifdMissingInterfaceLocal',
		'warningBadNftCallsInUserFile',
		'warningOutdatedPrincipalPackage',
	]);
	const message = (m: Message) =>
		KNOWN.has(m.code)
			? t(`pbr.msg.${m.code}`, { info: m.info })
			: t('pbr.msg.unknown', { code: m.code, info: m.info });

	async function refresh() {
		try {
			st = await api.status();
		} catch {
			// best effort: the configuration stays usable
		}
	}

	async function loadReport() {
		try {
			report = await api.report();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		}
	}

	onMount(() => {
		void host.uci.load('pbr');
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			toasts.success(t(`pbr.started.${action}`));
			await refresh();
			// enable/disable also change pbr's own `enabled` option.
			if (action === 'enable' || action === 'disable') void host.uci.load('pbr');
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}

	// The job runs asynchronously: show its end result once it is done.
	let sawRunning = false;
	$effect(() => {
		const running = !!st?.job.running;
		if (running) sawRunning = true;
		else if (sawRunning) {
			sawRunning = false;
			if (reportOpen) void loadReport();
		}
	});

	// Select options: the choices, plus the current value when it is not one of them.
	function withCurrent(options: SelectOption[], current: string): SelectOption[] {
		return current === '' || options.some((o) => o.value === current)
			? options
			: [...options, { value: current, label: current }];
	}
	const cfg = (option: string) => {
		const v = uci.get('pbr', 'config', option);
		return Array.isArray(v) ? v.join(' ') : String(v ?? '');
	};
	const targets = $derived((st?.interfaces ?? []).map((n) => ({ value: n, label: n })));
	const resolverOptions = $derived(
		withCurrent(
			[
				{ value: 'none', label: t('pbr.resolver.none') },
				...(st?.platform.dnsmasq_nftset || !st
					? [{ value: 'dnsmasq.nftset', label: t('pbr.resolver.nftset') }]
					: []),
			],
			cfg('resolver_set'),
		),
	);
	const resolverMissing = $derived(
		!!st && cfg('resolver_set') === 'dnsmasq.nftset' && !st.platform.dnsmasq_nftset,
	);
	const protocols = $derived.by(() => {
		const list = asList(uci.get('pbr', 'config', 'webui_supported_protocol'));
		return (list.length ? list : ['all', 'tcp', 'udp', 'tcp udp', 'icmp']).map((p) =>
			p === 'all' ? { value: '', label: t('pbr.proto.all') } : { value: p, label: p },
		);
	});
	const dscpTargets = $derived((st?.interfaces ?? []).filter((n) => n !== 'ignore'));

	// Address lists are space separated; the router validates the details.
	const tokens = (v: string) => v.split(/[\s,]+/).filter(Boolean);
	const addrList = (v: string) =>
		tokens(v).every((x) => /^!?[A-Za-z0-9_@*][A-Za-z0-9_.:/*@-]{0,252}$/.test(x))
			? null
			: 'pbr.addr_invalid';
	const portList = (v: string) =>
		tokens(v).every((x) => validators.portRange(x.replace(/^!/, '')) === null)
			? null
			: 'pbr.ports_invalid';
	const dnsList = (v: string) =>
		tokens(v).every((x) => validators.ipOrCidr(x) === null || validators.hostname(x) === null)
			? null
			: 'pbr.dns_invalid';
	const ifaceName = (v: string) =>
		v === '' || /^[A-Za-z0-9_.-]{1,64}$/.test(v) ? null : 'pbr.iface_invalid';
	const policyName = (v: string) => (v.length <= 64 ? null : 'pbr.name_invalid');
	const dscp = validators.integer(1, 63);
	const hex = (v: string) =>
		v === '' || /^(0x)?[0-9a-fA-F]{1,8}$/.test(v) ? null : 'pbr.hex_invalid';

	const yes = (v: unknown) => (v === undefined || String(v) !== '0' ? t('pbr.yes') : t('pbr.no'));
	const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ') || '—';
	const optStr = (s: string, o: string) => {
		const v = uci.get('pbr', s, o);
		return Array.isArray(v) ? v.join(' ') : String(v ?? '');
	};
</script>

<Section title={t('pbr.status')} description={t('pbr.help')}>
	{#if st}
		<div class="flex flex-wrap items-center gap-2">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="pbr-running">{st.running ? t('pbr.running') : t('pbr.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="pbr-boot"
				>{st.boot && st.enabled ? t('pbr.boot_on') : t('pbr.boot_off')}</span
			>
			{#if st.mode === 'strict'}
				<span class="badge badge-warning" data-testid="pbr-strict">{t('pbr.strict')}</span>
			{/if}
			{#if st.version}<span class="text-base-content/70 text-sm"
					>{t('pbr.version', { version: st.version })}</span
				>{/if}
		</div>
		{#if canRun}
			<div class="flex flex-wrap gap-2">
				{#if st.running}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run('stop')}
						data-testid="pbr-stop"
						><Square size={16} aria-hidden="true" />{t('pbr.stop')}</button
					>
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run('restart')}
						data-testid="pbr-restart"
						><RotateCw size={16} aria-hidden="true" />{t('pbr.restart')}</button
					>
				{:else if st.enabled}
					<button
						type="button"
						class="btn btn-sm btn-primary"
						disabled={working}
						onclick={() => run('start')}
						data-testid="pbr-start"
						><Play size={16} aria-hidden="true" />{t('pbr.start')}</button
					>
				{:else}
					<button
						type="button"
						class="btn btn-sm btn-primary"
						disabled={working}
						onclick={() => run('enable')}
						data-testid="pbr-enable"
						><Play size={16} aria-hidden="true" />{t('pbr.enable')}</button
					>
				{/if}
				{#if st.enabled}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						disabled={working}
						onclick={() => run('disable')}
						data-testid="pbr-disable">{t('pbr.disable')}</button
					>
				{/if}
			</div>
		{/if}
		{#if !st.installed}
			<p class="text-sm">{t('pbr.not_installed')}</p>
		{/if}
		{#if !st.enabled && st.installed}
			<p class="text-sm" data-testid="pbr-disabled-hint">{t('pbr.disabled_hint')}</p>
		{/if}
		{#if st.errors.length || st.warnings.length}
			<ul class="flex flex-col gap-1 text-sm" data-testid="pbr-messages">
				{#each st.errors as m, i (i)}
					<li class="text-error">{t('pbr.error')}: {message(m)}</li>
				{/each}
				{#each st.warnings as m, i (i)}
					<li class="text-warning">{t('pbr.warning')}: {message(m)}</li>
				{/each}
			</ul>
		{/if}
		{#if st.running}
			<DataTable
				testid="pbr-gateways"
				caption={t('pbr.gateways')}
				rows={st.gateways}
				rowKey={(g) => g.name}
				empty={t('pbr.no_gateways')}
				columns={[
					{ key: 'name', label: t('pbr.interface') },
					{ key: 'device', label: t('pbr.device') },
					{ key: 'gateway', label: t('pbr.gateway') },
					{ key: 'mark', label: t('pbr.mark') },
				]}
			>
				{#snippet cell(g, col)}
					{#if col.key === 'name'}
						{g.name}{#if g.default}
							<span class="badge badge-sm badge-ghost ml-1">{t('pbr.default')}</span
							>{/if}
					{:else if col.key === 'device'}
						<span class="font-mono text-xs">{g.device_ipv4 || '—'}</span>
					{:else if col.key === 'gateway'}
						<span class="font-mono text-xs"
							>{[
								g.gateway_ipv4,
								g.gateway_ipv6 && g.gateway_ipv6 !== '::0' ? g.gateway_ipv6 : '',
							]
								.filter(Boolean)
								.join(' / ') || '—'}</span
						>
					{:else}
						<span class="font-mono text-xs">{g.mark}</span>
					{/if}
				{/snippet}
			</DataTable>
		{/if}
		<details
			ontoggle={(e) => {
				reportOpen = (e.currentTarget as HTMLDetailsElement).open;
				if (reportOpen) void loadReport();
			}}
		>
			<summary class="cursor-pointer text-sm">{t('pbr.report')}</summary>
			{#if report}
				<div class="mt-2 flex flex-col gap-2">
					<!-- Scrollable region: focusable so keyboard users can scroll it. -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<pre
						class="bg-base-200 max-h-96 overflow-auto rounded p-2 text-xs whitespace-pre-wrap"
						role="region"
						tabindex="0"
						aria-label={t('pbr.report')}
						data-testid="pbr-report">{report.output}</pre>
					<div>
						<button type="button" class="btn btn-xs" onclick={loadReport}
							>{t('pbr.refresh')}</button
						>
					</div>
				</div>
			{/if}
		</details>
	{:else}
		<span class="loading loading-spinner" role="status" aria-label={t('pbr.loading')}></span>
	{/if}
</Section>

{#if hasConfig}
	<Section title={t('pbr.settings')} description={t('pbr.settings_help')}>
		<Select
			label={t('pbr.verbosity')}
			uci="pbr.config.verbosity"
			options={[
				{ value: '0', label: t('pbr.verbosity.0') },
				{ value: '1', label: t('pbr.verbosity.1') },
				{ value: '2', label: t('pbr.verbosity.2') },
			]}
			placeholder="2"
			description={t('pbr.verbosity_help')}
			testid="pbr-verbosity"
		/>
		<Toggle
			label={t('pbr.strict_enforcement')}
			uci="pbr.config.strict_enforcement"
			default={true}
			description={t('pbr.strict_help')}
			testid="pbr-strict-enforcement"
		/>
		<Select
			label={t('pbr.resolver_set')}
			uci="pbr.config.resolver_set"
			options={resolverOptions}
			placeholder="none"
			description={resolverMissing ? t('pbr.resolver_missing') : t('pbr.resolver_help')}
			testid="pbr-resolver"
		/>
		<Toggle
			label={t('pbr.ipv6')}
			uci="pbr.config.ipv6_enabled"
			description={t('pbr.ipv6_help')}
			testid="pbr-ipv6"
		/>
		<DynamicList
			label={t('pbr.supported_interface')}
			uci="pbr.config.supported_interface"
			description={t('pbr.supported_help')}
			validate={ifaceName}
			testid="pbr-supported"
		/>
		<DynamicList
			label={t('pbr.ignored_interface')}
			uci="pbr.config.ignored_interface"
			description={t('pbr.ignored_help')}
			validate={ifaceName}
			testid="pbr-ignored"
		/>
		<Select
			label={t('pbr.icmp_interface')}
			uci="pbr.config.icmp_interface"
			options={withCurrent(
				[
					{ value: '', label: t('pbr.no_change') },
					...targets.filter((o) => o.value !== 'ignore'),
				],
				cfg('icmp_interface'),
			)}
			description={t('pbr.icmp_help')}
		/>
		<Toggle
			label={t('pbr.show_ignore')}
			uci="pbr.config.webui_show_ignore_target"
			description={t('pbr.show_ignore_help')}
			testid="pbr-show-ignore"
		/>
		<TextField
			label={t('pbr.uplink_interface')}
			uci="pbr.config.uplink_interface"
			validate={ifaceName}
			placeholder="wan"
			description={t('pbr.uplink_help')}
		/>
		<TextField
			label={t('pbr.uplink_interface6')}
			uci="pbr.config.uplink_interface6"
			validate={ifaceName}
			placeholder="wan6"
		/>
		<TextField
			label={t('pbr.uplink_mark')}
			uci="pbr.config.uplink_mark"
			validate={hex}
			placeholder="00010000"
			description={t('pbr.mark_help')}
		/>
		<TextField
			label={t('pbr.fw_mask')}
			uci="pbr.config.fw_mask"
			validate={hex}
			placeholder="00ff0000"
		/>
		<TextField
			label={t('pbr.priority')}
			uci="pbr.config.uplink_ip_rules_priority"
			validate={validators.integer(1, 32765)}
			placeholder="30000"
			description={t('pbr.priority_help')}
		/>
	</Section>

	{#if dscpTargets.length}
		<Section title={t('pbr.dscp')} description={t('pbr.dscp_help')}>
			{#each dscpTargets as name (name)}
				<TextField
					label={t('pbr.dscp_tag', { name })}
					uci="pbr.config.{name}_dscp"
					validate={dscp}
					testid="pbr-dscp-{name}"
				/>
			{/each}
		</Section>
	{/if}
{/if}

{#if loaded}
	<Section title={t('pbr.policies')} description={t('pbr.policies_help')}>
		<SectionList
			config="pbr"
			type="policy"
			testid="pbr-policies"
			addLabel={t('pbr.add_policy')}
			editTitle={t('pbr.policy')}
			defaults={{ enabled: '1' }}
			columns={[
				{ option: 'name', label: t('pbr.name'), format: (v) => String(v ?? '') || '—' },
				{
					option: 'src_addr',
					key: 'src',
					label: t('pbr.source'),
					format: (_v, s) => join(optStr(s, 'src_addr'), optStr(s, 'src_port')),
				},
				{
					option: 'dest_addr',
					key: 'dest',
					label: t('pbr.destination'),
					format: (_v, s) => join(optStr(s, 'dest_addr'), optStr(s, 'dest_port')),
				},
				{
					option: 'proto',
					label: t('pbr.protocol'),
					format: (v) => String(v ?? '') || t('pbr.proto.all'),
				},
				{
					option: 'interface',
					label: t('pbr.interface'),
					format: (v) => String(v ?? '') || '—',
				},
				{ option: 'enabled', label: t('pbr.enabled'), format: (v) => yes(v) },
			]}
		>
			{#snippet editor(s)}
				<Toggle
					label={t('pbr.enabled')}
					uci="pbr.{s}.enabled"
					default={true}
					testid="pbr-policy-enabled"
				/>
				<TextField
					label={t('pbr.name')}
					uci="pbr.{s}.name"
					validate={validators.all(validators.required, policyName)}
					testid="pbr-policy-name"
				/>
				<TextField
					label={t('pbr.src_addr')}
					uci="pbr.{s}.src_addr"
					validate={addrList}
					description={t('pbr.src_addr_help')}
					testid="pbr-policy-src-addr"
				/>
				<TextField
					label={t('pbr.src_port')}
					uci="pbr.{s}.src_port"
					validate={portList}
					placeholder="0-65535"
					description={t('pbr.ports_help')}
					testid="pbr-policy-src-port"
				/>
				<TextField
					label={t('pbr.dest_addr')}
					uci="pbr.{s}.dest_addr"
					validate={addrList}
					description={t('pbr.dest_addr_help')}
					testid="pbr-policy-dest-addr"
				/>
				<TextField
					label={t('pbr.dest_port')}
					uci="pbr.{s}.dest_port"
					validate={portList}
					placeholder="0-65535"
					testid="pbr-policy-dest-port"
				/>
				<Select
					label={t('pbr.protocol')}
					uci="pbr.{s}.proto"
					options={withCurrent(protocols, optStr(s, 'proto'))}
					testid="pbr-policy-proto"
				/>
				<Select
					label={t('pbr.chain')}
					uci="pbr.{s}.chain"
					options={[
						{ value: '', label: 'prerouting' },
						{ value: 'forward', label: 'forward' },
						{ value: 'output', label: 'output' },
					]}
					description={t('pbr.chain_help')}
				/>
				<Select
					label={t('pbr.interface')}
					uci="pbr.{s}.interface"
					options={withCurrent(
						[{ value: '', label: t('pbr.choose') }, ...targets],
						optStr(s, 'interface'),
					)}
					description={optStr(s, 'interface') === ''
						? t('pbr.interface_required')
						: undefined}
					testid="pbr-policy-interface"
				/>
				{#if !optStr(s, 'src_addr') && !optStr(s, 'src_port') && !optStr(s, 'dest_addr') && !optStr(s, 'dest_port')}
					<p class="text-warning text-sm" data-testid="pbr-policy-hint">
						{t('pbr.policy_incomplete')}
					</p>
				{/if}
			{/snippet}
		</SectionList>
	</Section>

	<Section title={t('pbr.dns_policies')} description={t('pbr.dns_policies_help')}>
		<SectionList
			config="pbr"
			type="dns_policy"
			testid="pbr-dns-policies"
			addLabel={t('pbr.add_dns_policy')}
			editTitle={t('pbr.dns_policy')}
			defaults={{ enabled: '1' }}
			columns={[
				{ option: 'name', label: t('pbr.name'), format: (v) => String(v ?? '') || '—' },
				{
					option: 'src_addr',
					label: t('pbr.source'),
					format: (v) => String(v ?? '') || '—',
				},
				{
					option: 'dest_dns',
					label: t('pbr.dest_dns'),
					format: (_v, s) =>
						optStr(s, 'dest_dns')
							? `${optStr(s, 'dest_dns')}${optStr(s, 'dest_dns_port') ? ':' + optStr(s, 'dest_dns_port') : ''}`
							: '—',
				},
				{ option: 'enabled', label: t('pbr.enabled'), format: (v) => yes(v) },
			]}
		>
			{#snippet editor(s)}
				<Toggle
					label={t('pbr.enabled')}
					uci="pbr.{s}.enabled"
					default={true}
					testid="pbr-dns-enabled"
				/>
				<TextField
					label={t('pbr.name')}
					uci="pbr.{s}.name"
					validate={validators.all(validators.required, policyName)}
					testid="pbr-dns-name"
				/>
				<TextField
					label={t('pbr.src_addr')}
					uci="pbr.{s}.src_addr"
					validate={validators.all(validators.required, addrList)}
					description={t('pbr.src_addr_help')}
					testid="pbr-dns-src-addr"
				/>
				<TextField
					label={t('pbr.dest_dns')}
					uci="pbr.{s}.dest_dns"
					validate={validators.all(validators.required, dnsList)}
					description={t('pbr.dest_dns_help')}
					testid="pbr-dns-dest"
				/>
				<TextField
					label={t('pbr.dest_dns_port')}
					uci="pbr.{s}.dest_dns_port"
					validate={validators.port}
					placeholder="53"
				/>
			{/snippet}
		</SectionList>
	</Section>
{/if}
