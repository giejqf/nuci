<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Chrony time service: live clock state, time sources, who may ask
	this router for the time, and how the clock is corrected (uci chrony).
-->
<script lang="ts">
	import { CircleStop } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		Button,
		Fields,
		getNuciContext,
		ListField,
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
	import { onMount, type Snippet } from 'svelte';
	import { chronyApi, type Action, type Status } from './api';
	import { interval } from './format';
	import Reports from './Reports.svelte';
	import StatusTab from './Status.svelte';
	import { certificates, decimal, longest, maxSamples, minSamples, source } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(chronyApi(host));

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	const canEdit = $derived(host.uci.canWrite('chrony'));
	const canControl = $derived(host.hasAccess('nuci-app-chrony', 'write'));
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const version = $derived(/version (\S+)/.exec(st?.version ?? '')?.[1]);

	const opt = (s: string, o: string) => String(uci.get('chrony', s, o) ?? '');
	const isOn = (s: string, o: string) =>
		['1', 'on', 'true', 'yes', 'enabled'].includes(opt(s, o));
	const first = (type: string) => uci.sections('chrony', type)[0]?.['.name'];
	const message = (e: unknown) => String((e as Error).message ?? e);

	/** Polling intervals are powers of two, in seconds. */
	const intervals = $derived(
		Array.from({ length: 18 }, (_, n) => ({
			value: String(n),
			label: interval(n, host.locale),
		})),
	);

	// The init script writes "maxsources" only for the section called "pool";
	// for others chrony's own limit of 4 applies.
	const lostLimit = $derived(
		uci.getSection('chrony', 'pool')
			? undefined
			: uci.sections('chrony', 'pool').find((s) => s.maxsources && s.maxsources !== '4')?.[
					'.name'
				],
	);
	function namePool(section: string) {
		const values = Object.fromEntries(
			Object.entries(uci.getSection('chrony', section) ?? {}).filter(
				([key]) => !key.startsWith('.'),
			),
		) as Record<string, string | string[]>;
		uci.remove('chrony', section);
		uci.add('chrony', 'pool', 'pool', values);
	}
	const freePool = () => {
		let name = 'pool';
		for (let n = 2; uci.getSection('chrony', name); n++) name = `pool${n}`;
		return name;
	};

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('chrony').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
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

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if !canEdit}<Alert>{t('ui.readonly')}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('chrony.help')}>
	{#if st}
		<ServiceControls
			testid="ch"
			running={st.running}
			enabled={st.boot}
			installed={version !== undefined}
			blocked={st.sysntpd_running || !st.config_valid}
			{canControl}
			busy={working}
			rc={st.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if version}<Badge mono>chrony {version}</Badge>{/if}
				{#if st?.nts}<Badge>NTS</Badge>{/if}
			{/snippet}
		</ServiceControls>
		{#if st.sysntpd_running}
			<Alert kind="warning" testid="ch-conflict">
				{t('chrony.conflict')}
				{#snippet actions()}
					{#if canControl}
						<Button
							icon={CircleStop}
							disabled={working}
							onclick={() => run('stop-sysntpd')}
							testid="ch-stop-sysntpd">{t('chrony.stop_sysntpd')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{/if}
		{#if !st.config_valid}
			<Alert kind="warning" testid="ch-invalid">{t('chrony.invalid_config')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if st && uci.isLoaded('chrony')}
	<Tabs
		tabs={[
			{ id: 'status', label: t('chrony.tab_status') },
			{ id: 'sources', label: t('chrony.tab_sources') },
			{ id: 'clock', label: t('chrony.tab_clock') },
			{ id: 'reports', label: t('chrony.tab_reports') },
		]}
	>
		{#snippet children(tab)}
			{#if tab === 'status' && st}
				<StatusTab status={st} locale={host.locale} />
			{:else if tab === 'sources'}
				{@render sources()}
			{:else if tab === 'clock'}
				{@render clock()}
			{:else}
				<Reports {host} />
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet sourceList(
	type: 'server' | 'pool' | 'peer',
	title: string,
	help: string,
	add: string,
	one: string,
)}
	<Section {title} description={help}>
		{#if type === 'pool' && lostLimit && canEdit}
			<Alert kind="warning">
				{t('chrony.pool_limit')}
				{#snippet actions()}
					<Button onclick={() => namePool(lostLimit)} testid="ch-name-pool"
						>{t('chrony.pool_rename')}</Button
					>
				{/snippet}
			</Alert>
		{/if}
		<SectionList
			config="chrony"
			{type}
			testid="ch-{type}"
			addLabel={add}
			editTitle={one}
			empty={t('chrony.none')}
			defaults={type === 'peer' ? {} : { iburst: '1' }}
			named={type === 'pool'
				? {
						label: t('chrony.pool_name'),
						description: t('chrony.pool_name_help'),
						suggest: freePool,
					}
				: undefined}
			columns={[
				{ option: 'hostname', label: t('chrony.address'), mono: true },
				{
					option: 'maxpoll',
					label: t('chrony.maxpoll'),
					format: (v) => interval(Number(v ?? 10), host.locale),
				},
				{ option: 'disabled', label: t('chrony.state') },
			]}
		>
			{#snippet cell(column, s)}
				{#if column.option === 'disabled'}
					<span class="flex flex-wrap gap-1">
						<Badge kind={isOn(s, 'disabled') ? 'neutral' : 'success'}
							>{isOn(s, 'disabled') ? t('chrony.unused') : t('chrony.used')}</Badge
						>
						{#if isOn(s, 'prefer')}<Badge kind="info">{t('chrony.preferred')}</Badge
							>{/if}
						{#if isOn(s, 'nts')}<Badge>NTS</Badge>{/if}
					</span>
				{:else}
					{column.format?.(uci.get('chrony', s, column.option), s) ??
						(opt(s, column.option) || '—')}
				{/if}
			{/snippet}
			{#snippet editor(s)}
				{@const at = `chrony.${s}`}
				<Fields>
					<TextField
						label={t('chrony.address')}
						uci="{at}.hostname"
						validate={source}
						placeholder={type === 'pool' ? 'pool.ntp.org' : 'time.example.com'}
						testid="ch-field-hostname"
					/>
					<Toggle
						label={t('chrony.use')}
						uci="{at}.disabled"
						on="0"
						off="1"
						default
						testid="ch-field-use"
					/>
					<Toggle label={t('chrony.prefer')} uci="{at}.prefer" />
					{#if type !== 'peer'}
						<Toggle label={t('chrony.iburst')} uci="{at}.iburst" />
						{#if st?.nts || isOn(s, 'nts')}
							<Toggle
								label={t('chrony.nts')}
								description={st?.nts ? undefined : t('chrony.nts_missing')}
								uci="{at}.nts"
							/>
						{/if}
					{/if}
					<Toggle label={t('chrony.xleave')} uci="{at}.xleave" />
				</Fields>
				<Fields>
					<Select
						label={t('chrony.minpoll')}
						uci="{at}.minpoll"
						options={intervals}
						placeholder={interval(6, host.locale)}
						testid="ch-field-minpoll"
					/>
					<Select
						label={t('chrony.maxpoll')}
						uci="{at}.maxpoll"
						options={intervals}
						placeholder={interval(10, host.locale)}
						validate={longest(() => opt(s, 'minpoll'))}
						testid="ch-field-maxpoll"
					/>
					{#if isOn(s, 'nts')}
						<TextField
							label={t('chrony.ntsport')}
							uci="{at}.ntsport"
							validate={validators.port}
							placeholder="4460"
						/>
					{:else}
						<TextField
							label={t('chrony.port')}
							uci="{at}.port"
							validate={validators.port}
							placeholder="123"
							testid="ch-field-port"
						/>
					{/if}
					{#if type === 'pool'}
						<TextField
							label={t('chrony.maxsources')}
							description={t('chrony.maxsources_help')}
							uci="{at}.maxsources"
							validate={validators.integer(1, 16)}
							placeholder="4"
							testid="ch-field-maxsources"
						/>
					{/if}
					<TextField
						label={t('chrony.maxdelay')}
						uci="{at}.maxdelay"
						validate={decimal(1_000_000)}
						placeholder="3"
					/>
					<TextField
						label={t('chrony.mindelay')}
						uci="{at}.mindelay"
						validate={decimal(1_000_000)}
						placeholder="0"
					/>
					<TextField
						label={t('chrony.maxsamples')}
						uci="{at}.maxsamples"
						validate={maxSamples}
						placeholder="0"
					/>
					<TextField
						label={t('chrony.minsamples')}
						uci="{at}.minsamples"
						validate={minSamples}
						placeholder="6"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
{/snippet}

{#snippet sources()}
	{@render sourceList(
		'server',
		t('chrony.servers'),
		t('chrony.servers_help'),
		t('chrony.server_add'),
		t('chrony.server'),
	)}
	{@render sourceList(
		'pool',
		t('chrony.pools'),
		t('chrony.pools_help'),
		t('chrony.pool_add'),
		t('chrony.pool'),
	)}
	{@render sourceList(
		'peer',
		t('chrony.peers'),
		t('chrony.peers_help'),
		t('chrony.peer_add'),
		t('chrony.peer'),
	)}
	{@render single(
		'dhcp_ntp_server',
		t('chrony.dhcp'),
		t('chrony.dhcp_help'),
		{ iburst: '1' },
		dhcp,
	)}
{/snippet}

<!-- A section that exists at most once. Without it chrony.conf or chrony decides. -->
{#snippet single(
	type: string,
	title: string,
	help: string,
	defaults: Record<string, string>,
	fields: Snippet<[string]>,
)}
	{@const id = first(type)}
	<Section {title} description={help} testid="ch-{type}">
		{#if id}
			{@render fields(`chrony.${id}`)}
		{:else}
			<p class="text-base-content/70 text-sm">{t('chrony.default')}</p>
		{/if}
		{#if canEdit}
			<div>
				{#if id}
					<Button onclick={() => uci.remove('chrony', id)} testid="ch-reset-{type}"
						>{t('chrony.reset')}</Button
					>
				{:else}
					<Button
						onclick={() => uci.add('chrony', type, type, defaults)}
						testid="ch-setup-{type}">{t('chrony.change')}</Button
					>
				{/if}
			</div>
		{/if}
	</Section>
{/snippet}

{#snippet dhcp(at: string)}
	<Fields>
		<Toggle
			label={t('chrony.dhcp_use')}
			uci="{at}.disabled"
			on="0"
			off="1"
			default
			testid="ch-dhcp-use"
		/>
		<Toggle label={t('chrony.iburst')} uci="{at}.iburst" />
	</Fields>
{/snippet}

{#snippet clock()}
	<Section title={t('chrony.allow')} description={t('chrony.allow_help')}>
		<SectionList
			config="chrony"
			type="allow"
			testid="ch-allow"
			addLabel={t('chrony.allow_add')}
			editTitle={t('chrony.allow')}
			empty={t('chrony.allow_none')}
			defaults={{ interface: ['lan'] }}
			columns={[
				{
					option: 'interface',
					label: t('chrony.interfaces'),
					format: (v) => asList(v).join(', ') || '—',
				},
			]}
		>
			{#snippet editor(s)}
				<ListField
					label={t('chrony.interfaces')}
					description={t('chrony.interfaces_help')}
					uci="chrony.{s}.interface"
					options={(st?.networks ?? []).map((n) => ({ value: n, label: n }))}
					validate={(v) => (v.length ? null : 'validate.required')}
					testid="ch-field-interface"
				/>
			{/snippet}
		</SectionList>
	</Section>
	{@render single(
		'makestep',
		t('chrony.makestep'),
		t('chrony.makestep_help'),
		{ threshold: '1.0', limit: '3' },
		makestep,
	)}
	{@render single(
		'smoothtime',
		t('chrony.smoothtime'),
		t('chrony.smoothtime_help'),
		{ maxppm: '400', maxwander: '0.01' },
		smoothtime,
	)}
	{@render single(
		'systemclock',
		t('chrony.systemclock'),
		t('chrony.systemclock_help'),
		{},
		systemclock,
	)}
	{@render single('logging', t('chrony.logging'), t('chrony.logging_help'), {}, logging)}
	{#if st?.nts}
		{@render single('nts', t('chrony.ntscerts'), t('chrony.ntscerts_help'), {}, nts)}
	{/if}
{/snippet}

{#snippet makestep(at: string)}
	<Fields>
		<TextField
			label={t('chrony.threshold')}
			uci="{at}.threshold"
			validate={validators.all(validators.required, decimal(1_000_000))}
			testid="ch-field-threshold"
		/>
		<TextField
			label={t('chrony.limit')}
			description={t('chrony.limit_help')}
			uci="{at}.limit"
			validate={validators.all(validators.required, validators.integer(-1, 2_147_483_647))}
			testid="ch-field-limit"
		/>
	</Fields>
{/snippet}

{#snippet smoothtime(at: string)}
	<Fields>
		<TextField
			label={t('chrony.maxppm')}
			uci="{at}.maxppm"
			validate={validators.all(validators.required, decimal(1_000_000))}
		/>
		<TextField
			label={t('chrony.maxwander')}
			uci="{at}.maxwander"
			validate={validators.all(validators.required, decimal(1_000_000))}
		/>
		<Toggle label={t('chrony.leaponly')} uci="{at}.leaponly" />
	</Fields>
{/snippet}

{#snippet systemclock(at: string)}
	<Fields>
		<TextField
			label={t('chrony.precision')}
			uci="{at}.precision"
			validate={decimal(1)}
			placeholder="8e-6"
		/>
	</Fields>
{/snippet}

{#snippet logging(at: string)}
	<Fields>
		<TextField
			label={t('chrony.logchange')}
			uci="{at}.logchange"
			validate={decimal(1_000_000)}
			placeholder="0.5"
		/>
	</Fields>
{/snippet}

{#snippet nts(at: string)}
	<Fields>
		<Toggle label={t('chrony.systemcerts')} uci="{at}.systemcerts" default />
		<Toggle
			label={t('chrony.rtccheck')}
			description={t('chrony.rtccheck_help')}
			uci="{at}.rtccheck"
		/>
		<TextField
			label={t('chrony.trustedcerts')}
			uci="{at}.trustedcerts"
			validate={certificates}
			placeholder="/etc/chrony/trusted.pem"
		/>
	</Fields>
{/snippet}
