<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Web server: uhttpd's listeners, limits and certificate settings
	(the "main" and "defaults" sections, staged in the host; an apply is
	protected by the rollback protocol like a network change, ADR-0002), the
	running listeners, and the certificate with a new one on request
	(nuci.uhttpd regenerate, a job). NuCI's own handler entries are not
	shown and max_requests stays at 6 or more (AGENTS.md §3.1). There is no
	stop button: the page itself comes from this server.
-->
<script lang="ts">
	import { KeyRound } from '@lucide/svelte';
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
		Modal,
		poll,
		Section,
		Select,
		Stat,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { uhttpdApi, type Status } from './api';
	import { commonName, country, listener, subjectPart } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(uhttpdApi(host));

	let st = $state<Status | null>(null);
	let error = $state('');
	let confirmOpen = $state(false);
	/** Serial number of the certificate being replaced. */
	let renewing = $state<string | null>(null);
	const writable = $derived(host.uci.canWrite('uhttpd'));
	const canRegenerate = $derived(host.hasAccess('nuci-app-uhttpd', 'write'));
	const hasMain = $derived(uci.isLoaded('uhttpd') && !!uci.getSection('uhttpd', 'main'));
	const hasDefaults = $derived(uci.isLoaded('uhttpd') && !!uci.getSection('uhttpd', 'defaults'));
	// Unset means RSA to the init script.
	const keyType = $derived(String(uci.get('uhttpd', 'defaults', 'key_type') ?? 'rsa'));
	const listeners = (option: string) => asList(uci.get('uhttpd', 'main', option)).length;
	const unreachable = $derived(
		hasMain && !listeners('listen_http') && !listeners('listen_https'),
	);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			// uhttpd restarts while a certificate is renewed
			if (renewing === null) error = String((e as Error)?.message ?? e);
			return;
		}
		if (renewing === null || st.job.running) return;
		// A new certificate is in place once its serial differs.
		if (st.cert && !st.cert.missing && st.cert.serial !== renewing) {
			renewing = null;
			toasts.success(t('uhttpd.renewed'));
		} else if (st.job.rc) renewing = null;
	}

	onMount(() => {
		host.uci.load('uhttpd').catch((e: unknown) => (error = String((e as Error)?.message ?? e)));
		return poll(refresh, 3000);
	});

	async function regenerate() {
		confirmOpen = false;
		const before = st?.cert?.serial ?? '';
		try {
			await api.regenerate();
			renewing = before;
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		}
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Tabs
	tabs={[
		{ id: 'server', label: t('uhttpd.server') },
		{ id: 'limits', label: t('uhttpd.limits') },
		{ id: 'cert', label: t('uhttpd.cert') },
	]}
>
	{#snippet children(tab)}
		{#if tab === 'server'}
			<Section title={t('uhttpd.status')} description={t('uhttpd.help')}>
				{#if st}
					<div>
						<Badge kind={st.running ? 'success' : 'neutral'} testid="uhttpd-running"
							>{t(st.running ? 'ui.service.running' : 'ui.service.stopped')}</Badge
						>
					</div>
					{#each st.instances as i (i.name)}
						<dl data-testid="uhttpd-listeners">
							{#each [{ label: 'HTTP', on: i.http }, { label: 'HTTPS', on: i.https }] as l (l.label)}
								<Stat label={l.label}
									><span class="font-mono text-xs">{l.on.join(', ') || '—'}</span
									></Stat
								>
							{/each}
						</dl>
					{/each}
				{:else if !error}
					<Loading />
				{/if}
			</Section>
			{#if hasMain}{@render addresses()}{/if}
		{:else if tab === 'limits'}
			{#if hasMain}{@render limits()}{:else if !error}<Loading />{/if}
		{:else}
			{@render certificate()}
			{#if hasDefaults}{@render newCertificates()}{/if}
		{/if}
	{/snippet}
</Tabs>

<Modal open={confirmOpen} title={t('uhttpd.regenerate')} onclose={() => (confirmOpen = false)}>
	<p>{t('uhttpd.regenerate_confirm')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirmOpen = false)}>{t('ui.cancel')}</Button>
		<Button kind="primary" onclick={regenerate} testid="uhttpd-regenerate-go"
			>{t('uhttpd.regenerate')}</Button
		>
	{/snippet}
</Modal>

{#snippet addresses()}
	<Section title={t('uhttpd.listeners')} description={t('uhttpd.listeners_help')}>
		{#if unreachable}
			<Alert kind="warning" testid="uhttpd-unreachable">{t('uhttpd.unreachable')}</Alert>
		{/if}
		<Fields>
			<DynamicList
				label={t('uhttpd.listen_http')}
				uci="uhttpd.main.listen_http"
				validate={listener}
				placeholder="0.0.0.0:80"
				testid="uhttpd-http"
			/>
			<DynamicList
				label={t('uhttpd.listen_https')}
				uci="uhttpd.main.listen_https"
				validate={listener}
				placeholder="0.0.0.0:443"
				testid="uhttpd-https"
			/>
			<Toggle
				label={t('uhttpd.redirect')}
				uci="uhttpd.main.redirect_https"
				description={t('uhttpd.redirect_help')}
				testid="uhttpd-redirect"
			/>
			<Toggle
				label={t('uhttpd.rfc1918')}
				uci="uhttpd.main.rfc1918_filter"
				description={t('uhttpd.rfc1918_help')}
			/>
			<Toggle
				label={t('uhttpd.no_dirlists')}
				uci="uhttpd.main.no_dirlists"
				description={t('uhttpd.no_dirlists_help')}
			/>
		</Fields>
	</Section>
{/snippet}

{#snippet limits()}
	<Section title={t('uhttpd.limits')}>
		<Fields>
			<TextField
				label={t('uhttpd.max_requests')}
				uci="uhttpd.main.max_requests"
				validate={validators.all(validators.required, validators.integer(6, 1000))}
				description={t('uhttpd.max_requests_help')}
				testid="uhttpd-max-requests"
			/>
			<TextField
				label={t('uhttpd.per_source')}
				uci="uhttpd.main.max_requests_per_source"
				validate={validators.integer(0, 1000)}
				placeholder={t('uhttpd.per_source_default')}
				description={t('uhttpd.per_source_help')}
				testid="uhttpd-per-source"
			/>
			<TextField
				label={t('uhttpd.max_connections')}
				uci="uhttpd.main.max_connections"
				validate={validators.integer(1, 10000)}
				placeholder="100"
			/>
			<TextField
				label={t('uhttpd.script_timeout')}
				uci="uhttpd.main.script_timeout"
				validate={validators.integer(30, 3600)}
				placeholder="60"
				description={t('uhttpd.script_timeout_help')}
			/>
			<TextField
				label={t('uhttpd.network_timeout')}
				uci="uhttpd.main.network_timeout"
				validate={validators.integer(1, 3600)}
				placeholder="30"
				description={t('uhttpd.network_timeout_help')}
			/>
			<TextField
				label={t('uhttpd.keepalive')}
				uci="uhttpd.main.http_keepalive"
				validate={validators.integer(0, 3600)}
				placeholder="20"
				description={t('uhttpd.keepalive_help')}
				testid="uhttpd-keepalive"
			/>
			<TextField
				label={t('uhttpd.tcp_keepalive')}
				uci="uhttpd.main.tcp_keepalive"
				validate={validators.integer(0, 3600)}
				placeholder="0"
				description={t('uhttpd.tcp_keepalive_help')}
				testid="uhttpd-tcp-keepalive"
			/>
		</Fields>
	</Section>
{/snippet}

{#snippet certificate()}
	<Section
		title={t('uhttpd.current_cert')}
		description={t('uhttpd.cert_help')}
		testid="uhttpd-cert"
	>
		{#if st?.cert && !st.cert.missing}
			<dl>
				<Stat label={t('uhttpd.subject')} value={st.cert.subject} testid="uhttpd-subject" />
				<Stat
					label={t('uhttpd.issuer')}
					value={st.cert.self_signed ? t('uhttpd.self_signed') : st.cert.issuer}
				/>
				<Stat
					label={t('uhttpd.valid')}
					value={t('uhttpd.valid_range', {
						from: formatDateTime(st.cert.not_before),
						until: formatDateTime(st.cert.not_after),
					})}
					testid="uhttpd-valid"
				/>
				<Stat label={t('uhttpd.key')} value={st.cert.key} />
				<Stat label={t('uhttpd.serial')} testid="uhttpd-serial"
					><span class="font-mono text-xs break-all">{st.cert.serial}</span></Stat
				>
			</dl>
		{:else if st?.cert?.missing}
			<p class="text-sm" data-testid="uhttpd-no-cert">{t('uhttpd.no_cert')}</p>
		{:else if !st && !error}
			<Loading />
		{/if}
		{#if st && !st.generator}
			<Alert kind="warning">{t('uhttpd.no_generator')}</Alert>
		{/if}
		{#if renewing !== null}
			<Alert testid="uhttpd-renewing">{t('uhttpd.renewing')}</Alert>
		{:else if st?.job.rc}
			<Alert kind="error">{t('ui.service.failed', { code: st.job.rc })}</Alert>
		{/if}
		{#if canRegenerate && st?.generator}
			<div>
				<Button
					icon={KeyRound}
					busy={renewing !== null}
					disabled={st.job.running || uci.busy}
					onclick={() => (confirmOpen = true)}
					testid="uhttpd-regenerate">{t('uhttpd.regenerate')}</Button
				>
			</div>
		{/if}
	</Section>
{/snippet}

{#snippet newCertificates()}
	<Section title={t('uhttpd.new_cert')} description={t('uhttpd.new_cert_help')}>
		<Fields>
			<Select
				label={t('uhttpd.key_type')}
				uci="uhttpd.defaults.key_type"
				options={[
					{ value: 'ec', label: t('uhttpd.key_ec') },
					{ value: 'rsa', label: 'RSA' },
				]}
				placeholder="RSA"
			/>
			{#if keyType === 'ec'}
				<Select
					label={t('uhttpd.curve')}
					uci="uhttpd.defaults.ec_curve"
					options={['P-256', 'P-384', 'P-521'].map((c) => ({ value: c, label: c }))}
					placeholder="P-384"
				/>
			{:else}
				<Select
					label={t('uhttpd.bits')}
					uci="uhttpd.defaults.bits"
					options={['2048', '3072', '4096'].map((b) => ({ value: b, label: b }))}
					placeholder="2048"
				/>
			{/if}
			<TextField
				label={t('uhttpd.commonname')}
				uci="uhttpd.defaults.commonname"
				validate={commonName}
				placeholder="OpenWrt"
				description={t('uhttpd.commonname_help')}
				testid="uhttpd-cn"
			/>
			<TextField
				label={t('uhttpd.days')}
				uci="uhttpd.defaults.days"
				validate={validators.integer(1, 3650)}
				placeholder="397"
				description={t('uhttpd.days_help')}
			/>
			<TextField
				label={t('uhttpd.organization')}
				uci="uhttpd.defaults.organization"
				validate={subjectPart}
				placeholder={t('uhttpd.organization_default')}
			/>
			<TextField
				label={t('uhttpd.country')}
				uci="uhttpd.defaults.country"
				validate={country}
				placeholder="ZZ"
				maxlength={2}
			/>
			<TextField
				label={t('uhttpd.state')}
				uci="uhttpd.defaults.state"
				validate={subjectPart}
				placeholder="Somewhere"
			/>
			<TextField
				label={t('uhttpd.location')}
				uci="uhttpd.defaults.location"
				validate={subjectPart}
				placeholder="Unknown"
			/>
		</Fields>
	</Section>
{/snippet}
