<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → banIP: blocking of IP addresses, networks, countries and ASNs
	with banIP (nftables sets). Settings and feed selection are uci (staged in
	the host; the nuci-banip service reloads banIP after the apply); the local
	allow- and blocklists are files saved directly, followed by a reload.
-->
<script lang="ts">
	import { FileText, RefreshCw, Search } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		Form,
		getNuciContext,
		ListField,
		Loading,
		Output,
		poll,
		Section,
		Select,
		ServiceControls,
		Stat,
		Tabs,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
		type SelectOption,
		type ServiceAction,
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
		type SetReport,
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
	let loadError = $state('');
	let findCountry = $state('');

	const writable = $derived(host.uci.canWrite('banip'));
	const canWrite = $derived(host.hasAccess('nuci-app-banip', 'write'));
	const running = $derived(
		st?.job.running || st?.report_job.running || st?.busy || st?.state === 'processing',
	);
	const active = $derived(st?.state === 'active');
	/** States the running / stopped badge does not tell. */
	const stateBadge = $derived(
		st?.state === 'processing'
			? ('info' as const)
			: st?.state === 'error'
				? ('error' as const)
				: st?.state === 'disabled'
					? ('neutral' as const)
					: null,
	);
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
	/** banIP does nothing until this is saved as on. */
	const switchedOn = $derived(
		loaded && host.uci.getBase('banip', 'global', 'ban_enabled') === '1',
	);
	// The direction can be changed for the feeds in use and the two local lists.
	const feedOptions = $derived([
		...feeds
			.filter((f) => feedSel.includes(f.name))
			.map((f) => ({ value: f.name, label: f.name })),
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
		/** The option that banIP uses while none is set. */
		def?: string;
		show?: boolean;
	}
	interface Sec {
		title: string;
		desc?: string;
		show?: boolean;
		fields: Field[];
	}
	const toggle = (opt: string, label: string, d = false, help = true): Field => ({
		opt,
		kind: 'toggle',
		label,
		dflt: d,
		help: help ? `${label}_help` : undefined,
	});
	const nat = (lo: number, hi: number) => validators.integer(lo, hi);
	const textField = (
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
			fields: [
				['ban_feedin', 'banip.feedin'],
				['ban_feedout', 'banip.feedout'],
				['ban_feedinout', 'banip.feedinout'],
				['ban_feedreset', 'banip.feedreset'],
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
				listField('ban_trigger', 'banip.trigger', 'wan', ifname, 'banip.trigger_help'),
				textField('ban_triggerdelay', 'banip.triggerdelay', '20', nat(1, 300)),
				toggle('ban_nftcount', 'banip.nftcount'),
				toggle('ban_deduplicate', 'banip.deduplicate', true, false),
				toggle('ban_autodetect', 'banip.autodetect', true),
				{
					...listField('ban_dev', 'banip.dev', 'eth1', ifname),
					show: !autodetect,
				},
				{ ...toggle('ban_protov4', 'banip.protov4', false, false), show: !autodetect },
				{ ...toggle('ban_protov6', 'banip.protov6', false, false), show: !autodetect },
				{ ...listField('ban_ifv4', 'banip.ifv4', 'wan', ifname), show: !autodetect },
				{ ...listField('ban_ifv6', 'banip.ifv6', 'wan6', ifname), show: !autodetect },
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
					def: 'drop',
					options: [
						{ value: 'drop', label: t('banip.policy.drop') },
						{ value: 'reject', label: t('banip.policy.reject') },
					],
				},
				textField(
					'ban_allowflag',
					'banip.allowflag',
					'tcp 80 443-445',
					allowflag,
					'banip.allowflag_help',
				),
				toggle('ban_bcp38', 'banip.bcp38'),
				toggle('ban_allowlistonly', 'banip.allowlistonly'),
				textField(
					'ban_icmplimit',
					'banip.icmplimit',
					'25',
					nat(0, 1000),
					'banip.limit_help',
				),
				textField(
					'ban_icmpburstlimit',
					'banip.icmpburst',
					'5',
					nat(1, 1000),
					'banip.burst_help',
				),
				textField('ban_synlimit', 'banip.synlimit', '10', nat(0, 1000), 'banip.limit_help'),
				textField(
					'ban_synburstlimit',
					'banip.synburst',
					'5',
					nat(1, 1000),
					'banip.burst_help',
				),
				textField(
					'ban_udplimit',
					'banip.udplimit',
					'100',
					nat(0, 5000),
					'banip.limit_help',
				),
				textField(
					'ban_udpburstlimit',
					'banip.udpburst',
					'5',
					nat(1, 1000),
					'banip.burst_help',
				),
				listField(
					'ban_vlanallow',
					'banip.vlanallow',
					'br-lan.20',
					ifname,
					'banip.vlanallow_help',
				),
				listField(
					'ban_vlanblock',
					'banip.vlanblock',
					'br-lan.30',
					ifname,
					'banip.vlanblock_help',
				),
				toggle('ban_autoallowlist', 'banip.autoallowlist', true),
				{
					opt: 'ban_autoallowuplink',
					kind: 'select',
					label: 'banip.autoallowuplink',
					def: 'subnet',
					options: [
						{ value: 'subnet', label: t('banip.uplink_subnet') },
						{ value: 'ip', label: t('banip.uplink_ip') },
						{ value: 'disable', label: t('banip.uplink_disable') },
					],
				},
				toggle('ban_autoblocklist', 'banip.autoblocklist', true),
				toggle('ban_autoblocksubnet', 'banip.autoblocksubnet', false, false),
				textField('ban_nftexpiry', 'banip.nftexpiry', '1d', expiry, 'banip.nftexpiry_help'),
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
				toggle('ban_logprerouting', 'banip.logprerouting'),
				toggle('ban_loginbound', 'banip.loginbound'),
				toggle('ban_logoutbound', 'banip.logoutbound'),
				{
					opt: 'ban_nftloglevel',
					kind: 'select',
					label: 'banip.nftloglevel',
					def: 'warn',
					options: [
						...['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'].map(
							(v) => ({ value: v, label: v }),
						),
					],
				},
				textField('ban_logratelimit', 'banip.logratelimit', '10', nat(0, 100)),
				{
					...textField('ban_logburstlimit', 'banip.logburstlimit', '5', nat(1, 50)),
					show: logRate !== '0',
				},
				textField(
					'ban_loglimit',
					'banip.loglimit',
					'100',
					nat(0, 1000),
					'banip.loglimit_help',
				),
				textField('ban_logcount', 'banip.logcount', '1', nat(1, 10)),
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
					def: 'memory',
					options: [
						{ value: 'memory', label: t('banip.nftpolicy.memory') },
						{ value: 'performance', label: t('banip.nftpolicy.performance') },
					],
				},
				textField('ban_nftpriority', 'banip.nftpriority', '-100', nat(-400, 400)),
			],
		},
	]);

	function toList(v: unknown): string[] {
		return Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? v.split(/\s+/) : [];
	}
	const rows = (s: string) => s.split('\n').map((l) => l.replace(/[ \t\r]+$/, ''));
	const invalid = (l: ListName) => rows(text[l]).filter((x) => !validLine(x));
	const dirty = (l: ListName) => text[l].replace(/\s+$/, '') !== saved[l].replace(/\s+$/, '');

	const message = (e: unknown) => String((e as Error)?.message ?? e);
	/** The countries in use, and those the search finds. */
	const countrySel = $derived(loaded ? toList(uci.get('banip', 'global', 'ban_country')) : []);
	const countryOptions = $derived.by(() => {
		const q = findCountry.trim().toLowerCase();
		return countries
			.filter(
				(c) =>
					countrySel.includes(c.code) ||
					(q && (c.code === q || c.name.toLowerCase().includes(q))),
			)
			.map((c) => ({
				value: c.code,
				label: t('banip.country_value', { name: c.name, code: c.code.toUpperCase() }),
			}));
	});
	const num = (n: number | null | undefined) =>
		n == null ? null : n.toLocaleString(host.locale);

	const direction = (s: SetReport) =>
		[s.inbound && t('banip.dir.in'), s.outbound && t('banip.dir.out')]
			.filter(Boolean)
			.join(', ')
			.concat(s.port ? ` (${s.port})` : '') || '—';

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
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
		try {
			await fn();
		} catch (e) {
			toasts.error(message(e));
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
	const service = (action: ServiceAction) => runAction(action as Action);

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
	const content = () => act(() => api.content(setName, hitsOnly));
	/** The lookup job runs either "search" or "content". */
	const lookedUp = (what: 'search' | 'content') =>
		!!st?.search.command?.startsWith(`/etc/init.d/banip ${what} `);

	// When the report job finishes, show its figures.
	let reportWas = false;
	$effect(() => {
		const now = !!st?.report_job.running;
		if (reportWas && !now) void refreshReport();
		reportWas = now;
	});

	onMount(() => {
		host.uci.load('banip').catch((e: unknown) => (loadError = message(e)));
		void api
			.feeds()
			.then((f) => {
				feeds = f.feeds;
				customFeeds = f.custom;
			})
			.catch((e: unknown) => (loadError = message(e)));
		void api
			.countries()
			.then((c) => {
				countries = c.countries;
				regions = c.regions;
			})
			.catch((e: unknown) => (loadError = message(e)));
		void loadLists().catch((e: unknown) => (loadError = message(e)));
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

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('banip.help')} testid="banip-status">
	{#if st}
		<ServiceControls
			testid="banip"
			running={active || st.state === 'processing'}
			enabled={st.autostart}
			canControl={canWrite}
			busy={busy || uci.busy || running}
			blocked={!switchedOn}
			rc={st.job.rc === 1 ? null : st.job.rc}
			onaction={service}
		>
			{#snippet badges()}
				{#if stateBadge}
					<Badge kind={stateBadge} testid="banip-state"
						>{t(`banip.state.${st!.state}`)}</Badge
					>
				{/if}
			{/snippet}
			<Button
				kind="ghost"
				icon={RefreshCw}
				disabled={busy || uci.busy || running || !active}
				onclick={() => runAction('reload')}
				testid="banip-reload">{t('banip.reload')}</Button
			>
		</ServiceControls>
		{#if !st.job.running && st.job.rc === 1}
			<Alert kind="warning">{t('banip.busy')}</Alert>
		{/if}
		{#if st.state === 'error'}<Alert kind="error">{t('banip.error_help')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
	{#if loaded}
		<Toggle
			label={t('banip.enabled')}
			uci="{G}.ban_enabled"
			default={false}
			description={t('banip.enabled_help')}
			testid="banip-enabled"
		/>
	{/if}
</Section>

<Tabs
	tabs={['overview', 'feeds', 'settings', 'lists', 'tools'].map((id) => ({
		id,
		label: t(`banip.tab.${id}`),
	}))}
	bind:active={tab}
>
	{#snippet children(shown)}
		{#if shown === 'overview'}
			{@render overview()}
		{:else if shown === 'feeds' || shown === 'settings'}
			{#if loaded}
				{#each shown === 'feeds' ? feedSections : settingSections as s (s.title)}
					{#if s.show !== false}
						<Section title={t(s.title)} description={s.desc ? t(s.desc) : undefined}>
							{#if s.fields.some((f) => f.kind === 'multi')}
								{#each s.fields as f (f.opt)}{@render field(f)}{/each}
							{:else}
								<Fields>
									{#each s.fields as f (f.opt)}
										{#if f.show !== false}{@render field(f)}{/if}
									{/each}
								</Fields>
							{/if}
							{#if s.title === 'banip.countries'}{@render countryPicker()}{/if}
						</Section>
					{/if}
				{/each}
			{:else if !loadError}
				<Loading />
			{/if}
		{:else if shown === 'lists'}
			{#each ['block', 'allow'] as const as l (l)}{@render ownList(l)}{/each}
		{:else}
			{@render setReport()}
			{#if canWrite}
				{@render lookup()}
				{@render setEntries()}
			{/if}
		{/if}
	{/snippet}
</Tabs>

{#snippet overview()}
	<Section title={t('banip.figures')}>
		{#if st}
			<dl class="max-w-2xl">
				<Stat
					label={t('banip.elements')}
					value={num(st.elements)}
					testid="banip-elements"
				/>
				<Stat label={t('banip.sets')} value={num(st.sets)} testid="banip-sets" />
				<Stat
					label={t('banip.chains_rules')}
					value={st.chains == null
						? null
						: t('banip.chains_rules_value', {
								chains: st.chains,
								rules: st.rules ?? 0,
							})}
				/>
				<Stat label={t('banip.wan')} value={st.wan_devices.join(', ') || null} />
				<Stat label={t('banip.uplink')} value={st.uplink.join(', ') || null} />
				<Stat
					label={t('banip.last_run')}
					value={st.last_run &&
						t('banip.last_run_value', {
							time: st.last_run.time,
							seconds: st.last_run.duration,
						})}
				/>
				<Stat label={t('banip.version')} value={st.version} />
			</dl>
		{:else}
			<Loading />
		{/if}
	</Section>
	<Section title={t('banip.log')} description={t('banip.log_help')}>
		<Output
			text={log.map((l) => `${l.time} ${l.level} ${l.text}`).join('\n')}
			label={t('banip.log')}
			empty={t('banip.log_empty')}
			testid="banip-log"
		/>
	</Section>
{/snippet}

{#snippet countryPicker()}
	{#if writable}
		<Fields>
			<TextField
				label={t('banip.find_country')}
				bind:value={findCountry}
				type="search"
				description={t('banip.find_country_help')}
				testid="banip-find-country"
			/>
		</Fields>
	{/if}
	{#if countryOptions.length || countrySel.length}
		<ListField
			label={t('banip.country_label')}
			uci="{G}.ban_country"
			options={countryOptions}
			testid="banip-ban_country"
		/>
	{/if}
{/snippet}

{#snippet ownList(l: ListName)}
	<Section
		title={t(`banip.list_${l}`)}
		description={t(`banip.list_${l}_help`)}
		testid="banip-list-{l}-section"
	>
		<TextArea
			label={t('banip.entries')}
			bind:value={text[l]}
			readonly={!canWrite || limited[l]}
			placeholder="203.0.113.7"
			description={t('banip.entries_help')}
			rows={8}
			testid="banip-list-{l}"
		/>
		{#if limited[l]}
			<Alert kind="warning">{t('banip.list_too_big')}</Alert>
		{:else if invalid(l).length}
			<Alert kind="error">
				{t('banip.invalid_lines', {
					lines: invalid(l)
						.slice(0, 3)
						.map((x) => `“${x.trim().slice(0, 40)}”`)
						.join(', '),
				})}
			</Alert>
		{/if}
		{#if canWrite}
			<div>
				<Button
					kind="primary"
					busy={saving === l}
					disabled={busy || limited[l] || !dirty(l) || invalid(l).length > 0}
					onclick={() => saveList(l)}
					testid="banip-save-{l}">{t('banip.save_list')}</Button
				>
			</div>
		{/if}
	</Section>
{/snippet}

{#snippet setReport()}
	<Section title={t('banip.report')} description={t('banip.report_help')} testid="banip-report">
		{#snippet actions()}
			{#if canWrite}
				<Button
					icon={FileText}
					busy={st?.report_job.running}
					disabled={busy || running || !active}
					onclick={() => runAction('report')}
					testid="banip-report-run">{t('banip.report_run')}</Button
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
					{ key: 'name', label: t('banip.set'), sortable: true, mono: true },
					{
						key: 'elements',
						label: t('banip.set_elements'),
						align: 'right',
						sortable: true,
						value: (s) => s.elements ?? -1,
					},
					{ key: 'dir', label: t('banip.set_chains'), value: direction },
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
					{#if col.key === 'name'}{s.name}
					{:else if col.key === 'elements'}{num(s.elements) ?? '—'}
					{:else if col.key === 'dir'}{direction(s)}
					{:else if col.key === 'in_hits'}{num(s.in_hits) ?? '—'}
					{:else}{num(s.out_hits) ?? '—'}{/if}
				{/snippet}
			</DataTable>
		{:else}
			<p class="text-base-content/70 text-sm">
				{t(st?.report_job.running ? 'banip.report_running' : 'banip.report_none')}
			</p>
		{/if}
	</Section>
{/snippet}

{#snippet lookup()}
	<Section title={t('banip.lookup')} description={t('banip.lookup_help')}>
		<Form onsubmit={search} class="flex flex-col gap-3">
			<Fields>
				<TextField
					label={t('banip.address')}
					bind:value={ip}
					placeholder="203.0.113.7"
					validate={(v) => (validNet(v.trim()) ? null : 'banip.address_invalid')}
					testid="banip-lookup"
				/>
			</Fields>
			<div>
				<Button
					type="submit"
					icon={Search}
					busy={st?.search.running && lookedUp('search')}
					disabled={busy || running || st?.search.running || !active}
					testid="banip-lookup-go">{t('banip.lookup_go')}</Button
				>
			</div>
		</Form>
		{#if lookedUp('search')}{@render searchResult(
				'banip-lookup-result',
				t('banip.lookup'),
			)}{/if}
	</Section>
{/snippet}

{#snippet setEntries()}
	<Section title={t('banip.set_list')} description={t('banip.set_list_help')}>
		<Form onsubmit={content} class="flex flex-col gap-3">
			<Fields>
				<Select
					label={t('banip.set')}
					bind:value={setName}
					options={(st?.active_sets ?? []).map((s) => ({ value: s, label: s }))}
					placeholder={t('banip.set_choose')}
					validate={(v) => (v ? null : 'banip.set_choose')}
					testid="banip-content"
				/>
				<Toggle
					label={t('banip.hits_only')}
					bind:checked={hitsOnly}
					description={counting ? undefined : t('banip.report_nocount')}
				/>
			</Fields>
			<div>
				<Button
					type="submit"
					icon={Search}
					busy={st?.search.running && lookedUp('content')}
					disabled={busy || running || st?.search.running || !active}
					testid="banip-content-go">{t('banip.content_go')}</Button
				>
			</div>
		</Form>
		{#if lookedUp('content')}{@render searchResult(
				'banip-content-result',
				t('banip.set_list'),
			)}{/if}
	</Section>
{/snippet}

{#snippet searchResult(testid: string, label: string)}
	{#if !st?.search.running && st?.search.rc}
		<Alert kind="warning">{t('banip.search_busy')}</Alert>
	{:else}
		<Output
			text={st?.search.log ?? ''}
			{label}
			empty={t(st?.search.running ? 'banip.searching' : 'banip.no_output')}
			{testid}
		/>
	{/if}
{/snippet}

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
			default={f.def}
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
