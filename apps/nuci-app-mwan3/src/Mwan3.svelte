<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → Multi-WAN: mwan3's live state (nuci.mwan3) and its configuration
	(interfaces, members, policies, rules, global options), staged in the host.
	An apply reloads mwan3 through procd and uses the rollback protocol,
	because the routing of the router itself can change.
-->
<script lang="ts">
	import { ChevronDown, ChevronUp } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatDuration,
		formatPercent,
		getNuciContext,
		ListField,
		Loading,
		LogView,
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
	import {
		DEFAULT_TARGETS,
		intIn,
		logLines,
		matchText,
		mwan3Api,
		portList,
		sectionName,
		type IfaceState,
		type PolicyState,
		type Status,
		type Target,
	} from './api';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(mwan3Api(host));

	let status = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');
	let tab = $state('state');
	let advanced = $state(false);
	const loaded = $derived(uci.isLoaded('mwan3'));

	const V = {
		small: intIn(1, 100),
		size: intIn(1, 65507),
		ttl: intIn(1, 255),
		secs: intIn(1, 86400),
		latency: intIn(1, 10000),
		percent: intIn(1, 100),
		share: intIn(1, 1000),
	};

	const sectionsOf = (type: string) =>
		loaded ? uci.sections('mwan3', type).map((s) => s['.name']) : [];
	const ifaces = $derived(sectionsOf('interface'));
	const members = $derived(sectionsOf('member'));
	const policies = $derived(sectionsOf('policy'));
	const rules = $derived(sectionsOf('rule'));
	const netIfaces = $derived(
		(status?.networks ?? []).map((n) => ({
			value: n.name,
			label: n.ipv6 ? `${n.name} (IPv6)` : n.name,
		})),
	);

	const str = (s: string, o: string) => String(uci.get('mwan3', s, o) ?? '');
	const list = (s: string, o: string): string[] => {
		const v = uci.get('mwan3', s, o);
		return Array.isArray(v) ? v : v ? [v] : [];
	};
	const flag = (s: string, o: string) =>
		['1', 'on', 'true', 'yes', 'enabled'].includes(str(s, o));
	const same = (values: string[]) => values.map((v) => ({ value: v, label: v }));
	const message = (e: unknown) => String((e as Error)?.message ?? e);

	// Policies and rules share the names of iptables chains with mwan3's own words.
	const newName = (v: string) =>
		sectionName(v) ??
		(['default', 'unreachable', 'blackhole', 'globals'].includes(v)
			? 'mwan3.name_reserved'
			: null);
	function freeName(prefix: string): string {
		for (let i = 1; ; i++)
			if (!uci.getSection('mwan3', `${prefix}${i}`)) return `${prefix}${i}`;
	}

	const targetOk = (v: string) =>
		validators.ipaddr(v) === null || validators.hostname(v) === null
			? null
			: 'mwan3.target_invalid';
	const maskOk = (v: string) =>
		v === '' || /^0x[0-9a-fA-F]{1,8}$/.test(v) ? null : 'mwan3.mask_invalid';

	/** Ping targets of the other family never answer: swap them while they are the suggested ones. */
	function familyChanged(s: string, family: string) {
		const other = family === 'ipv6' ? DEFAULT_TARGETS.ipv4 : DEFAULT_TARGETS.ipv6;
		if (list(s, 'track_ip').join() === other.join())
			uci.set('mwan3', s, 'track_ip', [
				...(family === 'ipv6' ? DEFAULT_TARGETS.ipv6 : DEFAULT_TARGETS.ipv4),
			]);
	}

	// Removing a section must not leave dangling references behind.
	function removedInterface(name: string) {
		for (const m of members.filter((m) => str(m, 'interface') === name)) {
			uci.remove('mwan3', m);
			removedMember(m);
		}
	}
	function removedMember(name: string) {
		for (const p of policies) {
			const keep = list(p, 'use_member').filter((m) => m !== name);
			if (keep.length !== list(p, 'use_member').length)
				uci.set('mwan3', p, 'use_member', keep.length ? keep : null);
		}
	}
	function policyInUse(name: string): string | null {
		const users = rules.filter((r) => str(r, 'use_policy') === name);
		return users.length ? t('mwan3.policy_in_use', { name, rules: users.join(', ') }) : null;
	}

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}
	onMount(() => {
		host.uci.load('mwan3').catch((e) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		if (action === 'reload') return;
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

	const KINDS: Record<string, 'success' | 'error' | 'warning'> = {
		online: 'success',
		offline: 'error',
		connecting: 'warning',
		disconnecting: 'warning',
	};
	// mwan3 keeps no state for an interface that is switched off.
	const stateOf = (i: IfaceState) => (i.enabled ? i.status : 'disabled');
	const since = (i: IfaceState) =>
		i.status === 'online' && i.online
			? formatDuration(i.online)
			: i.status === 'offline' && i.offline
				? formatDuration(i.offline)
				: '—';
	const targetText = (x: Target) =>
		[
			t(`mwan3.target.${x.state}`),
			x.latency != null ? t('mwan3.ms', { ms: x.latency }) : '',
			x.loss ? t('mwan3.loss', { loss: formatPercent(x.loss / 100) }) : '',
		]
			.filter(Boolean)
			.join(', ');
	const share = (p: PolicyState) =>
		p.members.length
			? p.members.map((m) => `${m.interface} ${formatPercent(m.percent / 100)}`).join(', ')
			: p.fallback
				? t(`mwan3.fallback.${p.fallback}`)
				: '—';
	const policyRows = $derived([
		...(status?.policies.ipv4 ?? []).map((p) => ({ ...p, family: 'IPv4' })),
		...(status?.policies.ipv6 ?? []).map((p) => ({ ...p, family: 'IPv6' })),
	]);

	const PROTOS = ['all', 'tcp', 'udp', 'icmp', 'esp', 'ah', 'gre'];
	const protoOf = (s: string) => str(s, 'proto') || 'all';
	const policyOptions = $derived([
		...same(policies),
		...['default', 'unreachable', 'blackhole'].map((v) => ({
			value: v,
			label: t(`mwan3.fallback.${v}`),
		})),
	]);
	const yes = (on: boolean) => t(on ? 'mwan3.yes' : 'mwan3.no');
</script>

{#if !host.uci.canWrite('mwan3')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{loadError || error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('mwan3.help')}>
	{#if status}
		<ServiceControls
			testid="mwan3"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-mwan3', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded}
	<Tabs
		tabs={['state', 'interfaces', 'members', 'policies', 'rules', 'global', 'log'].map(
			(id) => ({
				id,
				label: t(`mwan3.tab.${id}`),
			}),
		)}
		bind:active={tab}
	>
		{#snippet children(active)}
			{#if active === 'state'}
				{#if status && !status.running}
					<Alert testid="mwan3-off">{t('mwan3.not_running')}</Alert>
				{:else if status}
					<Section title={t('mwan3.interfaces_state')}>
						<DataTable
							columns={[
								{ key: 'name', label: t('mwan3.interface') },
								{ key: 'status', label: t('mwan3.state') },
								{ key: 'since', label: t('mwan3.since') },
								{ key: 'tracking', label: t('mwan3.tracking') },
								{ key: 'targets', label: t('mwan3.targets') },
							]}
							rows={status.interfaces}
							rowKey={(i) => i.name}
							rowTestid={(i) => `mwan3-state-${i.name}`}
							caption={t('mwan3.interfaces_state')}
							empty={t('mwan3.no_interfaces')}
							testid="mwan3-state"
						>
							{#snippet cell(i, column)}
								{#if column.key === 'name'}
									{i.name}
									<span class="text-base-content/70"
										>{i.family === 'ipv6' ? 'IPv6' : 'IPv4'}</span
									>
								{:else if column.key === 'status'}
									<Badge kind={KINDS[stateOf(i)] ?? 'neutral'}
										>{t(`mwan3.st.${stateOf(i)}`)}</Badge
									>
								{:else if column.key === 'since'}
									{since(i)}
								{:else if column.key === 'tracking'}
									{i.enabled ? t(`mwan3.track.${i.tracking}`) : '—'}
								{:else if i.enabled && i.targets.length}
									<div>
										{#each i.targets as x (x.ip)}
											<div>
												<span class="font-mono">{x.ip}</span>
												<span class="text-base-content/70"
													>{targetText(x)}</span
												>
											</div>
										{/each}
									</div>
								{:else}—{/if}
							{/snippet}
						</DataTable>
					</Section>
					<Section title={t('mwan3.policies_state')}>
						<DataTable
							columns={[
								{ key: 'name', label: t('mwan3.policy') },
								{ key: 'family', label: t('mwan3.family') },
								{ key: 'share', label: t('mwan3.distribution') },
							]}
							rows={policyRows}
							rowKey={(p) => p.family + p.name}
							rowTestid={(p) => `mwan3-share-${p.name}-${p.family}`}
							caption={t('mwan3.policies_state')}
							empty={t('mwan3.no_policies_state')}
							testid="mwan3-policies-state"
						>
							{#snippet cell(p, column)}
								{column.key === 'share'
									? share(p)
									: column.key === 'family'
										? p.family
										: p.name}
							{/snippet}
						</DataTable>
					</Section>
				{:else}
					<Loading />
				{/if}
			{:else if active === 'interfaces'}
				<Section title={t('mwan3.tab.interfaces')} description={t('mwan3.how_interfaces')}>
					<SectionList
						config="mwan3"
						type="interface"
						testid="mwan3-interfaces"
						named={{
							label: t('mwan3.network_interface'),
							description: t('mwan3.network_interface_help'),
							options: netIfaces,
							validate: sectionName,
						}}
						defaults={{
							enabled: '1',
							family: 'ipv4',
							track_ip: DEFAULT_TARGETS.ipv4,
							reliability: '1',
						}}
						onremove={removedInterface}
						addLabel={t('mwan3.add_interface')}
						editTitle={t('mwan3.interface')}
						empty={t('mwan3.no_interfaces_config')}
						columns={[
							{ option: '.name', label: t('mwan3.interface') },
							{
								option: 'enabled',
								label: t('mwan3.enabled'),
								format: (_, s) => yes(flag(s, 'enabled')),
							},
							{
								option: 'family',
								label: t('mwan3.family'),
								format: (v) => (v === 'ipv6' ? 'IPv6' : 'IPv4'),
							},
							{
								option: 'track_ip',
								label: t('mwan3.targets'),
								format: (_, s) => list(s, 'track_ip').join(', ') || '—',
								mono: true,
							},
						]}
					>
						{#snippet editor(s)}
							<Fields>
								<Toggle
									label={t('mwan3.enabled')}
									uci="mwan3.{s}.enabled"
									testid="mwan3-iface-enabled"
								/>
								<Select
									label={t('mwan3.family')}
									uci="mwan3.{s}.family"
									options={[
										{ value: 'ipv4', label: 'IPv4' },
										{ value: 'ipv6', label: 'IPv6' },
									]}
									default="ipv4"
									description={t('mwan3.family_help')}
									onchange={(v) => familyChanged(s, v)}
								/>
								<DynamicList
									label={t('mwan3.track_ip')}
									uci="mwan3.{s}.track_ip"
									validate={targetOk}
									description={t('mwan3.track_ip_help')}
									testid="mwan3-iface-targets"
								/>
								<Select
									label={t('mwan3.track_method')}
									uci="mwan3.{s}.track_method"
									options={same([
										'ping',
										'arping',
										'httping',
										'nping-tcp',
										'nping-udp',
										'nping-icmp',
										'nslookup',
									])}
									default="ping"
									description={t('mwan3.track_method_help')}
								/>
								<TextField
									label={t('mwan3.reliability')}
									uci="mwan3.{s}.reliability"
									validate={V.small}
									placeholder="1"
									description={t('mwan3.reliability_help')}
									testid="mwan3-iface-reliability"
								/>
								<TextField
									label={t('mwan3.count')}
									uci="mwan3.{s}.count"
									validate={V.small}
									placeholder="1"
									description={t('mwan3.count_help')}
								/>
								<TextField
									label={t('mwan3.interval')}
									uci="mwan3.{s}.interval"
									validate={V.secs}
									placeholder="10"
									description={t('mwan3.interval_help')}
									testid="mwan3-iface-interval"
								/>
								<TextField
									label={t('mwan3.timeout')}
									uci="mwan3.{s}.timeout"
									validate={V.secs}
									placeholder="4"
									description={t('mwan3.timeout_help')}
								/>
								<TextField
									label={t('mwan3.down')}
									uci="mwan3.{s}.down"
									validate={V.small}
									placeholder="5"
								/>
								<TextField
									label={t('mwan3.up')}
									uci="mwan3.{s}.up"
									validate={V.small}
									placeholder="5"
								/>
							</Fields>
							<div class="py-2">
								<Button
									kind="ghost"
									icon={advanced ? ChevronUp : ChevronDown}
									aria-expanded={advanced}
									onclick={() => (advanced = !advanced)}
									testid="mwan3-advanced">{t('mwan3.advanced')}</Button
								>
							</div>
							{#if advanced}
								<Fields>
									<TextField
										label={t('mwan3.size')}
										uci="mwan3.{s}.size"
										validate={V.size}
										placeholder="56"
									/>
									<TextField
										label={t('mwan3.max_ttl')}
										uci="mwan3.{s}.max_ttl"
										validate={V.ttl}
										placeholder="60"
									/>
									<TextField
										label={t('mwan3.failure_interval')}
										uci="mwan3.{s}.failure_interval"
										validate={V.secs}
										description={t('mwan3.failure_interval_help')}
									/>
									<TextField
										label={t('mwan3.recovery_interval')}
										uci="mwan3.{s}.recovery_interval"
										validate={V.secs}
										description={t('mwan3.recovery_interval_help')}
									/>
									<Toggle
										label={t('mwan3.keep_failure_interval')}
										uci="mwan3.{s}.keep_failure_interval"
										description={t('mwan3.keep_failure_interval_help')}
									/>
									<Select
										label={t('mwan3.initial_state')}
										uci="mwan3.{s}.initial_state"
										options={['online', 'offline'].map((x) => ({
											value: x,
											label: t(`mwan3.st.${x}`),
										}))}
										default="online"
										description={t('mwan3.initial_state_help')}
									/>
									<ListField
										label={t('mwan3.flush_conntrack')}
										uci="mwan3.{s}.flush_conntrack"
										options={[
											'ifup',
											'ifdown',
											'connected',
											'disconnected',
										].map((x) => ({ value: x, label: t(`mwan3.flush.${x}`) }))}
										description={t('mwan3.flush_conntrack_help')}
									/>
									{#if str(s, 'track_method') === 'httping'}
										<Toggle
											label={t('mwan3.httping_ssl')}
											uci="mwan3.{s}.httping_ssl"
										/>
									{/if}
									<Toggle
										label={t('mwan3.check_quality')}
										uci="mwan3.{s}.check_quality"
										description={t('mwan3.check_quality_help')}
									/>
									{#if flag(s, 'check_quality')}
										<TextField
											label={t('mwan3.failure_latency')}
											uci="mwan3.{s}.failure_latency"
											validate={V.latency}
											placeholder="1000"
										/>
										<TextField
											label={t('mwan3.recovery_latency')}
											uci="mwan3.{s}.recovery_latency"
											validate={V.latency}
											placeholder="500"
										/>
										<TextField
											label={t('mwan3.failure_loss')}
											uci="mwan3.{s}.failure_loss"
											validate={V.percent}
											placeholder="40"
										/>
										<TextField
											label={t('mwan3.recovery_loss')}
											uci="mwan3.{s}.recovery_loss"
											validate={V.percent}
											placeholder="10"
										/>
									{/if}
								</Fields>
							{/if}
						{/snippet}
					</SectionList>
				</Section>
			{:else if active === 'members'}
				<Section title={t('mwan3.tab.members')} description={t('mwan3.how_members')}>
					<SectionList
						config="mwan3"
						type="member"
						testid="mwan3-members"
						named={{
							label: t('mwan3.member_name'),
							description: t('mwan3.name_help'),
							validate: newName,
							suggest: () => freeName('member'),
						}}
						defaults={{
							...(ifaces[0] ? { interface: ifaces[0] } : {}),
							metric: '1',
							weight: '1',
						}}
						onremove={removedMember}
						addLabel={t('mwan3.add_member')}
						editTitle={t('mwan3.member')}
						empty={t('mwan3.no_members')}
						columns={[
							{ option: '.name', label: t('mwan3.member') },
							{ option: 'interface', label: t('mwan3.interface') },
							{
								option: 'metric',
								label: t('mwan3.metric'),
								format: (v) => String(v ?? '1'),
							},
							{
								option: 'weight',
								label: t('mwan3.weight'),
								format: (v) => String(v ?? '1'),
							},
						]}
					>
						{#snippet editor(s)}
							<Fields>
								<Select
									label={t('mwan3.interface')}
									uci="mwan3.{s}.interface"
									options={same(ifaces)}
									placeholder={t('mwan3.choose')}
									validate={validators.required}
									description={ifaces.length
										? undefined
										: t('mwan3.member_no_interface')}
									testid="mwan3-member-interface"
								/>
								<TextField
									label={t('mwan3.metric')}
									uci="mwan3.{s}.metric"
									validate={V.share}
									placeholder="1"
									description={t('mwan3.metric_help')}
									testid="mwan3-member-metric"
								/>
								<TextField
									label={t('mwan3.weight')}
									uci="mwan3.{s}.weight"
									validate={V.share}
									placeholder="1"
									description={t('mwan3.weight_help')}
									testid="mwan3-member-weight"
								/>
							</Fields>
						{/snippet}
					</SectionList>
				</Section>
			{:else if active === 'policies'}
				<Section title={t('mwan3.tab.policies')} description={t('mwan3.how_policies')}>
					<SectionList
						config="mwan3"
						type="policy"
						testid="mwan3-policies"
						named={{
							label: t('mwan3.policy_name'),
							description: t('mwan3.name_help'),
							validate: newName,
							suggest: () => freeName('policy'),
						}}
						defaults={{ last_resort: 'unreachable' }}
						canRemove={policyInUse}
						addLabel={t('mwan3.add_policy')}
						editTitle={t('mwan3.policy')}
						empty={t('mwan3.no_policies')}
						columns={[
							{ option: '.name', label: t('mwan3.policy') },
							{
								option: 'use_member',
								label: t('mwan3.members'),
								format: (_, s) => list(s, 'use_member').join(', ') || '—',
							},
							{
								option: 'last_resort',
								label: t('mwan3.last_resort'),
								format: (v) => t(`mwan3.fallback.${String(v ?? 'unreachable')}`),
							},
						]}
					>
						{#snippet editor(s)}
							<ListField
								label={t('mwan3.members')}
								uci="mwan3.{s}.use_member"
								options={members.map((m) => ({
									value: m,
									label: t('mwan3.member_label', {
										name: m,
										interface: str(m, 'interface') || '—',
										metric: str(m, 'metric') || '1',
										weight: str(m, 'weight') || '1',
									}),
								}))}
								description={members.length
									? undefined
									: t('mwan3.policy_no_member')}
								testid="mwan3-policy-members"
							/>
							<Select
								label={t('mwan3.last_resort')}
								uci="mwan3.{s}.last_resort"
								options={['unreachable', 'blackhole', 'default'].map((x) => ({
									value: x,
									label: t(`mwan3.fallback.${x}`),
								}))}
								default="unreachable"
							/>
						{/snippet}
					</SectionList>
				</Section>
			{:else if active === 'rules'}
				<Section title={t('mwan3.tab.rules')} description={t('mwan3.how_rules')}>
					<SectionList
						config="mwan3"
						type="rule"
						testid="mwan3-rules"
						movable
						named={{
							label: t('mwan3.rule_name'),
							description: t('mwan3.name_help'),
							validate: newName,
							suggest: () => freeName('rule'),
						}}
						defaults={{ proto: 'all', use_policy: policies[0] ?? 'default' }}
						addLabel={t('mwan3.add_rule')}
						editTitle={t('mwan3.rule')}
						empty={t('mwan3.no_rules')}
						columns={[
							{ option: '.name', label: t('mwan3.rule') },
							{
								option: 'dest_ip',
								key: 'match',
								label: t('mwan3.match'),
								format: (_, s) => matchText((o) => str(s, o)),
							},
							{
								option: 'use_policy',
								label: t('mwan3.policy'),
								format: (v) =>
									policyOptions.find((o) => o.value === v)?.label ??
									String(v ?? '—'),
							},
							{
								option: 'sticky',
								label: t('mwan3.sticky_col'),
								format: (_, s) => yes(flag(s, 'sticky')),
							},
						]}
					>
						{#snippet editor(s)}
							{@const proto = protoOf(s)}
							<Fields>
								<Select
									label={t('mwan3.policy')}
									uci="mwan3.{s}.use_policy"
									options={policyOptions}
									placeholder={t('mwan3.choose')}
									validate={validators.required}
									testid="mwan3-rule-policy"
								/>
								<Select
									label={t('mwan3.family')}
									uci="mwan3.{s}.family"
									options={[
										{ value: 'any', label: t('mwan3.family_any') },
										{ value: 'ipv4', label: 'IPv4' },
										{ value: 'ipv6', label: 'IPv6' },
									]}
									default="any"
									description={t('mwan3.rule_family_help')}
									testid="mwan3-rule-family"
								/>
								<Select
									label={t('mwan3.proto')}
									uci="mwan3.{s}.proto"
									options={PROTOS.map((p) => ({
										value: p,
										label: p === 'all' ? t('mwan3.proto_all') : p.toUpperCase(),
									}))}
									default="all"
									description={proto === 'tcp' || proto === 'udp'
										? undefined
										: t('mwan3.ports_need_proto')}
									testid="mwan3-rule-proto"
								/>
								<Select
									label={t('mwan3.src_iface')}
									uci="mwan3.{s}.src_iface"
									options={[{ value: '', label: t('mwan3.any') }, ...netIfaces]}
								/>
								<TextField
									label={t('mwan3.src_ip')}
									uci="mwan3.{s}.src_ip"
									validate={validators.ipOrCidr}
									placeholder={t('mwan3.any')}
									testid="mwan3-rule-src-ip"
								/>
								<TextField
									label={t('mwan3.dest_ip')}
									uci="mwan3.{s}.dest_ip"
									validate={validators.ipOrCidr}
									placeholder={t('mwan3.any')}
									testid="mwan3-rule-dest-ip"
								/>
								{#if proto === 'tcp' || proto === 'udp'}
									<TextField
										label={t('mwan3.src_port')}
										uci="mwan3.{s}.src_port"
										validate={portList}
										placeholder={t('mwan3.any')}
										description={t('mwan3.ports_help')}
									/>
									<TextField
										label={t('mwan3.dest_port')}
										uci="mwan3.{s}.dest_port"
										validate={portList}
										placeholder={t('mwan3.any')}
										description={t('mwan3.ports_help')}
										testid="mwan3-rule-dest-port"
									/>
								{/if}
								<TextField
									label={t('mwan3.ipset')}
									uci="mwan3.{s}.ipset"
									validate={(v) =>
										v === '' || /^[A-Za-z0-9_.-]{1,31}$/.test(v)
											? null
											: 'mwan3.ipset_invalid'}
									description={t('mwan3.ipset_help')}
								/>
								<Toggle
									label={t('mwan3.logging')}
									uci="mwan3.{s}.logging"
									description={t('mwan3.rule_logging_help')}
								/>
								<Toggle
									label={t('mwan3.sticky')}
									uci="mwan3.{s}.sticky"
									description={t('mwan3.sticky_help')}
									testid="mwan3-rule-sticky"
								/>
								{#if flag(s, 'sticky')}
									<TextField
										label={t('mwan3.sticky_timeout')}
										uci="mwan3.{s}.timeout"
										validate={V.secs}
										placeholder="600"
										description={t('mwan3.sticky_timeout_help')}
									/>
								{/if}
							</Fields>
						{/snippet}
					</SectionList>
				</Section>
			{:else if active === 'global'}
				{#if uci.getSection('mwan3', 'globals')}
					<Section title={t('mwan3.tab.global')}>
						<Fields>
							<TextField
								label={t('mwan3.mmx_mask')}
								uci="mwan3.globals.mmx_mask"
								validate={maskOk}
								placeholder="0x3F00"
								description={t('mwan3.mmx_mask_help')}
								testid="mwan3-mask"
							/>
							<DynamicList
								label={t('mwan3.rt_table_lookup')}
								uci="mwan3.globals.rt_table_lookup"
								validate={(v) =>
									/^[A-Za-z0-9_.-]{1,32}$/.test(v) ? null : 'mwan3.table_invalid'}
								description={t('mwan3.rt_table_lookup_help')}
							/>
							<Toggle
								label={t('mwan3.source_routing')}
								uci="mwan3.globals.source_routing"
								description={t('mwan3.source_routing_help')}
							/>
							<Toggle
								label={t('mwan3.global_logging')}
								uci="mwan3.globals.logging"
								description={t('mwan3.global_logging_help')}
							/>
							{#if flag('globals', 'logging')}
								<Select
									label={t('mwan3.loglevel')}
									uci="mwan3.globals.loglevel"
									options={[
										'emerg',
										'alert',
										'crit',
										'error',
										'warning',
										'notice',
										'info',
										'debug',
									].map((x) => ({
										value: x,
										label: t(`log.levels.${x === 'error' ? 'err' : x}`),
									}))}
									default="notice"
								/>
							{/if}
						</Fields>
					</Section>
				{:else}
					<Alert kind="warning">{t('mwan3.no_globals')}</Alert>
				{/if}
			{:else}
				<Section title={t('mwan3.tab.log')}>
					<LogView
						lines={logLines(status?.log ?? [])}
						filename="mwan3.log"
						testid="mwan3-log"
					/>
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}
