<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → banIP: blocking of IP addresses, networks, countries and ASNs
	with banIP (nftables sets). Settings and feed selection are uci (staged in
	the host; the nuci-banip service reloads banIP after the apply); the local
	allow- and blocklists are files saved directly, followed by a reload.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { FileText, Play, RefreshCw, Search, Square } from '@lucide/svelte';
	import {
		DataTable,
		DynamicList,
		getNuciContext,
		ListField,
		poll,
		Section,
		Select,
		Stat,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type SelectOption,
		type Validator,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		banipApi,
		allowflag,
		expiry,
		ifname,
		logterm,
		validLine,
		validNet,
		type Action,
		type BanipStatus,
		type Country,
		type Feed,
		type ListName,
		type LogEntry,
		type Report,
	} from './api';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(banipApi(host));
	const G = 'banip.global';

	let tab = $state('overview');
	let st = $state<BanipStatus | null>(null);
	let feeds = $state<Feed[]>([]);
	let customFeeds = $state(false);
	let countries = $state<Country[]>([]);
	let regions = $state<string[]>([]);
	let log = $state<LogEntry[]>([]);
	let report = $state<Report | null>(null);
	let text = $state<Record<ListName, string>>({ allow: '', block: '' });
	let saved = $state<Record<ListName, string>>({ allow: '', block: '' });
	let limited = $state<Record<ListName, boolean>>({ allow: false, block: false });
	let saving = $state<ListName | null>(null);
	let ip = $state('');
	let setName = $state('');
	let hitsOnly = $state(false);
	let busy = $state(false);
	let error = $state('');

	const canWrite = $derived(host.hasAccess('nuci-app-banip', 'write'));
	const running = $derived(
		st?.job.running || st?.report_job.running || st?.busy || st?.state === 'processing',
	);
	const active = $derived(st?.state === 'active');
	const loaded = $derived(uci.isLoaded('banip'));
	const autodetect = $derived(
		loaded ? uci.get('banip', 'global', 'ban_autodetect') !== '0' : true,
	);
	const feedSel = $derived(loaded ? toList(uci.get('banip', 'global', 'ban_feed')) : []);
	const allowOnly = $derived(
		loaded ? uci.get('banip', 'global', 'ban_allowlistonly') === '1' : false,
	);
	const counting = $derived(loaded ? uci.get('banip', 'global', 'ban_nftcount') === '1' : false);
	const logRate = $derived(loaded ? uci.get('banip', 'global', 'ban_logratelimit') : undefined);
	// Feed-selection options: every feed plus the two local lists.
	const feedOptions = $derived([
		...feeds.map((f) => ({ value: f.name, label: f.name })),
		{ value: 'allowlist', label: t('banip.local_allow') },
		{ value: 'blocklist', label: t('banip.local_block') },
	]);

	interface Field {
		opt: string;
		kind: 'toggle' | 'text' | 'select' | 'list' | 'multi';
		label: string;
		help?: string;
		dflt?: boolean;
		ph?: string;
		v?: Validator;
		options?: SelectOption[];
		show?: boolean;
		/** Summary text: the field sits in a collapsed <details>. */
		fold?: string;
	}
	interface Sec {
		title: string;
		desc?: string;
		show?: boolean;
		fields: Field[];
	}
	const dflt = (v: string) => ({ value: '', label: t('banip.default_value', { value: v }) });
	const toggle = (opt: string, label: string, d = false, help = true): Field => ({
		opt,
		kind: 'toggle',
		label,
		dflt: d,
		help: help ? `${label}_help` : undefined,
	});
	const nat = (lo: number, hi: number) => validators.integer(lo, hi);
	const num_field = (
		opt: string,
		label: string,
		ph: string,
		v: Validator,
		help?: string,
	): Field => ({
		opt,
		kind: 'text',
		label,
		ph,
		v,
		help,
	});

	const feedSections = $derived<Sec[]>([
		{
			title: 'banip.feeds',
			desc: customFeeds ? 'banip.feeds_custom' : 'banip.feeds_help',
			fields: [
				{
					opt: 'ban_feed',
					kind: 'multi',
					label: 'banip.feeds_label',
					options: feeds.map((f) => ({
						value: f.name,
						label: t('banip.feed_label', {
							name: f.name,
							descr: f.descr,
							dir: t(`banip.dir.${f.chain}`),
						}),
					})),
				},
			],
		},
		{
			title: 'banip.countries',
			desc: 'banip.countries_help',
			show: feedSel.includes('country'),
			fields: [
				{
					opt: 'ban_region',
					kind: 'multi',
					label: 'banip.regions',
					options: regions.map((r) => ({ value: r, label: r })),
				},
				{
					opt: 'ban_country',
					kind: 'multi',
					label: 'banip.country_label',
					fold: t('banip.country_list', {
						count: toList(loaded ? uci.get('banip', 'global', 'ban_country') : [])
							.length,
					}),
					options: countries.map((c) => ({
						value: c.code,
						label: t('banip.country_value', {
							name: c.name,
							code: c.code.toUpperCase(),
						}),
					})),
				},
				toggle('ban_countrysplit', 'banip.countrysplit', false, false),
			],
		},
		{
			title: 'banip.asn',
			desc: 'banip.asn_help',
			show: feedSel.includes('asn'),
			fields: [
				{
					opt: 'ban_asn',
					kind: 'list',
					label: 'banip.asn_label',
					ph: '13335',
					v: (v) => (/^[0-9]{1,10}$/.test(v) ? null : 'banip.asn_invalid'),
				},
				toggle('ban_asnsplit', 'banip.asnsplit', false, false),
			],
		},
		{
			title: 'banip.direction',
			desc: 'banip.direction_help',
			show: feeds.length > 0,
			fields: [
				['ban_feedin', 'banip.feedin'],
				['ban_feedout', 'banip.feedout'],
				['ban_feedinout', 'banip.feedinout'],
				['ban_feedreset', 'banip.feedreset'],
				['ban_feedcomplete', 'banip.feedcomplete'],
			].map(([opt, label]) => ({
				opt: opt!,
				kind: 'multi' as const,
				label: label!,
				options: feedOptions,
			})),
		},
	]);

	const listField = (
		opt: string,
		label: string,
		ph: string | undefined,
		v: Validator,
		help?: string,
	): Field => ({
		opt,
		kind: 'list',
		label,
		ph,
		v,
		help,
	});

	const settingSections = $derived<Sec[]>([
		{
			title: 'banip.general',
			fields: [
				toggle('ban_autodetect', 'banip.autodetect', true),
				{ ...toggle('ban_protov4', 'banip.protov4', false, false), show: !autodetect },
				{ ...toggle('ban_protov6', 'banip.protov6', false, false), show: !autodetect },
				{
					...listField('ban_dev', 'banip.dev', 'eth1', ifname),
					show: !autodetect,
				},
				{ ...listField('ban_ifv4', 'banip.ifv4', 'wan', ifname), show: !autodetect },
				{ ...listField('ban_ifv6', 'banip.ifv6', 'wan6', ifname), show: !autodetect },
				listField('ban_trigger', 'banip.trigger', 'wan', ifname, 'banip.trigger_help'),
				num_field('ban_triggerdelay', 'banip.triggerdelay', '20', nat(1, 300)),
				toggle('ban_nftcount', 'banip.nftcount'),
				toggle('ban_deduplicate', 'banip.deduplicate', true, false),
			],
		},
		{
			title: 'banip.blocking',
			desc: 'banip.blocking_help',
			fields: [
				{
					opt: 'ban_blockpolicy',
					kind: 'select',
					label: 'banip.blockpolicy',
					options: [
						dflt('drop'),
						{ value: 'drop', label: t('banip.policy.drop') },
						{ value: 'reject', label: t('banip.policy.reject') },
					],
				},
				toggle('ban_bcp38', 'banip.bcp38'),
				num_field(
					'ban_allowflag',
					'banip.allowflag',
					'tcp 80 443-445',
					allowflag,
					'banip.allowflag_help',
				),
				num_field(
					'ban_icmplimit',
					'banip.icmplimit',
					'25',
					nat(0, 1000),
					'banip.limit_help',
				),
				num_field('ban_synlimit', 'banip.synlimit', '10', nat(0, 1000), 'banip.limit_help'),
				num_field(
					'ban_udplimit',
					'banip.udplimit',
					'100',
					nat(0, 5000),
					'banip.limit_help',
				),
				toggle('ban_autoallowlist', 'banip.autoallowlist', true),
				{
					opt: 'ban_autoallowuplink',
					kind: 'select',
					label: 'banip.autoallowuplink',
					options: [
						dflt('subnet'),
						{ value: 'subnet', label: t('banip.uplink_subnet') },
						{ value: 'ip', label: t('banip.uplink_ip') },
						{ value: 'disable', label: t('banip.uplink_disable') },
					],
				},
				toggle('ban_autoblocklist', 'banip.autoblocklist', true),
				toggle('ban_autoblocksubnet', 'banip.autoblocksubnet', false, false),
				num_field('ban_nftexpiry', 'banip.nftexpiry', '1d', expiry, 'banip.nftexpiry_help'),
				toggle('ban_allowlistonly', 'banip.allowlistonly'),
				{
					...toggle('ban_monitorallowed', 'banip.monitorallowed', false, false),
					show: allowOnly,
				},
			],
		},
		{
			title: 'banip.logging',
			desc: 'banip.logging_help',
			fields: [
				toggle('ban_logprerouting', 'banip.logprerouting', false, false),
				toggle('ban_loginbound', 'banip.loginbound', false, false),
				toggle('ban_logoutbound', 'banip.logoutbound', false, false),
				{
					opt: 'ban_nftloglevel',
					kind: 'select',
					label: 'banip.nftloglevel',
					options: [
						dflt('warn'),
						...['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'].map(
							(v) => ({ value: v, label: v }),
						),
					],
				},
				num_field('ban_logratelimit', 'banip.logratelimit', '10', nat(0, 100)),
				{
					...num_field('ban_logburstlimit', 'banip.logburstlimit', '5', nat(1, 50)),
					show: logRate !== '0',
				},
				num_field(
					'ban_loglimit',
					'banip.loglimit',
					'100',
					nat(0, 1000),
					'banip.loglimit_help',
				),
				num_field('ban_logcount', 'banip.logcount', '1', nat(1, 10)),
				listField('ban_logterm', 'banip.logterm', undefined, logterm, 'banip.logterm_help'),
			],
		},
		{
			title: 'banip.advanced',
			desc: 'banip.advanced_help',
			fields: [
				{
					opt: 'ban_nftpolicy',
					kind: 'select',
					label: 'banip.nftpolicy',
					options: [
						dflt('memory'),
						{ value: 'memory', label: t('banip.nftpolicy.memory') },
						{ value: 'performance', label: t('banip.nftpolicy.performance') },
					],
				},
				num_field('ban_nftpriority', 'banip.nftpriority', '-100', nat(-400, 400)),
			],
		},
	]);

	function toList(v: unknown): string[] {
		return Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? v.split(/\s+/) : [];
	}
	const rows = (s: string) => s.split('\n').map((l) => l.replace(/[ \t\r]+$/, ''));
	const invalid = (l: ListName) => rows(text[l]).filter((x) => !validLine(x));
	const dirty = (l: ListName) => text[l].replace(/\s+$/, '') !== saved[l].replace(/\s+$/, '');

	const stateClass = (s: string | null) =>
		s === 'active'
			? 'badge-success'
			: s === 'error'
				? 'badge-error'
				: s === 'processing' || s === 'stopped'
					? 'badge-warning'
					: 'badge-ghost';
	const num = (n: number | null | undefined) =>
		n == null ? null : n.toLocaleString(host.locale);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error)?.message ?? e);
		}
	}
	async function refreshLog() {
		if (tab !== 'overview') return;
		try {
			log = (await api.log()).lines;
		} catch {
			/* the status poll shows errors */
		}
	}
	async function refreshReport() {
		try {
			report = await api.report();
		} catch {
			/* optional */
		}
	}

	async function loadLists() {
		const l = await api.lists();
		saved = { allow: l.allow.join('\n'), block: l.block.join('\n') };
		text = { ...saved };
		limited = l.limited;
	}

	async function act(fn: () => Promise<unknown>) {
		busy = true;
		error = '';
		try {
			await fn();
		} catch (e) {
			error = String((e as Error)?.message ?? e);
		} finally {
			busy = false;
		}
		await refresh();
	}

	const runAction = (action: Action) =>
		act(async () => {
			await api.run(action);
			toasts.success(t(`banip.started_${action}`));
		});

	const saveList = (l: ListName) =>
		act(async () => {
			saving = l;
			try {
				const r = await api.setList(l, rows(text[l]));
				await loadLists();
				toasts.success(
					r.reloaded
						? r.job
							? t('banip.list_saved')
							: t('banip.list_saved_busy')
						: t('banip.list_saved_idle'),
				);
			} finally {
				saving = null;
			}
		});

	const search = () => act(() => api.search(ip.trim()));
	const content = () => act(() => api.content(setName.trim(), hitsOnly));

	// When the report job finishes, show its figures.
	let reportWas = false;
	$effect(() => {
		const now = !!st?.report_job.running;
		if (reportWas && !now) void refreshReport();
		reportWas = now;
	});

	onMount(() => {
		void host.uci.load('banip');
		void api
			.feeds()
			.then((f) => {
				feeds = f.feeds;
				customFeeds = f.custom;
			})
			.catch(() => {});
		void api
			.countries()
			.then((c) => {
				countries = c.countries;
				regions = c.regions;
			})
			.catch(() => {});
		void loadLists().catch(() => {});
		void refreshReport();
		void refreshLog();
		const stop = poll(refresh, 3000);
		const stopLog = poll(refreshLog, 6000);
		return () => {
			stop();
			stopLog();
		};
	});
</script>

{#if error}<div role="alert" class="alert alert-error">{error}</div>{/if}

<Tabs
	tabs={[
		{ id: 'overview', label: t('banip.tab.overview') },
		{ id: 'feeds', label: t('banip.tab.feeds') },
		{ id: 'settings', label: t('banip.tab.settings') },
		{ id: 'lists', label: t('banip.tab.lists') },
		{ id: 'tools', label: t('banip.tab.tools') },
	]}
	bind:active={tab}
>
	{#snippet children(active_tab)}
		<div class="flex flex-col gap-4">
			{#if active_tab === 'overview'}
				<Section
					title={t('banip.title')}
					description={t('banip.help')}
					testid="banip-status"
				>
					{#snippet actions()}
						{#if st}
							<span class="badge {stateClass(st.state)}" data-testid="banip-state"
								>{st.state
									? t(`banip.state.${st.state}`)
									: t('banip.state.none')}</span
							>
						{/if}
					{/snippet}
					{#if loaded}
						<Toggle
							label={t('banip.enabled')}
							uci="{G}.ban_enabled"
							default={false}
							description={t('banip.enabled_help')}
							testid="banip-enabled"
						/>
					{/if}
					<dl class="max-w-xl">
						<Stat
							label={t('banip.elements')}
							value={num(st?.elements)}
							testid="banip-elements"
						/>
						<Stat label={t('banip.sets')} value={num(st?.sets)} testid="banip-sets" />
						<Stat
							label={t('banip.chains_rules')}
							value={st?.chains != null
								? t('banip.chains_rules_value', {
										chains: st.chains,
										rules: st.rules ?? 0,
									})
								: null}
						/>
						<Stat
							label={t('banip.wan')}
							value={st?.wan_devices.length ? st.wan_devices.join(', ') : null}
						/>
						<Stat
							label={t('banip.uplink')}
							value={st?.uplink.length ? st.uplink.join(', ') : null}
						/>
						<Stat
							label={t('banip.last_run')}
							value={st?.last_run
								? t('banip.last_run_value', {
										time: st.last_run.time,
										seconds: st.last_run.duration,
									})
								: null}
						/>
						<Stat label={t('banip.version')} value={st?.version ?? null} />
					</dl>
					{#if canWrite}
						<div class="flex flex-wrap gap-2">
							<button
								type="button"
								class="btn btn-sm"
								disabled={busy || running}
								onclick={() => runAction('reload')}
								data-testid="banip-reload"
								><RefreshCw size={16} aria-hidden="true" />{t(
									'banip.reload',
								)}</button
							>
							{#if active}
								<button
									type="button"
									class="btn btn-sm"
									disabled={busy || running}
									onclick={() => runAction('restart')}
									data-testid="banip-restart"
									><RefreshCw size={16} aria-hidden="true" />{t(
										'banip.restart',
									)}</button
								>
								<button
									type="button"
									class="btn btn-sm"
									disabled={busy || running}
									onclick={() => runAction('stop')}
									data-testid="banip-stop"
									><Square size={16} aria-hidden="true" />{t(
										'banip.stop',
									)}</button
								>
							{:else}
								<button
									type="button"
									class="btn btn-sm"
									disabled={busy || running}
									onclick={() => runAction('start')}
									data-testid="banip-start"
									><Play size={16} aria-hidden="true" />{t('banip.start')}</button
								>
							{/if}
						</div>
					{/if}
					{#if st && !st.job.running && st.job.rc != null && st.job.rc !== 0}
						<div role="alert" class="alert alert-warning text-sm">
							{t('banip.busy')}
						</div>
					{/if}
					{#if st && !st.autostart}
						<div role="status" class="alert alert-info text-sm">
							{t('banip.no_autostart')}
						</div>
					{/if}
				</Section>

				<Section title={t('banip.log')} description={t('banip.log_help')}>
					{#if log.length}
						<!-- Scrollable region: focusable so keyboard users can scroll it. -->
						<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
						<pre
							class="bg-base-200 max-h-64 overflow-auto rounded p-2 text-xs whitespace-pre-wrap"
							role="region"
							tabindex="0"
							aria-label={t('banip.log')}
							data-testid="banip-log">{log
								.map((l) => `${l.time} ${l.level} ${l.text}`)
								.join('\n')}</pre>
					{:else}
						<p class="text-base-content/70 text-sm">{t('banip.log_empty')}</p>
					{/if}
				</Section>
			{:else if active_tab === 'feeds' || active_tab === 'settings'}
				{#if loaded}
					{#each active_tab === 'feeds' ? feedSections : settingSections as s (s.title)}
						{#if s.show !== false}
							<Section
								title={t(s.title)}
								description={s.desc ? t(s.desc) : undefined}
							>
								{#each s.fields as f (f.opt)}
									{#if f.show !== false}
										{#if f.fold}
											<details>
												<summary class="cursor-pointer text-sm"
													>{f.fold}</summary
												>
												<div class="mt-2">{@render field(f)}</div>
											</details>
										{:else}
											{@render field(f)}
										{/if}
									{/if}
								{/each}
							</Section>
						{/if}
					{/each}
				{:else}
					<span
						class="loading loading-spinner"
						role="status"
						aria-label={t('banip.loading')}
					></span>
				{/if}
			{:else if active_tab === 'lists'}
				{#each ['block', 'allow'] as const as l (l)}
					<Section
						title={t(`banip.list_${l}`)}
						description={t(`banip.list_${l}_help`)}
						testid="banip-list-{l}-section"
					>
						<label class="fieldset">
							<span class="fieldset-legend">{t('banip.entries')}</span>
							<textarea
								class="textarea h-44 w-full font-mono text-sm"
								bind:value={text[l]}
								readonly={!canWrite || limited[l]}
								spellcheck="false"
								autocapitalize="off"
								placeholder="203.0.113.7"
								data-testid="banip-list-{l}"></textarea>
						</label>
						<p class="text-base-content/70 text-sm">{t('banip.entries_help')}</p>
						{#if limited[l]}
							<p class="text-warning text-sm" role="alert">
								{t('banip.list_too_big')}
							</p>
						{:else if invalid(l).length}
							<p class="text-error text-sm" role="alert">
								{t('banip.invalid_lines', {
									lines: invalid(l)
										.slice(0, 3)
										.map((x) => `“${x.trim().slice(0, 40)}”`)
										.join(', '),
								})}
							</p>
						{/if}
						{#if canWrite}
							<div>
								<button
									type="button"
									class="btn btn-sm btn-primary"
									disabled={busy ||
										limited[l] ||
										!dirty(l) ||
										invalid(l).length > 0}
									onclick={() => saveList(l)}
									data-testid="banip-save-{l}"
									>{saving === l
										? t('banip.saving')
										: t('banip.save_list')}</button
								>
							</div>
						{/if}
					</Section>
				{/each}
			{:else}
				<Section
					title={t('banip.report')}
					description={t('banip.report_help')}
					testid="banip-report"
				>
					{#snippet actions()}
						{#if canWrite}
							<button
								type="button"
								class="btn btn-sm"
								disabled={busy || running || !active}
								onclick={() => runAction('report')}
								data-testid="banip-report-run"
								><FileText size={16} aria-hidden="true" />{t(
									'banip.report_run',
								)}</button
							>
						{/if}
					{/snippet}
					{#if report?.available}
						<p class="text-base-content/70 text-sm">
							{t('banip.report_time', { time: report.time ?? '—' })}
							{#if !counting}{t('banip.report_nocount')}{/if}
						</p>
						<DataTable
							testid="banip-sets-table"
							rows={report.sets}
							rowKey={(s) => s.name}
							filter
							sortKey="elements"
							sortDir="desc"
							empty={t('banip.report_empty')}
							columns={[
								{ key: 'name', label: t('banip.set'), sortable: true },
								{
									key: 'elements',
									label: t('banip.set_elements'),
									align: 'right',
									sortable: true,
								},
								{ key: 'dir', label: t('banip.set_chains') },
								{
									key: 'in_hits',
									label: t('banip.set_in_hits'),
									align: 'right',
									sortable: true,
									value: (s) => s.in_hits ?? -1,
								},
								{
									key: 'out_hits',
									label: t('banip.set_out_hits'),
									align: 'right',
									sortable: true,
									value: (s) => s.out_hits ?? -1,
								},
							]}
						>
							{#snippet cell(s, col)}
								{#if col.key === 'name'}<span class="font-mono text-xs"
										>{s.name}</span
									>
								{:else if col.key === 'elements'}{num(s.elements) ?? '—'}
								{:else if col.key === 'dir'}
									{[
										s.inbound ? t('banip.dir.in') : '',
										s.outbound ? t('banip.dir.out') : '',
									]
										.filter(Boolean)
										.join(', ') || '—'}{s.port ? ` (${s.port})` : ''}
								{:else if col.key === 'in_hits'}{num(s.in_hits) ?? '—'}
								{:else}{num(s.out_hits) ?? '—'}{/if}
							{/snippet}
						</DataTable>
					{:else if st?.report_job.running}
						<span
							class="loading loading-dots loading-sm"
							role="status"
							aria-label={t('banip.loading')}
						></span>
					{:else}
						<p class="text-base-content/70 text-sm">{t('banip.report_none')}</p>
					{/if}
				</Section>

				{#if canWrite}
					<Section title={t('banip.lookup')} description={t('banip.lookup_help')}>
						<form
							class="flex flex-wrap items-end gap-2"
							onsubmit={(e) => {
								e.preventDefault();
								void search();
							}}
						>
							<label class="fieldset">
								<span class="fieldset-legend">{t('banip.address')}</span>
								<input
									class="input input-sm w-64"
									bind:value={ip}
									spellcheck="false"
									autocapitalize="off"
									placeholder="203.0.113.7"
									data-testid="banip-lookup"
								/>
							</label>
							<button
								type="submit"
								class="btn btn-sm"
								disabled={busy ||
									running ||
									st?.search.running ||
									!validNet(ip.trim())}
								data-testid="banip-lookup-go"
								><Search size={16} aria-hidden="true" />{t(
									'banip.lookup_go',
								)}</button
							>
						</form>
						<form
							class="flex flex-wrap items-end gap-2"
							onsubmit={(e) => {
								e.preventDefault();
								void content();
							}}
						>
							<label class="fieldset">
								<span class="fieldset-legend">{t('banip.set')}</span>
								<input
									class="input input-sm w-64"
									bind:value={setName}
									list="banip-set-names"
									spellcheck="false"
									autocapitalize="off"
									placeholder="blocklist.v4"
									data-testid="banip-content"
								/>
								<datalist id="banip-set-names">
									{#each st?.active_sets ?? [] as s (s)}<option value={s}
										></option>{/each}
								</datalist>
							</label>
							<label class="label cursor-pointer gap-2 pb-1 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									bind:checked={hitsOnly}
								/>
								<span class="text-base-content">{t('banip.hits_only')}</span>
							</label>
							<button
								type="submit"
								class="btn btn-sm"
								disabled={busy ||
									running ||
									st?.search.running ||
									!/^[A-Za-z0-9_.]{1,64}$/.test(setName.trim())}
								data-testid="banip-content-go"
								><Search size={16} aria-hidden="true" />{t(
									'banip.content_go',
								)}</button
							>
						</form>
						{#if st?.search.command}
							{#if st.search.running}<span
									class="loading loading-dots loading-sm"
									role="status"
									aria-label={t('banip.loading')}
								></span>{/if}
							<!-- Scrollable region: focusable so keyboard users can scroll it. -->
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<pre
								class="bg-base-200 max-h-64 overflow-auto rounded p-2 text-xs whitespace-pre-wrap"
								role="region"
								tabindex="0"
								aria-label={t('banip.lookup')}
								data-testid="banip-lookup-result">{st.search.log ?? ''}</pre>
							{#if !st.search.running && st.search.rc}
								<div role="alert" class="alert alert-warning text-sm">
									{t('banip.search_busy')}
								</div>
							{/if}
						{/if}
					</Section>
				{/if}
			{/if}
		</div>
	{/snippet}
</Tabs>

{#snippet field(f: Field)}
	{#if f.kind === 'toggle'}
		<Toggle
			label={t(f.label)}
			uci="{G}.{f.opt}"
			default={f.dflt ?? false}
			description={f.help ? t(f.help) : undefined}
			testid="banip-{f.opt}"
		/>
	{:else if f.kind === 'text'}
		<TextField
			label={t(f.label)}
			uci="{G}.{f.opt}"
			placeholder={f.ph}
			validate={f.v}
			description={f.help ? t(f.help) : undefined}
			testid="banip-{f.opt}"
		/>
	{:else if f.kind === 'select'}
		<Select
			label={t(f.label)}
			uci="{G}.{f.opt}"
			options={f.options ?? []}
			description={f.help ? t(f.help) : undefined}
			testid="banip-{f.opt}"
		/>
	{:else if f.kind === 'list'}
		<DynamicList
			label={t(f.label)}
			uci="{G}.{f.opt}"
			placeholder={f.ph}
			validate={f.v}
			description={f.help ? t(f.help) : undefined}
			testid="banip-{f.opt}"
		/>
	{:else}
		<ListField
			label={t(f.label)}
			uci="{G}.{f.opt}"
			options={f.options ?? []}
			description={f.help ? t(f.help) : undefined}
			testid="banip-{f.opt}"
		/>
	{/if}
{/snippet}
