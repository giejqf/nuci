<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Certificates: ACME certificates (acme.sh through OpenWrt's acme
	package). The "acme" uci config is staged in the host like any other; the
	state of every certificate, the log and the renewal actions come from
	nuci.acme. The config holds DNS provider credentials, so only users who may
	change it can read it: others see the certificates and the log. The
	certificate is not wired into the web server from here: a hint shows how.
-->
<script lang="ts">
	import { CalendarClock, CalendarX2, CirclePlay, Square } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		Button,
		DynamicList,
		Fields,
		formatDateTime,
		getNuciContext,
		Loading,
		LogView,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		Stat,
		Tabs,
		TextField,
		Toggle,
		toasts,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { acmeApi, type CertEntry, type Providers, type Status } from './api';
	import Credentials from './Credentials.svelte';
	import { domainName, email, profile, server } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(acmeApi(host));

	let st = $state<Status | null>(null);
	let dns = $state<Providers | null>(null);
	let busy = $state(false);
	let error = $state('');
	// The config holds credentials: whoever may not change it may not read it.
	const canWrite = $derived(host.uci.canWrite('acme'));
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const account = $derived(uci.sections('acme', 'acme')[0]?.['.name']);

	const LEVELS = ['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'];
	const DAY = 86400;

	const methods = $derived([
		{ value: 'webroot', label: t('acme.method.webroot') },
		{ value: 'standalone', label: t('acme.method.standalone') },
		{ value: 'alpn', label: t('acme.method.alpn') },
		{ value: 'dns', label: t('acme.method.dns') },
	]);
	const methodHelp: Record<string, string> = $derived({
		webroot: t('acme.method_help.webroot'),
		standalone: t('acme.method_help.standalone'),
		alpn: t('acme.method_help.alpn'),
		dns: t('acme.method_help.dns'),
	});

	const opt = (s: string, o: string) => String(uci.get('acme', s, o) ?? '');
	const methodOf = (s: string) => opt(s, 'validation_method') || 'webroot';
	const providerOf = (s: string) => dns?.providers.find((p) => p.id === opt(s, 'dns'));
	const entryOf = (s: string): CertEntry | undefined => st?.certs.find((c) => c.section === s);

	// An issuance that failed after the certificate on disk was made (or with none).
	const failedSince = (e: CertEntry) =>
		!e.running && e.failed.last !== null && e.failed.last > (e.not_before ?? 0);

	const daysLeft = (e: CertEntry) =>
		e.not_after && st ? Math.floor((e.not_after - st.now) / DAY) : 0;

	const message = (e: unknown) => String((e as Error)?.message ?? e);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		if (canWrite) host.uci.load('acme').catch((e) => (error = message(e)));
		api.providers()
			.then((p) => (dns = p))
			.catch(() => (dns = { installed: false, providers: [] }));
		return poll(refresh, 3000);
	});

	async function run(action: () => Promise<unknown>, done: string) {
		busy = true;
		try {
			await action();
			toasts.success(done);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	const log = $derived(
		(st?.log ?? []).map((l, i) => ({
			key: `${i} ${l.time}`,
			time: l.time,
			level: Math.max(0, LEVELS.indexOf(l.level)),
			msg: l.text,
		})),
	);

	// The first certificate that is really valid (a test CA's is not) for the hint.
	const hintDomain = $derived(
		st?.certs.find((c) => c.issued && !c.staging && !c.expired)?.domains[0] ?? 'example.com',
	);
	const hint = $derived(
		[
			`uci set uhttpd.main.cert='/etc/ssl/acme/${hintDomain}.fullchain.crt'`,
			`uci set uhttpd.main.key='/etc/ssl/acme/${hintDomain}.key'`,
			'uci commit uhttpd',
			'/etc/init.d/uhttpd restart',
		].join('\n'),
	);
</script>

{#snippet state(e: CertEntry | undefined, enabled: boolean)}
	{#if e?.running}
		<Badge kind="info">{t('acme.state.running')}</Badge>
	{:else if e?.issued && e.expired}
		<Badge kind="error">{t('acme.state.expired')}</Badge>
	{:else if e?.issued}
		<Badge kind="success">{t('acme.state.issued')}</Badge>
	{:else if e && failedSince(e)}
		<Badge kind="error">{t('acme.state.failed')}</Badge>
	{:else if enabled}
		<Badge>{t('acme.state.pending')}</Badge>
	{:else}
		<Badge>{t('acme.state.disabled')}</Badge>
	{/if}
{/snippet}

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if !canWrite}<Alert testid="acme-readonly">{t('acme.readonly')}</Alert>{/if}

<Section title={t('acme.renewal')} description={t('acme.help')}>
	{#if st}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex flex-wrap gap-2">
				<Badge kind={st.running ? 'info' : 'neutral'} testid="acme-running"
					>{st.running ? t('acme.running') : t('acme.idle')}</Badge
				>
				<Badge kind={st.scheduled ? 'success' : 'warning'} testid="acme-scheduled"
					>{st.scheduled ? t('acme.schedule_on') : t('acme.schedule_off')}</Badge
				>
			</div>
			{#if canWrite && st.installed}
				<div class="flex flex-wrap gap-2">
					<Button
						kind="primary"
						icon={CirclePlay}
						disabled={working || st.running || !st.email}
						onclick={() => run(api.renew, t('acme.started.renew'))}
						testid="acme-run">{t('acme.run')}</Button
					>
					<Button
						icon={Square}
						disabled={busy || !st.running}
						onclick={() => run(api.abort, t('acme.started.abort'))}
						testid="acme-abort">{t('acme.abort')}</Button
					>
					<Button
						kind="ghost"
						icon={st.scheduled ? CalendarX2 : CalendarClock}
						disabled={working}
						onclick={() =>
							run(
								() => api.schedule(!st?.scheduled),
								st?.scheduled ? t('acme.started.off') : t('acme.started.on'),
							)}
						testid="acme-schedule"
						>{st.scheduled
							? t('acme.schedule_disable')
							: t('acme.schedule_enable')}</Button
					>
				</div>
			{/if}
		</div>
		{#if !st.installed}
			<Alert kind="warning">{t('acme.missing')}</Alert>
		{:else if st.job.rc}
			<Alert kind="error">{t('ui.service.failed', { code: st.job.rc })}</Alert>
		{:else if !st.email}
			<Alert testid="acme-no-email">{t('acme.no_email')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if st}
	<Tabs
		tabs={[
			{ id: 'issued', label: t('acme.tab_issued') },
			...(canWrite ? [{ id: 'settings', label: t('acme.tab_settings') }] : []),
			{ id: 'log', label: t('acme.tab_log') },
		]}
	>
		{#snippet children(tab)}
			{#if tab === 'issued'}
				{@render issued(st?.certs ?? [])}
			{:else if tab === 'settings'}
				{@render settings()}
			{:else}
				<Section title={t('acme.log')}>
					<LogView lines={log} filename="acme.log" testid="acme-log" />
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet issued(certs: CertEntry[])}
	{#if certs.length === 0}
		<Section title={t('acme.issued')}><p class="text-sm">{t('acme.none')}</p></Section>
	{/if}
	{#each certs as e (e.section ?? e.domains[0])}
		<div class="contents" data-testid="acme-cert" data-domain={e.domains[0] ?? ''}>
			<Section title={e.domains[0] ?? e.section ?? ''}>
				{#snippet actions()}
					{@render state(e, e.enabled)}
					{#if e.issued && e.staging}
						<Badge kind="warning" testid="acme-test-ca">{t('acme.test_ca')}</Badge>
					{/if}
					{#if e.section === null}<Badge>{t('acme.unmanaged')}</Badge>{/if}
				{/snippet}
				{#if failedSince(e)}
					<Alert kind="error" testid="acme-failed">
						{t('acme.failed_at', { date: formatDateTime(e.failed.last) })}
					</Alert>
				{/if}
				{#if e.issued || e.domains.length > 1}
					<dl>
						{#if e.domains.length > 1}
							<Stat label={t('acme.also')} value={e.domains.slice(1).join(', ')} />
						{/if}
						{#if e.issued}
							<Stat label={t('acme.issuer')} value={e.issuer} />
							<Stat label={t('acme.valid')} testid="acme-valid">
								{t('acme.valid_range', {
									from: formatDateTime(e.not_before),
									until: formatDateTime(e.not_after),
								})}
								{#if !e.expired}({t('acme.days_left', { n: daysLeft(e) })}){/if}
							</Stat>
							<Stat label={t('acme.key')} value={e.key} />
							<Stat label={t('acme.serial')}>
								<span class="font-mono text-xs wrap-anywhere">{e.serial}</span>
							</Stat>
							<Stat label={t('acme.files')} testid="acme-files">
								{#each Object.values(e.files) as f (f)}
									<div class="font-mono text-xs wrap-anywhere">{f}</div>
								{/each}
							</Stat>
						{/if}
					</dl>
				{/if}
				{#if !e.issued && !failedSince(e)}
					<p class="text-base-content/70 text-sm">{t('acme.not_issued')}</p>
				{/if}
			</Section>
		</div>
	{/each}
	<Section title={t('acme.use_title')} description={t('acme.use_help')}>
		<Output text={hint} label={t('acme.use_title')} testid="acme-use" />
	</Section>
{/snippet}

{#snippet settings()}
	<Section title={t('acme.account')}>
		{#if account}
			<Fields>
				<TextField
					label={t('acme.email')}
					uci="acme.{account}.account_email"
					type="email"
					autocomplete="email"
					validate={validators.all(validators.required, email)}
					placeholder="admin@example.com"
					description={t('acme.email_help')}
					testid="acme-email"
				/>
				<Toggle label={t('acme.debug')} uci="acme.{account}.debug" testid="acme-debug" />
			</Fields>
		{:else if uci.isLoaded('acme')}
			<div>
				<Button
					onclick={() => uci.add('acme', 'acme', undefined, { debug: '0' })}
					testid="acme-add-global">{t('acme.add_global')}</Button
				>
			</div>
		{:else}
			<Loading />
		{/if}
	</Section>
	<Section title={t('acme.certs')} description={t('acme.certs_help')}>
		<SectionList
			config="acme"
			type="cert"
			testid="acme-certs"
			addLabel={t('acme.add')}
			editTitle={t('acme.cert')}
			empty={t('acme.none_configured')}
			defaults={{ enabled: '1', validation_method: 'webroot', staging: '1' }}
			columns={[
				{
					option: 'domains',
					label: t('acme.domains'),
					format: (v) => {
						const [first, ...more] = asList(v);
						return more.length ? `${first} (+${more.length})` : (first ?? '—');
					},
				},
				{
					option: 'validation_method',
					label: t('acme.method'),
					format: (_v, s) =>
						methods.find((m) => m.value === methodOf(s))?.label ?? methodOf(s),
				},
				{ option: 'enabled', label: t('acme.state') },
			]}
		>
			{#snippet cell(column, s)}
				{#if column.option === 'enabled'}
					{@render state(entryOf(s), opt(s, 'enabled') !== '0')}
				{:else}
					{column.format?.(uci.get('acme', s, column.option), s)}
				{/if}
			{/snippet}
			{#snippet editor(s)}
				{@const method = methodOf(s)}
				<Toggle
					label={t('acme.enabled')}
					uci="acme.{s}.enabled"
					default={true}
					testid="acme-cert-enabled"
				/>
				<DynamicList
					label={t('acme.domains')}
					uci="acme.{s}.domains"
					validate={domainName(() => method === 'dns')}
					placeholder="router.example.com"
					description={t('acme.domains_help')}
					testid="acme-cert-domains"
				/>
				<Fields>
					<Select
						label={t('acme.method')}
						uci="acme.{s}.validation_method"
						options={methods}
						placeholder={t('acme.method.webroot')}
						description={methodHelp[method]}
						testid="acme-cert-method"
					/>
					{#if method === 'dns'}
						<Select
							label={t('acme.provider')}
							uci="acme.{s}.dns"
							options={(dns?.providers ?? []).map((p) => ({
								value: p.id,
								label: p.name,
							}))}
							placeholder={t('acme.provider_none')}
							description={providerOf(s)?.site ?? undefined}
							testid="acme-cert-dns"
						/>
					{:else}
						<TextField
							label={t('acme.listen_port')}
							uci="acme.{s}.listen_port"
							validate={validators.port}
							placeholder={method === 'alpn'
								? '443'
								: method === 'standalone'
									? '80'
									: ''}
							description={t('acme.listen_port_help')}
							testid="acme-cert-port"
						/>
					{/if}
				</Fields>
				{#if method === 'dns'}
					{#if dns && !dns.installed}
						<Alert kind="warning" testid="acme-no-dnsapi">{t('acme.no_dnsapi')}</Alert>
					{/if}
					<Credentials section={s} provider={providerOf(s)} />
					<Fields>
						<TextField
							label={t('acme.dns_wait')}
							uci="acme.{s}.dns_wait"
							validate={validators.integer(0, 3600)}
							description={t('acme.dns_wait_help')}
						/>
						<TextField
							label={t('acme.dalias')}
							uci="acme.{s}.dalias"
							validate={validators.hostname}
							description={t('acme.dalias_help')}
						/>
						<TextField
							label={t('acme.calias')}
							uci="acme.{s}.calias"
							validate={validators.hostname}
							description={t('acme.calias_help')}
						/>
					</Fields>
				{/if}
				<Toggle
					label={t('acme.staging')}
					uci="acme.{s}.staging"
					description={t('acme.staging_help')}
					testid="acme-cert-staging"
				/>
				<Fields>
					<TextField
						label={t('acme.server')}
						uci="acme.{s}.acme_server"
						validate={server}
						placeholder="letsencrypt"
						description={t('acme.server_help')}
						testid="acme-cert-server"
					/>
					<Select
						label={t('acme.key_type')}
						uci="acme.{s}.key_type"
						options={[
							{ value: 'ec256', label: 'ECC P-256' },
							{ value: 'ec384', label: 'ECC P-384' },
							{ value: 'rsa2048', label: 'RSA 2048' },
							{ value: 'rsa3072', label: 'RSA 3072' },
							{ value: 'rsa4096', label: 'RSA 4096' },
						]}
						placeholder="ECC P-256"
						testid="acme-cert-key-type"
					/>
					<TextField
						label={t('acme.days')}
						uci="acme.{s}.days"
						validate={validators.integer(1, 3650)}
						placeholder="60"
					/>
					<TextField
						label={t('acme.profile')}
						uci="acme.{s}.cert_profile"
						validate={profile}
						placeholder="tlsserver"
						description={t('acme.profile_help')}
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
{/snippet}
