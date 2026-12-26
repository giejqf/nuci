<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → DNS over HTTPS: the running proxy instances and the servers
	dnsmasq uses, the resolvers and the settings (uci https-dns-proxy; an
	apply reloads the service).
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		DataTable,
		Fields,
		getNuciContext,
		Loading,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		TextField,
		Toggle,
		toasts,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { dohApi, type Action, type Status } from './api';
	import { PROVIDERS, providerOf, type Provider } from './providers';
	import { absolutePath, bootstrapList, httpsUrl } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(dohApi(host));
	const CONFIG = 'https-dns-proxy';

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	const writable = $derived(host.uci.canWrite(CONFIG));

	const label = (p: Provider) =>
		p.variant ? `${p.name} (${t(`doh.variant.${p.variant}`)})` : p.name;
	const providerOptions = [
		...PROVIDERS.map((p) => ({ value: p.id, label: label(p) })),
		{ value: 'custom', label: t('doh.custom') },
	];
	// The option may also name single dnsmasq instances ("0", "lan guest").
	const dnsmasqOptions = $derived.by(() => {
		const v = String(uci.get(CONFIG, 'config', 'dnsmasq_config_update') ?? '*');
		return [
			{ value: '*', label: t('doh.dnsmasq_all') },
			{ value: '-', label: t('doh.dnsmasq_none') },
			...(v === '*' || v === '-'
				? []
				: [{ value: v, label: t('doh.dnsmasq_some', { names: v }) }]),
		];
	});
	const forced = $derived(String(uci.get(CONFIG, 'config', 'force_dns') ?? '1') === '1');
	const servers = $derived(st ? [...new Set(st.dnsmasq.flatMap((d) => d.doh_servers))] : []);

	const stale = $derived(st ? [...new Set(st.dnsmasq.flatMap((d) => d.stale))] : []);

	const freePort = (section: string) => (v: string) =>
		v !== '' &&
		uci
			.sections(CONFIG, 'https-dns-proxy')
			.some((s) => s['.name'] !== section && s.listen_port === v)
			? 'doh.port_used'
			: null;

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error)?.message ?? e);
		}
	}

	onMount(() => {
		host.uci.load(CONFIG).catch((e: unknown) => (error = String((e as Error)?.message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action as Action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			busy = false;
		}
	}

	function setProvider(s: string, id: string) {
		const p = PROVIDERS.find((x) => x.id === id);
		if (!p) return;
		uci.set(CONFIG, s, 'resolver_url', p.url);
		uci.set(CONFIG, s, 'bootstrap_dns', p.bootstrap);
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('doh.help')}>
	{#if st}
		<ServiceControls
			testid="doh"
			running={st.running}
			enabled={st.enabled}
			canControl={host.hasAccess('nuci-app-https-dns-proxy', 'write')}
			busy={busy || uci.busy || st.job.running}
			rc={st.job.rc}
			onaction={run}
		/>
		{#if st.job.rc && st.job.log}
			<Output text={st.job.log} label={t('doh.log')} testid="doh-log" />
		{/if}
		{#if stale.length && !st.job.running}
			<Alert kind="warning" testid="doh-stale"
				>{t('doh.stale', { servers: stale.join(', ') })}</Alert
			>
		{:else}
			<p class="text-sm" data-testid="doh-dnsmasq">
				{servers.length
					? t('doh.dnsmasq_uses', { servers: servers.join(', ') })
					: t('doh.dnsmasq_own')}
				{#if st.force_dns}{t('doh.forcing')}{/if}
			</p>
		{/if}
		{#if st.instances.length}
			<DataTable
				testid="doh-instances"
				columns={[
					{ key: 'resolver', label: t('doh.resolver'), mono: true },
					{ key: 'listen', label: t('doh.listen'), mono: true },
					{ key: 'state', label: t('doh.state') },
				]}
				rows={st.instances}
				rowKey={(i) => i.name}
			>
				{#snippet cell(i, c)}
					{#if c.key === 'resolver'}
						{i.resolver ?? '—'}
					{:else if c.key === 'listen'}
						{i.listen_addr}#{i.listen_port ?? '—'}
					{:else}
						<Badge kind={i.running ? 'success' : 'neutral'}
							>{t(i.running ? 'ui.service.running' : 'ui.service.stopped')}</Badge
						>
					{/if}
				{/snippet}
			</DataTable>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded(CONFIG)}
	<Section title={t('doh.resolvers')} description={t('doh.resolvers_help')}>
		<SectionList
			config={CONFIG}
			type="https-dns-proxy"
			testid="doh-resolvers"
			addLabel={t('doh.add')}
			editTitle={t('doh.resolver')}
			empty={t('doh.no_resolvers')}
			defaults={{
				resolver_url: PROVIDERS[0]!.url,
				bootstrap_dns: PROVIDERS[0]!.bootstrap,
			}}
			columns={[
				{
					option: 'resolver_url',
					label: t('doh.provider'),
					// A preset by name, anything else by its URL.
					format: (v) => {
						const p = providerOf(v as string | undefined);
						return p ? label(p) : String(v ?? '—');
					},
				},
				{
					option: 'listen_port',
					label: t('doh.port'),
					mono: true,
					format: (v) => (v ? String(v) : t('doh.port_auto')),
				},
			]}
			editor={resolver}
		/>
	</Section>

	<Section title={t('doh.settings')}>
		<Fields>
			<Select
				label={t('doh.dnsmasq')}
				uci="{CONFIG}.config.dnsmasq_config_update"
				options={dnsmasqOptions}
				placeholder={t('doh.dnsmasq_all')}
				description={t('doh.dnsmasq_help')}
				testid="doh-dnsmasq-update"
			/>
			<Select
				label={t('doh.family')}
				uci="{CONFIG}.config.force_ip_family"
				options={[
					{ value: 'auto', label: t('doh.family_auto') },
					{ value: 'ipv4', label: t('doh.family_ipv4') },
					{ value: 'ipv6', label: t('doh.family_ipv6') },
				]}
				placeholder={t('doh.family_auto')}
			/>
			<Toggle
				label={t('doh.force_dns')}
				uci="{CONFIG}.config.force_dns"
				default={true}
				description={t('doh.force_dns_help')}
				testid="doh-force"
			/>
			<!-- The init script adds the canary domains only while it forces DNS. -->
			{#if forced}
				<Toggle
					label={t('doh.canary_icloud')}
					uci="{CONFIG}.config.canary_domains_icloud"
					default={true}
					description={t('doh.canary_icloud_help')}
					testid="doh-canary-icloud"
				/>
				<Toggle
					label={t('doh.canary_mozilla')}
					uci="{CONFIG}.config.canary_domains_mozilla"
					default={true}
					description={t('doh.canary_mozilla_help')}
				/>
			{/if}
		</Fields>
	</Section>
{/if}

{#snippet resolver(s: string)}
	{@const at = `${CONFIG}.${s}`}
	<Fields>
		<Select
			label={t('doh.provider')}
			options={providerOptions}
			value={providerOf(uci.get(CONFIG, s, 'resolver_url') as string | undefined)?.id ??
				'custom'}
			readonly={!writable}
			onchange={(v) => setProvider(s, v)}
			testid="doh-provider"
		/>
		<TextField
			label={t('doh.url')}
			uci="{at}.resolver_url"
			validate={validators.all(validators.required, httpsUrl)}
			placeholder="https://dns.example/dns-query"
			testid="doh-url"
		/>
		<TextField
			label={t('doh.listen_addr')}
			uci="{at}.listen_addr"
			validate={validators.ipaddr}
			placeholder="127.0.0.1"
		/>
		<TextField
			label={t('doh.port')}
			uci="{at}.listen_port"
			validate={validators.all(validators.port, freePort(s))}
			placeholder={t('doh.port_auto')}
			description={t('doh.port_help')}
			testid="doh-port"
		/>
		<TextField
			label={t('doh.bootstrap')}
			uci="{at}.bootstrap_dns"
			validate={bootstrapList}
			placeholder="1.1.1.1,2606:4700:4700::1111"
			description={t('doh.bootstrap_help')}
			testid="doh-bootstrap"
			wide
		/>
		<TextField
			label={t('doh.ca_file')}
			uci="{at}.ca_certs_file"
			validate={absolutePath}
			placeholder="/etc/ssl/certs/my-ca.pem"
			description={t('doh.ca_file_help')}
			testid="doh-ca"
		/>
	</Fields>
{/snippet}
