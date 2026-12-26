<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Dynamic DNS: ddns-scripts services (uci ddns) with provider
	selection, live status and logs. Changes are staged in the host.
-->
<script lang="ts">
	import { FileText, RefreshCw } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Fields,
		formatDateTime,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { ddnsApi, type Provider, type ServiceStatus } from './api';
	import { domain, interval, needs, url } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	const api = $derived(ddnsApi(host));
	let providers = $state<Provider[]>([]);
	let status = $state<Record<string, ServiceStatus>>({});
	let busy = $state(false);
	let error = $state('');
	let logOf = $state<string | null>(null);
	let logText = $state<string | null>(null);

	const ifaces = $derived(
		uci.isLoaded('network')
			? uci
					.sections('network', 'interface')
					.map((s) => s['.name'])
					.filter((n) => n !== 'loopback')
			: [],
	);
	const writable = $derived(host.uci.canWrite('ddns'));
	const canUpdate = $derived(host.hasAccess('nuci-app-ddns', 'write'));

	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const text = (section: string, option: string) =>
		String(uci.get('ddns', section, option) ?? '');

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('ddns', 'network').catch((e) => (error = message(e)));
		api.providers()
			.then((p) => (providers = p))
			.catch((e) => (error = message(e)));
		return poll(refresh, 5000);
	});

	async function updateNow() {
		busy = true;
		try {
			await api.update();
			toasts.success(t('ddns.update_started'));
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	async function showLog(section: string) {
		logOf = section;
		logText = null;
		try {
			logText = await api.log(section);
		} catch (e) {
			logText = message(e);
		}
	}

	function describe(name: string): string {
		const s = status[name];
		if (!s) return '—';
		const parts = [t(s.running ? 'ddns.running' : 'ddns.stopped')];
		if (s.registered_ip) parts.push(t('ddns.registered', { ip: s.registered_ip }));
		if (s.last_update) parts.push(t('ddns.updated', { time: formatDateTime(s.last_update) }));
		return parts.join(' · ');
	}

	/** Providers for the chosen address family. */
	function providerOptions(section: string) {
		const v6 = uci.get('ddns', section, 'use_ipv6') === '1';
		const names = providers.filter((p) => (v6 ? p.ipv6 : p.ipv4)).map((p) => p.name);
		return [
			{ value: '', label: t('ddns.custom') },
			...names.map((n) => ({ value: n, label: n })),
		];
	}

	/** Hotplug starts a service when its `interface` comes up: keep it on the same one. */
	function setNetwork(section: string, network: string) {
		uci.set('ddns', section, 'ip_network', network);
		uci.set('ddns', section, 'interface', network);
	}

	function setFamily(section: string, v6: boolean) {
		const [from, to] = v6 ? ['wan', 'wan6'] : ['wan6', 'wan'];
		if (text(section, 'ip_network') === from && ifaces.includes(to!)) setNetwork(section, to!);
	}

	const credential = (section: string, name: 'USERNAME' | 'PASSWORD') =>
		needs(providers, text(section, 'service_name'), text(section, 'update_url'), name)
			? validators.required
			: undefined;
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ddns.global')} description={t('ddns.help')}>
	{#snippet actions()}
		{#if canUpdate}
			<Button
				icon={RefreshCw}
				{busy}
				disabled={uci.busy}
				onclick={updateNow}
				testid="ddns-update">{t('ddns.update_now')}</Button
			>
		{/if}
	{/snippet}
	{#if uci.isLoaded('ddns')}
		<Toggle
			label={t('ddns.private_ip')}
			uci="ddns.global.upd_privateip"
			default={false}
			description={t('ddns.private_ip_help')}
			testid="ddns-private"
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('ddns')}
	<Section title={t('ddns.services')}>
		<SectionList
			config="ddns"
			type="service"
			testid="ddns-services"
			addLabel={t('ddns.add')}
			editTitle={t('ddns.service')}
			defaults={{
				enabled: '1',
				use_ipv6: '0',
				ip_source: 'network',
				ip_network: 'wan',
				interface: 'wan',
				check_interval: '10',
				check_unit: 'minutes',
			}}
			columns={[
				{ option: 'domain', label: t('ddns.domain') },
				{
					option: 'service_name',
					label: t('ddns.provider'),
					format: (v) => (v ? String(v) : t('ddns.custom')),
				},
				{
					option: 'enabled',
					label: t('ddns.state'),
					format: (v, s) => (v === '1' ? describe(s) : t('ddns.disabled')),
				},
			]}
		>
			{#snippet rowActions(s)}
				<Button
					kind="ghost"
					size="xs"
					icon={FileText}
					label={t('ddns.show_log', { name: text(s, 'domain') || s })}
					onclick={() => showLog(s)}
					testid="ddns-log"
				/>
			{/snippet}
			{#snippet editor(s)}
				{@const custom = !uci.get('ddns', s, 'service_name')}
				{@const web = uci.get('ddns', s, 'ip_source') === 'web'}
				{@const minutes = !['days', 'hours'].includes(text(s, 'check_unit'))}
				<Fields>
					<Toggle
						label={t('ddns.enabled')}
						uci="ddns.{s}.enabled"
						default={false}
						testid="ddns-enabled"
					/>
					<Toggle
						label={t('ddns.ipv6')}
						uci="ddns.{s}.use_ipv6"
						default={false}
						onchange={(on) => setFamily(s, on)}
						testid="ddns-ipv6"
					/>
					<Select
						label={t('ddns.provider')}
						uci="ddns.{s}.service_name"
						options={providerOptions(s)}
						onchange={(v) => v || uci.set('ddns', s, 'service_name', null)}
						testid="ddns-provider"
					/>
					{#if custom}
						<!-- URLs are long: a wrapped field takes the whole row. -->
						<div>
							<TextField
								label={t('ddns.update_url')}
								uci="ddns.{s}.update_url"
								validate={validators.all(validators.required, url)}
								description={t('ddns.update_url_help')}
								testid="ddns-url"
							/>
						</div>
					{/if}
					<TextField
						label={t('ddns.domain')}
						uci="ddns.{s}.domain"
						validate={validators.all(validators.required, domain)}
						description={t('ddns.domain_help')}
						testid="ddns-domain"
					/>
					<TextField
						label={t('ddns.lookup_host')}
						uci="ddns.{s}.lookup_host"
						validate={validators.all(validators.required, validators.hostname)}
						description={t('ddns.lookup_host_help')}
						testid="ddns-lookup"
					/>
					<TextField
						label={t('ddns.username')}
						uci="ddns.{s}.username"
						validate={credential(s, 'USERNAME')}
						autocomplete="off"
						testid="ddns-username"
					/>
					<TextField
						label={t('ddns.password')}
						uci="ddns.{s}.password"
						type="password"
						validate={credential(s, 'PASSWORD')}
						autocomplete="new-password"
						testid="ddns-password"
					/>
					<Toggle
						label={t('ddns.use_https')}
						uci="ddns.{s}.use_https"
						default={false}
						description={t('ddns.use_https_help')}
						testid="ddns-https"
					/>
					<Select
						label={t('ddns.ip_source')}
						uci="ddns.{s}.ip_source"
						default="network"
						options={[
							{ value: 'network', label: t('ddns.source_network') },
							{ value: 'web', label: t('ddns.source_web') },
						]}
						description={t('ddns.ip_source_help')}
						testid="ddns-source"
					/>
					{#if web}
						<TextField
							label={t('ddns.ip_url')}
							uci="ddns.{s}.ip_url"
							validate={url}
							placeholder={uci.get('ddns', s, 'use_ipv6') === '1'
								? 'http://checkipv6.dyndns.com'
								: 'http://checkip.dyndns.com'}
							description={t('ddns.ip_url_help')}
							testid="ddns-ip-url"
						/>
					{/if}
					<Select
						label={t('ddns.ip_network')}
						uci="ddns.{s}.ip_network"
						default={uci.get('ddns', s, 'use_ipv6') === '1' ? 'wan6' : 'wan'}
						options={ifaces.map((n) => ({ value: n, label: n }))}
						onchange={(v) => setNetwork(s, v)}
						description={t('ddns.ip_network_help')}
						testid="ddns-network"
					/>
					<TextField
						label={t('ddns.check_interval')}
						uci="ddns.{s}.check_interval"
						validate={interval(minutes)}
						description={minutes ? t('ddns.check_interval_help') : undefined}
						placeholder="10"
						testid="ddns-interval"
					/>
					<Select
						label={t('ddns.check_unit')}
						uci="ddns.{s}.check_unit"
						options={['minutes', 'hours', 'days'].map((u) => ({
							value: u,
							label: t(`ddns.unit_${u}`),
						}))}
						placeholder={t('ddns.unit_minutes')}
						testid="ddns-unit"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
{/if}

<Modal
	open={logOf !== null}
	title={t('ddns.log_of', {
		name: logOf === null ? '' : String(uci.get('ddns', logOf, 'domain') ?? logOf),
	})}
	onclose={() => (logOf = null)}
	testid="ddns-log-modal"
>
	{#if logText !== null}
		<Output
			text={logText}
			label={t('ddns.log')}
			empty={t('ddns.no_log')}
			testid="ddns-log-text"
		/>
	{:else if logOf !== null}
		<Loading />
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (logOf = null)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
