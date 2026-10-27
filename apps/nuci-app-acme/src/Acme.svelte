<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Certificates: ACME certificates (acme.sh through OpenWrt's acme
	package). The "acme" uci config is staged in the host like any other; the
	state of every certificate, the log and the renewal actions come from
	nuci.acme. DNS provider credentials are written only as NAME='value'
	entries of the section's `credentials` list (see credentials.ts) and the
	router never sends them back through nuci.acme. The certificate is not
	wired into the web server from here: a hint shows how.
-->
<script lang="ts">
	import { CirclePlay, Square, CalendarClock, CalendarX2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		asList,
		DynamicList,
		formatDateTime,
		getNuciContext,
		poll,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		toasts,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { acmeApi, type CertEntry, type Providers, type Status } from './api';
	import {
		credentialValidator,
		entryValidator,
		otherCredentials,
		parseCredentials,
		withCredential,
		withoutCredentials,
	} from './credentials';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(acmeApi(host));

	let st = $state<Status | null>(null);
	let dns = $state<Providers | null>(null);
	let busy = $state(false);
	const canWrite = $derived(host.hasAccess('nuci-app-acme', 'write'));
	const working = $derived(busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('acme'));
	const hasGlobal = $derived(loaded && uci.sections('acme', 'acme').length > 0);

	const METHODS = ['standalone', 'webroot', 'dns', 'alpn'];
	const KEYS = ['ec256', 'ec384', 'rsa2048', 'rsa3072', 'rsa4096'];
	const DAY = 86400;

	const opt = (s: string, o: string) => String(uci.get('acme', s, o) ?? '');
	const methodOf = (s: string) => opt(s, 'validation_method') || 'webroot';
	const domainsOf = (s: string) => asList(uci.get('acme', s, 'domains'));
	const providerOf = (s: string) => dns?.providers.find((p) => p.id === opt(s, 'dns'));

	const email = (v: string) =>
		v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : 'acme.email_invalid';
	const domainRe = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
	const domain = (s: string) => (v: string) => {
		if (v === '') return null;
		if (!domainRe.test(v)) return 'acme.domain_invalid';
		return v.startsWith('*') && methodOf(s) !== 'dns' ? 'acme.wildcard_dns' : null;
	};
	const serverUrl = (v: string) =>
		v === '' || /^(https:\/\/\S+|[a-z0-9_]+)$/i.test(v) ? null : 'acme.server_invalid';

	const entryOf = (s: string): CertEntry | undefined => st?.certs.find((c) => c.section === s);

	function stateOf(e: CertEntry | undefined, enabled: boolean): string {
		if (e?.running) return t('acme.state.running');
		if (e?.issued)
			return e.expired
				? t('acme.state.expired')
				: t('acme.state.valid', { date: formatDateTime(e.not_after) });
		if (e?.failed.last) return t('acme.state.failed', { date: formatDateTime(e.failed.last) });
		return enabled ? t('acme.state.pending') : t('acme.state.disabled');
	}

	// A first issuance that failed after the certificate on disk (or with none).
	const failedSince = (e: CertEntry) =>
		e.failed.last !== null && e.failed.last > (e.not_before ?? 0);

	const daysLeft = (e: CertEntry) =>
		e.not_after && st ? Math.floor((e.not_after - st.now) / DAY) : null;

	// ---- DNS credentials -------------------------------------------------------
	const credList = (s: string) => asList(uci.get('acme', s, 'credentials'));
	// What was typed into a credential field but cannot be stored: it stays on screen
	// (with its error) instead of silently reverting to the saved value.
	let rejected = $state<Record<string, string>>({});
	const cred = (s: string, name: string) =>
		rejected[`${s}/${name}`] ?? parseCredentials(credList(s)).get(name) ?? '';
	function setCred(s: string, name: string, value: string) {
		if (credentialValidator(value)) {
			rejected[`${s}/${name}`] = value;
			return;
		}
		delete rejected[`${s}/${name}`];
		const next = withCredential(credList(s), name, value);
		uci.set('acme', s, 'credentials', next.length ? next : null);
	}
	const names = (s: string) => {
		const p = providerOf(s);
		return p ? [...p.options, ...p.alt].map((o) => o.name) : [];
	};
	const others = (s: string) => otherCredentials(credList(s), names(s));
	function clearOthers(s: string) {
		const keep = names(s);
		const all = credList(s);
		const drop = all
			.map((e) => /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(e)?.[1])
			.filter((n): n is string => !!n && !keep.includes(n));
		const next = withoutCredentials(all, drop);
		uci.set('acme', s, 'credentials', next.length ? next : null);
	}

	function addGlobal() {
		uci.add('acme', 'acme', undefined, { account_email: '', debug: '0' });
	}

	async function refresh() {
		try {
			st = await api.status();
		} catch {
			// best effort: the configuration stays usable
		}
	}

	onMount(() => {
		void host.uci.load('acme');
		api.providers()
			.then((p) => (dns = p))
			.catch(() => (dns = { installed: false, providers: [] }));
		return poll(refresh, 3000);
	});

	async function run(kind: 'renew' | 'abort' | 'on' | 'off') {
		busy = true;
		try {
			if (kind === 'renew') await api.renew();
			else if (kind === 'abort') await api.abort();
			else await api.schedule(kind === 'on');
			toasts.success(t(`acme.started.${kind}`));
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}

	// The first certificate that is really valid (a test CA's is not) for the hint.
	const hintDomain = $derived(
		st?.certs.find((c) => c.issued && !c.staging && !c.expired)?.domains[0] ?? 'example.com',
	);
</script>

<Section title={t('acme.status')} description={t('acme.help')}>
	{#if st}
		{#if !st.installed}
			<div role="alert" class="alert alert-warning">{t('acme.missing')}</div>
		{/if}
		<div class="flex flex-wrap items-center gap-2">
			<span
				class="badge {st.running ? 'badge-info' : 'badge-ghost'}"
				data-testid="acme-running">{st.running ? t('acme.running') : t('acme.idle')}</span
			>
			<span
				class="badge {st.scheduled ? 'badge-success' : 'badge-ghost'}"
				data-testid="acme-scheduled"
				>{st.scheduled ? t('acme.schedule_on') : t('acme.schedule_off')}</span
			>
		</div>
		{#if !st.email}
			<p class="text-sm" data-testid="acme-no-email">{t('acme.no_email')}</p>
		{/if}
		{#if canWrite}
			<div class="flex flex-wrap gap-2">
				<button
					type="button"
					class="btn btn-sm btn-primary"
					disabled={working || st.running || !st.installed || !st.email}
					onclick={() => run('renew')}
					data-testid="acme-run"
					><CirclePlay size={16} aria-hidden="true" />{t('acme.run')}</button
				>
				{#if st.running}
					<button
						type="button"
						class="btn btn-sm"
						disabled={busy}
						onclick={() => run('abort')}
						data-testid="acme-abort"
						><Square size={16} aria-hidden="true" />{t('acme.abort')}</button
					>
				{/if}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working || !st.installed}
					onclick={() => run(st!.scheduled ? 'off' : 'on')}
					data-testid="acme-schedule"
				>
					{#if st.scheduled}
						<CalendarX2 size={16} aria-hidden="true" />{t('acme.schedule_disable')}
					{:else}
						<CalendarClock size={16} aria-hidden="true" />{t('acme.schedule_enable')}
					{/if}
				</button>
			</div>
		{/if}
		<p class="text-base-content/70 text-sm">{t('acme.run_help')}</p>
		{#if st.log.length}
			<details>
				<summary class="cursor-pointer text-sm">{t('acme.log')}</summary>
				<!-- Scrollable region: focusable so keyboard users can scroll it. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<pre
					class="bg-base-200 mt-2 max-h-64 overflow-auto rounded p-2 text-xs whitespace-pre-wrap"
					role="region"
					tabindex="0"
					aria-label={t('acme.log')}
					data-testid="acme-log">{st.log
						.map((l) => `${l.time} ${l.level} ${l.text}`)
						.join('\n')}</pre>
			</details>
		{/if}
	{:else}
		<span class="loading loading-spinner" role="status" aria-label={t('acme.loading')}></span>
	{/if}
</Section>

<Section title={t('acme.issued')} description={t('acme.issued_help')} testid="acme-issued">
	{#if st && st.certs.length === 0}
		<p class="text-sm">{t('acme.none')}</p>
	{/if}
	{#each st?.certs ?? [] as e (e.section ?? e.domains[0])}
		<article
			class="border-base-300 flex flex-col gap-1 rounded border p-3"
			data-testid="acme-cert"
			data-section={e.section ?? ''}
			data-domain={e.domains[0] ?? ''}
		>
			<h3 class="flex flex-wrap items-center gap-2 text-sm font-semibold break-all">
				{e.domains.join(', ') || e.section}
				{#if e.running}
					<span class="badge badge-info">{t('acme.state.running')}</span>
				{:else if e.issued && e.expired}
					<span class="badge badge-error">{t('acme.state.expired')}</span>
				{:else if e.issued}
					<span class="badge badge-success">{t('acme.state.issued')}</span>
				{:else if !e.enabled}
					<span class="badge badge-ghost">{t('acme.state.disabled')}</span>
				{:else}
					<span class="badge badge-ghost">{t('acme.state.pending')}</span>
				{/if}
				{#if e.issued && e.staging}
					<span class="badge badge-warning" data-testid="acme-test-ca"
						>{t('acme.test_ca')}</span
					>
				{/if}
				{#if e.section === null}
					<span class="badge badge-ghost">{t('acme.unmanaged')}</span>
				{/if}
			</h3>
			{#if failedSince(e) && !e.running}
				<p class="text-sm" data-testid="acme-failed">
					{t('acme.failed_at', { date: formatDateTime(e.failed.last) })}
				</p>
			{/if}
			{#if e.issued}
				<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
					<dt class="text-base-content/70">{t('acme.issuer')}</dt>
					<dd class="break-all">{e.issuer}</dd>
					<dt class="text-base-content/70">{t('acme.valid')}</dt>
					<dd data-testid="acme-valid">
						{t('acme.valid_range', {
							from: formatDateTime(e.not_before),
							until: formatDateTime(e.not_after),
						})}{#if daysLeft(e) !== null}
							({t('acme.days_left', { n: daysLeft(e) ?? 0 })}){/if}
					</dd>
					<dt class="text-base-content/70">{t('acme.key')}</dt>
					<dd>{e.key ?? '—'}</dd>
					<dt class="text-base-content/70">{t('acme.serial')}</dt>
					<dd class="font-mono text-xs break-all">{e.serial}</dd>
					<dt class="text-base-content/70">{t('acme.files')}</dt>
					<dd class="font-mono text-xs break-all" data-testid="acme-files">
						{#each Object.values(e.files) as f (f)}<div>{f}</div>{/each}
					</dd>
				</dl>
			{/if}
		</article>
	{/each}
	<details>
		<summary class="cursor-pointer text-sm">{t('acme.use_title')}</summary>
		<div class="mt-2 flex flex-col gap-2 text-sm">
			<p>{t('acme.use_help')}</p>
			<!-- Scrollable region: focusable so keyboard users can scroll it. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<pre
				class="bg-base-200 overflow-auto rounded p-2 text-xs"
				role="region"
				tabindex="0"
				aria-label={t('acme.use_title')}
				data-testid="acme-use">uci set uhttpd.main.cert='/etc/ssl/acme/{hintDomain}.fullchain.crt'
uci set uhttpd.main.key='/etc/ssl/acme/{hintDomain}.key'
uci commit uhttpd
/etc/init.d/uhttpd restart</pre>
		</div>
	</details>
</Section>

{#if loaded}
	<Section title={t('acme.account')} description={t('acme.account_help')}>
		{#if hasGlobal}
			<TextField
				label={t('acme.email')}
				uci="acme.@acme[0].account_email"
				type="email"
				autocomplete="email"
				validate={validators.all(validators.required, email)}
				placeholder="admin@example.com"
				description={t('acme.email_help')}
				testid="acme-email"
			/>
			<Toggle
				label={t('acme.debug')}
				uci="acme.@acme[0].debug"
				description={t('acme.debug_help')}
				testid="acme-debug"
			/>
		{:else if canWrite}
			<div>
				<button
					type="button"
					class="btn btn-sm"
					onclick={addGlobal}
					data-testid="acme-add-global">{t('acme.add_global')}</button
				>
			</div>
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
			defaults={{
				enabled: '1',
				validation_method: 'webroot',
				staging: '1',
			}}
			columns={[
				{
					option: 'domains',
					label: t('acme.domains'),
					format: (_v, s) => {
						const d = domainsOf(s);
						return d.length > 1 ? `${d[0]} (+${d.length - 1})` : (d[0] ?? '—');
					},
				},
				{
					option: 'validation_method',
					label: t('acme.method'),
					format: (_v, s) => t(`acme.method.${methodOf(s)}`),
				},
				{
					option: 'enabled',
					key: 'state',
					label: t('acme.state'),
					format: (v, s) => stateOf(entryOf(s), String(v ?? '1') !== '0'),
				},
			]}
		>
			{#snippet editor(s)}
				{@const method = methodOf(s)}
				{@const p = providerOf(s)}
				<Toggle
					label={t('acme.enabled')}
					uci="acme.{s}.enabled"
					default={true}
					testid="acme-cert-enabled"
				/>
				<DynamicList
					label={t('acme.domains')}
					uci="acme.{s}.domains"
					validate={domain(s)}
					placeholder="router.example.com"
					description={t('acme.domains_help')}
					testid="acme-cert-domains"
				/>
				<Select
					label={t('acme.method')}
					uci="acme.{s}.validation_method"
					options={METHODS.map((m) => ({ value: m, label: t(`acme.method.${m}`) }))}
					placeholder={t('acme.method.webroot')}
					description={t('acme.method_help')}
					testid="acme-cert-method"
				/>
				{#if method !== 'dns'}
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
				{:else}
					{#if dns && !dns.installed}
						<div role="alert" class="alert alert-warning" data-testid="acme-no-dnsapi">
							{t('acme.no_dnsapi')}
						</div>
					{/if}
					<Select
						label={t('acme.provider')}
						uci="acme.{s}.dns"
						options={[
							{ value: '', label: t('acme.provider_none') },
							...(dns?.providers ?? []).map((x) => ({ value: x.id, label: x.name })),
						]}
						description={t('acme.provider_help')}
						testid="acme-cert-dns"
					/>
					{#if p}
						{#if p.site}<p class="text-base-content/70 text-sm">{p.site}</p>{/if}
						{#each p.options as o (o.name)}
							<TextField
								label={o.name}
								type="password"
								autocomplete="off"
								description={o.title}
								validate={credentialValidator}
								readonly={!canWrite}
								bind:value={() => cred(s, o.name), (v) => setCred(s, o.name, v)}
								testid="acme-cred-{o.name}"
							/>
						{/each}
						{#if p.alt.length}
							<details open={p.alt.some((o) => cred(s, o.name) !== '')}>
								<summary class="cursor-pointer text-sm"
									>{t('acme.cred_alt')}</summary
								>
								<div class="mt-2 flex flex-col gap-2">
									{#each p.alt as o (o.name)}
										<TextField
											label={o.name}
											type="password"
											autocomplete="off"
											description={o.title}
											validate={credentialValidator}
											readonly={!canWrite}
											bind:value={
												() => cred(s, o.name), (v) => setCred(s, o.name, v)
											}
											testid="acme-cred-{o.name}"
										/>
									{/each}
								</div>
							</details>
						{/if}
						{#if p.options.length + p.alt.length === 0}
							<DynamicList
								label={t('acme.cred_manual')}
								uci="acme.{s}.credentials"
								validate={entryValidator}
								placeholder="NAME='value'"
								description={t('acme.cred_manual_help')}
								testid="acme-cred-manual"
							/>
						{/if}
						<p class="text-base-content/70 text-sm">{t('acme.cred_help')}</p>
					{:else if opt(s, 'dns')}
						<p class="text-sm">{t('acme.provider_unknown', { id: opt(s, 'dns') })}</p>
					{/if}
					{#if others(s) > 0}
						<div class="flex flex-wrap items-center gap-2 text-sm">
							<span>{t('acme.cred_other', { n: others(s) })}</span>
							{#if canWrite}
								<button
									type="button"
									class="btn btn-xs"
									onclick={() => clearOthers(s)}
									data-testid="acme-cred-clear">{t('acme.cred_clear')}</button
								>
							{/if}
						</div>
					{/if}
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
				{/if}
				<details>
					<summary class="cursor-pointer text-sm">{t('acme.advanced')}</summary>
					<div class="mt-2 flex flex-col gap-2">
						<Select
							label={t('acme.key_type')}
							uci="acme.{s}.key_type"
							options={KEYS.map((k) => ({ value: k, label: t(`acme.key.${k}`) }))}
							placeholder={t('acme.key.ec256')}
							testid="acme-cert-key-type"
						/>
						<Toggle
							label={t('acme.staging')}
							uci="acme.{s}.staging"
							description={t('acme.staging_help')}
							testid="acme-cert-staging"
						/>
						<TextField
							label={t('acme.server')}
							uci="acme.{s}.acme_server"
							validate={serverUrl}
							placeholder="letsencrypt"
							description={t('acme.server_help')}
							testid="acme-cert-server"
						/>
						<TextField
							label={t('acme.days')}
							uci="acme.{s}.days"
							validate={validators.integer(1, 3650)}
							placeholder="60"
							description={t('acme.days_help')}
						/>
						<TextField
							label={t('acme.profile')}
							uci="acme.{s}.cert_profile"
							placeholder="tlsserver"
							description={t('acme.profile_help')}
						/>
					</div>
				</details>
			{/snippet}
		</SectionList>
	</Section>
{/if}
