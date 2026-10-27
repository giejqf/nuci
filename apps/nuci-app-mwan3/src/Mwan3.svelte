<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → Multi-WAN: mwan3's live state (interfaces, policies, log; start,
	stop, restart, start at boot through nuci.mwan3) and its configuration
	(interfaces, members, policies, rules, global options), staged in the
	host; an apply reloads mwan3 through procd and goes through the rollback
	protocol, because the routing of the router itself can change.
-->
<script lang="ts">
	import { Play, RotateCw, Square } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		formatDuration,
		getNuciContext,
		ListField,
		poll,
		Section,
		Select,
		Tabs,
		TextField,
		Toggle,
		toasts,
		validators,
		DynamicList,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		intIn,
		mwan3Api,
		portList,
		sectionName,
		type Action,
		type IfaceState,
		type PolicyState,
		type Status,
	} from './api';
	import NamedList from './NamedList.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(mwan3Api(host));

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let tab = $state('interfaces');
	const canRun = $derived(host.hasAccess('nuci-app-mwan3', 'write'));
	const working = $derived(busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('mwan3'));

	const RESERVED = ['default', 'unreachable', 'blackhole', 'globals'];
	const V = {
		reliability: intIn(1, 100),
		count: intIn(1, 100),
		size: intIn(1, 65507),
		ttl: intIn(1, 255),
		secs: intIn(1, 86400),
		thresholds: intIn(1, 10000),
		percent: intIn(1, 100),
		metric: intIn(1, 1000),
		weight: intIn(1, 1000),
	};

	const sectionsOf = (type: string) =>
		loaded ? uci.sections('mwan3', type).map((s) => s['.name']) : [];
	const ifaces = $derived(sectionsOf('interface'));
	const members = $derived(sectionsOf('member'));
	const policies = $derived(sectionsOf('policy'));
	const rules = $derived(sectionsOf('rule'));
	// Everything uci names in this config shares one namespace.
	const taken = $derived(loaded ? uci.sections('mwan3').map((s) => s['.name']) : []);
	const netIfaces = $derived(
		uci.isLoaded('network')
			? uci
					.sections('network', 'interface')
					.map((s) => s['.name'])
					.filter((n) => n !== 'loopback')
			: [],
	);
	const addable = $derived(netIfaces.filter((n) => !ifaces.includes(n)));

	const str = (s: string, o: string) => String(uci.get('mwan3', s, o) ?? '');
	const num = (s: string, o: string, dflt: string) => str(s, o) || dflt;
	const list = (s: string, o: string): string[] => {
		const v = uci.get('mwan3', s, o);
		return Array.isArray(v) ? v : v ? [v] : [];
	};
	const flag = (s: string, o: string) =>
		['1', 'on', 'true', 'yes', 'enabled'].includes(str(s, o));

	const newName = (v: string) =>
		sectionName(v) ?? (RESERVED.includes(v) || taken.includes(v) ? 'mwan3.name_taken' : null);

	const memberLabel = (n: string) =>
		t('mwan3.member_label', {
			name: n,
			interface: str(n, 'interface') || '—',
			metric: num(n, 'metric', '1'),
			weight: num(n, 'weight', '1'),
		});

	const targetOk = (v: string) =>
		v === '' || validators.ipaddr(v) === null || validators.hostname(v) === null
			? null
			: 'mwan3.target_invalid';
	const maskOk = (v: string) =>
		v === '' || /^0x[0-9a-fA-F]{1,8}$/.test(v) ? null : 'mwan3.mask_invalid';

	function freeName(prefix: string, used: string[]): string {
		for (let i = 1; ; i++)
			if (!taken.includes(`${prefix}${i}`) && !used.includes(`${prefix}${i}`))
				return `${prefix}${i}`;
	}

	function interfaceDefaults(name: string) {
		const proto = String(uci.get('network', name, 'proto') ?? '');
		const v6 = ['dhcpv6', '6in4', '6rd', '6to4', 'dslite'].includes(proto);
		return {
			enabled: '1',
			family: v6 ? 'ipv6' : 'ipv4',
			// The targets mwan3 ships for its own example interfaces.
			track_ip: v6
				? ['2606:4700:4700::1111', '2620:0:ccc::2']
				: ['1.1.1.1', '208.67.222.222'],
			reliability: '1',
		};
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
				uci.set('mwan3', p, 'use_member', keep);
		}
	}
	function removedPolicy(name: string) {
		for (const r of rules)
			if (str(r, 'use_policy') === name) uci.set('mwan3', r, 'use_policy', null);
	}

	async function refresh() {
		try {
			st = await api.status();
		} catch {
			// best effort: the configuration stays usable
		}
	}

	onMount(() => {
		void host.uci.load('mwan3', 'network');
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			toasts.success(t(`mwan3.started.${action}`));
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}

	const badge = (s: string) =>
		s === 'online'
			? 'badge-success'
			: s === 'offline'
				? 'badge-error'
				: s === 'connecting' || s === 'disconnecting'
					? 'badge-warning'
					: 'badge-ghost';
	const since = (i: IfaceState) =>
		i.status === 'online' && i.online
			? t('mwan3.online_for', { time: formatDuration(i.online) })
			: i.status === 'offline' && i.offline
				? t('mwan3.offline_for', { time: formatDuration(i.offline) })
				: '—';
	const targetText = (i: IfaceState) =>
		i.targets
			.map((x) => `${x.ip} ${x.state}${x.latency != null ? ` (${x.latency} ms)` : ''}`)
			.join(', ') || '—';
	const share = (p: PolicyState) =>
		p.members.length
			? p.members.map((m) => `${m.interface} ${m.percent}%`).join(', ')
			: p.fallback
				? t(`mwan3.fallback.${p.fallback}`)
				: '—';
	const policyRows = $derived(
		st
			? [
					...st.policies.ipv4.map((p) => ({ ...p, family: 'IPv4' })),
					...st.policies.ipv6.map((p) => ({ ...p, family: 'IPv6' })),
				]
			: [],
	);

	const PROTOS = ['all', 'tcp', 'udp', 'icmp', 'esp', 'ah', 'gre'];
	const protoOf = (s: string) => str(s, 'proto') || 'all';
	const matchText = (s: string) => {
		const side = (ip: string, port: string) =>
			[ip || t('mwan3.any'), port ? `:${port}` : ''].join('');
		return `${protoOf(s)} ${side(str(s, 'src_ip'), str(s, 'src_port'))} → ${side(str(s, 'dest_ip'), str(s, 'dest_port'))}`;
	};
	const policyOptions = $derived([
		...policies.map((p) => ({ value: p, label: p })),
		{ value: 'default', label: t('mwan3.use.default') },
		{ value: 'unreachable', label: t('mwan3.use.unreachable') },
		{ value: 'blackhole', label: t('mwan3.use.blackhole') },
	]);
	const netOptions = (extra?: string) =>
		[...new Set([...(extra ? [extra] : []), ...netIfaces])].map((n) => ({
			value: n,
			label: n,
		}));
</script>

<Section title={t('mwan3.status')} description={t('mwan3.help')}>
	{#if st}
		<div class="flex flex-wrap items-center gap-2">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="mwan3-running"
				>{st.running ? t('mwan3.running') : t('mwan3.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="mwan3-boot"
				>{st.enabled ? t('mwan3.boot_on') : t('mwan3.boot_off')}</span
			>
		</div>
		{#if canRun}
			<div class="flex flex-wrap gap-2">
				{#if st.running}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run('stop')}
						data-testid="mwan3-stop"
						><Square size={16} aria-hidden="true" />{t('mwan3.stop')}</button
					>
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run('restart')}
						data-testid="mwan3-restart"
						><RotateCw size={16} aria-hidden="true" />{t('mwan3.restart')}</button
					>
				{:else}
					<button
						type="button"
						class="btn btn-sm btn-primary"
						disabled={working}
						onclick={() => run('start')}
						data-testid="mwan3-start"
						><Play size={16} aria-hidden="true" />{t('mwan3.start')}</button
					>
				{/if}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={() => run(st!.enabled ? 'disable' : 'enable')}
					data-testid="mwan3-boot-toggle"
					>{st.enabled ? t('mwan3.disable') : t('mwan3.enable')}</button
				>
			</div>
		{/if}

		{#if st.running}
			<!-- Scrollable region: focusable so keyboard users can scroll it. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				class="overflow-x-auto"
				role="region"
				tabindex="0"
				aria-label={t('mwan3.interfaces_state')}
			>
				<table class="table-sm nuci-stack table" data-testid="mwan3-state">
					<thead>
						<tr>
							<th>{t('mwan3.interface')}</th>
							<th>{t('mwan3.state')}</th>
							<th>{t('mwan3.tracking')}</th>
							<th>{t('mwan3.since')}</th>
							<th>{t('mwan3.targets')}</th>
						</tr>
					</thead>
					<tbody>
						{#each st.interfaces as i (i.name)}
							<tr data-iface={i.name}>
								<td data-label={t('mwan3.interface')} class="font-mono text-xs"
									>{i.name}
									<span class="text-base-content/70">{i.family}</span></td
								>
								<td data-label={t('mwan3.state')}
									><span
										class="badge badge-sm {badge(i.status)}"
										data-status={i.status}>{t(`mwan3.st.${i.status}`)}</span
									></td
								>
								<td data-label={t('mwan3.tracking')}
									>{t(`mwan3.track.${i.tracking}`)}</td
								>
								<td data-label={t('mwan3.since')}>{since(i)}</td>
								<td data-label={t('mwan3.targets')} class="font-mono text-xs"
									>{targetText(i)}</td
								>
							</tr>
						{:else}
							<tr
								><td colspan="5" class="text-base-content/70 py-4 text-center"
									>{t('mwan3.no_interfaces')}</td
								></tr
							>
						{/each}
					</tbody>
				</table>
			</div>

			<h3 class="text-sm font-semibold">{t('mwan3.policies_state')}</h3>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				class="overflow-x-auto"
				role="region"
				tabindex="0"
				aria-label={t('mwan3.policies_state')}
			>
				<table class="table-sm nuci-stack table" data-testid="mwan3-policies-state">
					<thead>
						<tr>
							<th>{t('mwan3.policy')}</th>
							<th>{t('mwan3.family')}</th>
							<th>{t('mwan3.distribution')}</th>
						</tr>
					</thead>
					<tbody>
						{#each policyRows as p (p.family + p.name)}
							<tr data-policy={p.name} data-family={p.family}>
								<td data-label={t('mwan3.policy')} class="font-mono text-xs"
									>{p.name}</td
								>
								<td data-label={t('mwan3.family')}>{p.family}</td>
								<td data-label={t('mwan3.distribution')} class="font-mono text-xs"
									>{share(p)}</td
								>
							</tr>
						{:else}
							<tr
								><td colspan="3" class="text-base-content/70 py-4 text-center"
									>{t('mwan3.no_policies_state')}</td
								></tr
							>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<p class="text-sm">{t('mwan3.not_running')}</p>
		{/if}

		{#if st.log.length}
			<details>
				<summary class="cursor-pointer text-sm">{t('mwan3.log')}</summary>
				<!-- Scrollable region: focusable so keyboard users can scroll it. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<pre
					class="bg-base-200 mt-2 max-h-64 overflow-auto rounded p-2 text-xs whitespace-pre-wrap"
					role="region"
					tabindex="0"
					aria-label={t('mwan3.log')}
					data-testid="mwan3-log">{st.log
						.map((l) => `${l.time} ${l.source}: ${l.text}`)
						.join('\n')}</pre>
			</details>
		{/if}
	{:else}
		<span class="loading loading-spinner" role="status" aria-label={t('mwan3.loading')}></span>
	{/if}
</Section>

{#if loaded}
	<Section title={t('mwan3.config')} description={t('mwan3.config_help')}>
		<ol class="list-decimal space-y-1 pl-5 text-sm" data-testid="mwan3-howto">
			<li>{t('mwan3.how_interfaces')}</li>
			<li>{t('mwan3.how_members')}</li>
			<li>{t('mwan3.how_policies')}</li>
			<li>{t('mwan3.how_rules')}</li>
		</ol>
		<Tabs
			tabs={[
				{ id: 'interfaces', label: t('mwan3.tab.interfaces') },
				{ id: 'members', label: t('mwan3.tab.members') },
				{ id: 'policies', label: t('mwan3.tab.policies') },
				{ id: 'rules', label: t('mwan3.tab.rules') },
				{ id: 'global', label: t('mwan3.tab.global') },
			]}
			bind:active={tab}
		>
			{#snippet children(active)}
				{#if active === 'interfaces'}
					<NamedList
						config="mwan3"
						type="interface"
						testid="mwan3-interfaces"
						nameKind="choice"
						choices={addable.map((n) => ({ value: n, label: n }))}
						nameLabel={t('mwan3.network_interface')}
						nameHelp={addable.length
							? t('mwan3.network_interface_help')
							: t('mwan3.no_more_interfaces')}
						addLabel={t('mwan3.add_interface')}
						editTitle={t('mwan3.interface')}
						empty={t('mwan3.no_interfaces_config')}
						defaults={interfaceDefaults}
						onremove={removedInterface}
						columns={[
							{ key: 'name', label: t('mwan3.interface'), format: (s) => s },
							{
								key: 'enabled',
								label: t('mwan3.enabled'),
								format: (s) =>
									flag(s, 'enabled') ? t('mwan3.yes') : t('mwan3.no'),
							},
							{
								key: 'family',
								label: t('mwan3.family'),
								format: (s) => num(s, 'family', 'ipv4'),
							},
							{
								key: 'targets',
								label: t('mwan3.targets'),
								format: (s) => list(s, 'track_ip').join(', ') || '—',
							},
							{
								key: 'reliability',
								label: t('mwan3.reliability'),
								format: (s) => num(s, 'reliability', '1'),
							},
						]}
					>
						{#snippet editor(s)}
							{@const method = str(s, 'track_method') || 'ping'}
							<p class="text-sm font-semibold" data-testid="mwan3-iface-name">{s}</p>
							<Toggle
								label={t('mwan3.enabled')}
								uci="mwan3.{s}.enabled"
								testid="mwan3-iface-enabled"
							/>
							<Select
								label={t('mwan3.family')}
								uci="mwan3.{s}.family"
								options={['ipv4', 'ipv6'].map((f) => ({ value: f, label: f }))}
								placeholder="ipv4"
								description={t('mwan3.family_help')}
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
								options={[
									'ping',
									'arping',
									'httping',
									'nping-tcp',
									'nping-udp',
									'nping-icmp',
									'nslookup',
								].map((m) => ({ value: m, label: m }))}
								placeholder="ping"
								description={t('mwan3.track_method_help')}
							/>
							<TextField
								label={t('mwan3.reliability')}
								uci="mwan3.{s}.reliability"
								validate={V.reliability}
								placeholder="1"
								description={t('mwan3.reliability_help')}
								testid="mwan3-iface-reliability"
							/>
							<TextField
								label={t('mwan3.count')}
								uci="mwan3.{s}.count"
								validate={V.count}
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
								validate={V.reliability}
								placeholder="5"
								description={t('mwan3.down_help')}
							/>
							<TextField
								label={t('mwan3.up')}
								uci="mwan3.{s}.up"
								validate={V.reliability}
								placeholder="5"
								description={t('mwan3.up_help')}
							/>
							<details>
								<summary class="cursor-pointer text-sm"
									>{t('mwan3.advanced')}</summary
								>
								<div class="mt-2 flex flex-col gap-1">
									<TextField
										label={t('mwan3.size')}
										uci="mwan3.{s}.size"
										validate={V.size}
										placeholder="56"
										description={t('mwan3.size_help')}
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
									<Toggle
										label={t('mwan3.keep_failure_interval')}
										uci="mwan3.{s}.keep_failure_interval"
										description={t('mwan3.keep_failure_interval_help')}
									/>
									<TextField
										label={t('mwan3.recovery_interval')}
										uci="mwan3.{s}.recovery_interval"
										validate={V.secs}
										description={t('mwan3.recovery_interval_help')}
									/>
									<Select
										label={t('mwan3.initial_state')}
										uci="mwan3.{s}.initial_state"
										options={['online', 'offline'].map((x) => ({
											value: x,
											label: t(`mwan3.st.${x}`),
										}))}
										placeholder={t('mwan3.st.online')}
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
										].map((x) => ({
											value: x,
											label: t(`mwan3.flush.${x}`),
										}))}
										description={t('mwan3.flush_conntrack_help')}
									/>
									{#if method === 'httping'}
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
											validate={V.thresholds}
											placeholder="1000"
										/>
										<TextField
											label={t('mwan3.recovery_latency')}
											uci="mwan3.{s}.recovery_latency"
											validate={V.thresholds}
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
								</div>
							</details>
						{/snippet}
					</NamedList>
				{:else if active === 'members'}
					<NamedList
						config="mwan3"
						type="member"
						testid="mwan3-members"
						nameKind="text"
						validateName={newName}
						nameLabel={t('mwan3.member_name')}
						nameHelp={t('mwan3.name_help')}
						suggest={() => freeName('member', [])}
						addLabel={t('mwan3.add_member')}
						editTitle={t('mwan3.member')}
						empty={t('mwan3.no_members')}
						defaults={() => ({ interface: ifaces[0] ?? '', metric: '1', weight: '1' })}
						onremove={removedMember}
						columns={[
							{ key: 'name', label: t('mwan3.member'), format: (s) => s },
							{
								key: 'interface',
								label: t('mwan3.interface'),
								format: (s) => str(s, 'interface') || '—',
							},
							{
								key: 'metric',
								label: t('mwan3.metric'),
								format: (s) => num(s, 'metric', '1'),
							},
							{
								key: 'weight',
								label: t('mwan3.weight'),
								format: (s) => num(s, 'weight', '1'),
							},
						]}
					>
						{#snippet editor(s)}
							<p class="text-sm font-semibold">{s}</p>
							<Select
								label={t('mwan3.interface')}
								uci="mwan3.{s}.interface"
								options={ifaces.map((n) => ({ value: n, label: n }))}
								placeholder={t('mwan3.choose')}
								description={ifaces.length
									? undefined
									: t('mwan3.member_no_interface')}
								testid="mwan3-member-interface"
							/>
							<TextField
								label={t('mwan3.metric')}
								uci="mwan3.{s}.metric"
								validate={V.metric}
								placeholder="1"
								description={t('mwan3.metric_help')}
								testid="mwan3-member-metric"
							/>
							<TextField
								label={t('mwan3.weight')}
								uci="mwan3.{s}.weight"
								validate={V.weight}
								placeholder="1"
								description={t('mwan3.weight_help')}
								testid="mwan3-member-weight"
							/>
						{/snippet}
					</NamedList>
				{:else if active === 'policies'}
					<NamedList
						config="mwan3"
						type="policy"
						testid="mwan3-policies"
						nameKind="text"
						validateName={newName}
						nameLabel={t('mwan3.policy_name')}
						nameHelp={t('mwan3.name_help')}
						suggest={() => freeName('policy', [])}
						addLabel={t('mwan3.add_policy')}
						editTitle={t('mwan3.policy')}
						empty={t('mwan3.no_policies')}
						defaults={() => ({ last_resort: 'unreachable' })}
						onremove={removedPolicy}
						columns={[
							{ key: 'name', label: t('mwan3.policy'), format: (s) => s },
							{
								key: 'members',
								label: t('mwan3.members'),
								format: (s) => list(s, 'use_member').join(', ') || '—',
							},
							{
								key: 'last_resort',
								label: t('mwan3.last_resort'),
								format: (s) =>
									t(`mwan3.fallback.${str(s, 'last_resort') || 'unreachable'}`),
							},
						]}
					>
						{#snippet editor(s)}
							<p class="text-sm font-semibold">{s}</p>
							<ListField
								label={t('mwan3.members')}
								uci="mwan3.{s}.use_member"
								options={members.map((m) => ({ value: m, label: memberLabel(m) }))}
								description={members.length
									? t('mwan3.use_member_help')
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
								placeholder={t('mwan3.fallback.unreachable')}
								description={t('mwan3.last_resort_help')}
							/>
						{/snippet}
					</NamedList>
				{:else if active === 'rules'}
					<p class="text-base-content/70 text-sm">{t('mwan3.rules_order')}</p>
					<NamedList
						config="mwan3"
						type="rule"
						testid="mwan3-rules"
						nameKind="text"
						movable
						validateName={newName}
						nameLabel={t('mwan3.rule_name')}
						nameHelp={t('mwan3.name_help')}
						suggest={() => freeName('rule', [])}
						addLabel={t('mwan3.add_rule')}
						editTitle={t('mwan3.rule')}
						empty={t('mwan3.no_rules')}
						defaults={() => ({ proto: 'all', use_policy: policies[0] ?? 'default' })}
						columns={[
							{ key: 'name', label: t('mwan3.rule'), format: (s) => s },
							{ key: 'match', label: t('mwan3.match'), format: matchText },
							{
								key: 'policy',
								label: t('mwan3.policy'),
								format: (s) => str(s, 'use_policy') || '—',
							},
							{
								key: 'sticky',
								label: t('mwan3.sticky'),
								format: (s) => (flag(s, 'sticky') ? t('mwan3.yes') : t('mwan3.no')),
							},
						]}
					>
						{#snippet editor(s)}
							{@const proto = protoOf(s)}
							<p class="text-sm font-semibold">{s}</p>
							<Select
								label={t('mwan3.use_policy')}
								uci="mwan3.{s}.use_policy"
								options={policyOptions}
								placeholder={t('mwan3.choose')}
								description={t('mwan3.use_policy_help')}
								testid="mwan3-rule-policy"
							/>
							<Select
								label={t('mwan3.proto')}
								uci="mwan3.{s}.proto"
								options={[
									...new Set([
										...PROTOS,
										...(str(s, 'proto') ? [str(s, 'proto')] : []),
									]),
								].map((p) => ({
									value: p,
									label: p === 'all' ? t('mwan3.proto_all') : p,
								}))}
								placeholder={t('mwan3.proto_all')}
								testid="mwan3-rule-proto"
							/>
							<Select
								label={t('mwan3.family')}
								uci="mwan3.{s}.family"
								options={[
									{ value: 'any', label: t('mwan3.family_any') },
									{ value: 'ipv4', label: 'ipv4' },
									{ value: 'ipv6', label: 'ipv6' },
								]}
								placeholder={t('mwan3.family_any')}
								description={t('mwan3.rule_family_help')}
								testid="mwan3-rule-family"
							/>
							<TextField
								label={t('mwan3.src_ip')}
								uci="mwan3.{s}.src_ip"
								validate={validators.ipOrCidr}
								description={t('mwan3.address_help')}
								testid="mwan3-rule-src-ip"
							/>
							<Select
								label={t('mwan3.src_iface')}
								uci="mwan3.{s}.src_iface"
								options={[
									{ value: '', label: t('mwan3.any') },
									...netOptions(str(s, 'src_iface')),
								]}
								description={t('mwan3.src_iface_help')}
							/>
							<TextField
								label={t('mwan3.dest_ip')}
								uci="mwan3.{s}.dest_ip"
								validate={validators.ipOrCidr}
								description={t('mwan3.address_help')}
								testid="mwan3-rule-dest-ip"
							/>
							{#if proto === 'tcp' || proto === 'udp'}
								<TextField
									label={t('mwan3.src_port')}
									uci="mwan3.{s}.src_port"
									validate={portList}
									description={t('mwan3.ports_help')}
								/>
								<TextField
									label={t('mwan3.dest_port')}
									uci="mwan3.{s}.dest_port"
									validate={portList}
									description={t('mwan3.ports_help')}
									testid="mwan3-rule-dest-port"
								/>
							{:else}
								<p class="text-base-content/70 text-sm">
									{t('mwan3.ports_need_proto')}
								</p>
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
							<Toggle
								label={t('mwan3.logging')}
								uci="mwan3.{s}.logging"
								description={t('mwan3.rule_logging_help')}
							/>
						{/snippet}
					</NamedList>
				{:else if uci.getSection('mwan3', 'globals')}
					<Toggle
						label={t('mwan3.global_logging')}
						uci="mwan3.globals.logging"
						description={t('mwan3.global_logging_help')}
					/>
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
						].map((x) => ({ value: x, label: x }))}
						placeholder="notice"
					/>
					<TextField
						label={t('mwan3.mmx_mask')}
						uci="mwan3.globals.mmx_mask"
						validate={maskOk}
						placeholder="0x3F00"
						description={t('mwan3.mmx_mask_help')}
						testid="mwan3-mask"
					/>
					<Toggle
						label={t('mwan3.source_routing')}
						uci="mwan3.globals.source_routing"
						description={t('mwan3.source_routing_help')}
					/>
					<DynamicList
						label={t('mwan3.rt_table_lookup')}
						uci="mwan3.globals.rt_table_lookup"
						validate={(v) =>
							v === '' || /^[A-Za-z0-9_.-]{1,32}$/.test(v)
								? null
								: 'mwan3.table_invalid'}
						description={t('mwan3.rt_table_lookup_help')}
					/>
				{:else}
					<p class="text-sm">{t('mwan3.no_globals')}</p>
				{/if}
			{/snippet}
		</Tabs>
	</Section>
{/if}
