<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → CrowdSec firewall bouncer: fetches decisions from a CrowdSec
	API and blocks those addresses with nftables (uci crowdsec.@bouncer[0]).
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		DataTable,
		DynamicList,
		Fields,
		formatBytes,
		getNuciContext,
		Loading,
		poll,
		Section,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { bouncerApi, type Counter, type Status } from './api';
	import { apiKey, apiUrl, chain, device, interval, logPrefix } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(bouncerApi(host));

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	const canEdit = $derived(host.uci.canWrite('crowdsec'));
	const section = $derived(uci.sections('crowdsec', 'bouncer')[0]?.['.name']);
	const at = $derived(`crowdsec.${section}`);

	const TRUE = ['1', 'on', 'true', 'yes', 'enabled'];
	const isOn = (option: string, dflt = '1') =>
		TRUE.includes(String((section && uci.get('crowdsec', section, option)) || dflt));
	/** What the start script reads: the saved value, not the staged one. */
	const switchedOn = $derived(
		!!section && TRUE.includes(String(uci.getBase('crowdsec', section, 'enabled') ?? '0')),
	);
	const message = (e: unknown) => String((e as Error).message ?? e);
	const count = (v: string) => new Intl.NumberFormat(host.locale).format(BigInt(v));

	type Row = Partial<Counter> & { family: string; name: string };
	const rows = $derived.by((): Row[] => {
		const counters: Row[] = st?.counters ?? [];
		const seen = new Set(counters.map((c) => `${c.family} ${c.name}`));
		return [...counters, ...(st?.sets ?? []).filter((s) => !seen.has(`${s.family} ${s.name}`))];
	});

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('crowdsec').catch((e) => (error = message(e)));
		return poll(refresh, 5000);
	});

	async function run(action: ServiceAction) {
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

<Section title={t('ui.service.title')} description={t('crowdsec-firewall-bouncer.help')}>
	{#if st && uci.isLoaded('crowdsec')}
		<ServiceControls
			testid="cs"
			running={st.running}
			enabled={st.boot}
			blocked={!st.config_valid || !switchedOn}
			canControl={host.hasAccess('nuci-app-crowdsec-firewall-bouncer', 'write')}
			busy={busy || uci.busy || st.job.running}
			rc={st.job.rc}
			onaction={run}
		/>
		{#if !st.config_valid}
			<Alert kind="warning" testid="cs-invalid"
				>{t('crowdsec-firewall-bouncer.invalid_config')}</Alert
			>
		{:else if !switchedOn}
			<Alert testid="cs-off">{t('crowdsec-firewall-bouncer.switched_off')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if st}
	<Section
		title={t('crowdsec-firewall-bouncer.blocked')}
		description={t('crowdsec-firewall-bouncer.limits')}
	>
		<DataTable
			{rows}
			rowKey={(r) => `${r.family} ${r.name}`}
			columns={[
				{ key: 'name', label: t('crowdsec-firewall-bouncer.name') },
				{ key: 'family', label: t('crowdsec-firewall-bouncer.family') },
				{ key: 'packets', label: t('crowdsec-firewall-bouncer.packets'), align: 'right' },
				{ key: 'bytes', label: t('crowdsec-firewall-bouncer.bytes'), align: 'right' },
			]}
			empty={t('crowdsec-firewall-bouncer.empty')}
			testid="cs-sets"
		>
			{#snippet cell(r, column)}
				{#if column.key === 'name' && r.name === 'processed'}
					{t('crowdsec-firewall-bouncer.checked')}
				{:else if column.key === 'name'}
					<span class="font-mono">{r.name}</span>
				{:else if column.key === 'family'}
					{r.family === 'ip6' ? 'IPv6' : 'IPv4'}
				{:else if column.key === 'packets'}
					{r.packets === undefined ? '—' : count(r.packets)}
				{:else}
					{r.bytes === undefined ? '—' : formatBytes(Number(r.bytes))}
				{/if}
			{/snippet}
		</DataTable>
		{#if st.truncated}<Alert>{t('crowdsec-firewall-bouncer.truncated')}</Alert>{/if}
	</Section>
{/if}

{#if section}
	<Section title={t('crowdsec-firewall-bouncer.connection')} testid="cs-config">
		<Fields>
			<Toggle
				label={t('crowdsec-firewall-bouncer.enabled')}
				uci="{at}.enabled"
				testid="cs-field-enabled"
			/>
			<Toggle
				label={t('crowdsec-firewall-bouncer.retry')}
				uci="{at}.retry_initial_connect"
				default
			/>
			<TextField
				label={t('crowdsec-firewall-bouncer.api_url')}
				uci="{at}.api_url"
				type="url"
				placeholder="http://127.0.0.1:8080/"
				validate={apiUrl}
				testid="cs-field-api_url"
			/>
			<TextField
				label={t('crowdsec-firewall-bouncer.api_key')}
				description={t('crowdsec-firewall-bouncer.api_key_help')}
				uci="{at}.api_key"
				type="password"
				autocomplete="new-password"
				validate={(v) =>
					v === '' && isOn('enabled', '0') ? 'validate.required' : apiKey(v)}
				testid="cs-field-api_key"
			/>
			<TextField
				label={t('crowdsec-firewall-bouncer.interval')}
				description={t('crowdsec-firewall-bouncer.interval_help')}
				uci="{at}.update_frequency"
				placeholder="10s"
				validate={interval}
				testid="cs-field-update_frequency"
			/>
			<Toggle
				label={t('crowdsec-firewall-bouncer.tls_verify')}
				uci="{at}.nuci_tls_verify"
				default
				testid="cs-field-nuci_tls_verify"
			/>
		</Fields>
		{#if !isOn('nuci_tls_verify')}
			<Alert kind="warning">{t('crowdsec-firewall-bouncer.tls_off')}</Alert>
		{/if}
	</Section>

	<Section
		title={t('crowdsec-firewall-bouncer.filter')}
		description={t('crowdsec-firewall-bouncer.filter_help')}
	>
		<Fields>
			<DynamicList
				label={t('crowdsec-firewall-bouncer.devices')}
				description={t('crowdsec-firewall-bouncer.devices_help')}
				uci="{at}.interface"
				placeholder="eth1"
				validate={device}
				testid="cs-interface"
			/>
			<Select
				label={t('crowdsec-firewall-bouncer.action')}
				uci="{at}.deny_action"
				placeholder={t('crowdsec-firewall-bouncer.action_drop')}
				options={[
					{ value: 'drop', label: t('crowdsec-firewall-bouncer.action_drop') },
					{ value: 'reject', label: t('crowdsec-firewall-bouncer.action_reject') },
				]}
			/>
			<Toggle
				label={t('crowdsec-firewall-bouncer.input')}
				uci="{at}.filter_input"
				default
				testid="cs-field-filter_input"
			/>
			<Toggle
				label={t('crowdsec-firewall-bouncer.forward')}
				uci="{at}.filter_forward"
				default
				testid="cs-field-filter_forward"
			/>
			<Toggle label={t('crowdsec-firewall-bouncer.ipv4')} uci="{at}.ipv4" default />
			<Toggle label={t('crowdsec-firewall-bouncer.ipv6')} uci="{at}.ipv6" default />
		</Fields>
		{#if asList(uci.get('crowdsec', section, 'interface')).length > 32}
			<Alert kind="warning">{t('crowdsec-firewall-bouncer.err_devices')}</Alert>
		{:else if !isOn('filter_input') && !isOn('filter_forward')}
			<Alert kind="warning">{t('crowdsec-firewall-bouncer.err_hooks')}</Alert>
		{:else if !isOn('ipv4') && !isOn('ipv6')}
			<Alert kind="warning">{t('crowdsec-firewall-bouncer.err_families')}</Alert>
		{/if}
		<Fields columns={3}>
			<TextField
				label={t('crowdsec-firewall-bouncer.priority')}
				description={t('crowdsec-firewall-bouncer.priority_help')}
				uci="{at}.priority"
				placeholder="4"
				validate={validators.integer(-300, 300)}
				testid="cs-field-priority"
			/>
			<TextField
				label={t('crowdsec-firewall-bouncer.chain4')}
				uci="{at}.chain_name"
				placeholder="crowdsec-chain"
				validate={chain}
			/>
			<TextField
				label={t('crowdsec-firewall-bouncer.chain6')}
				uci="{at}.chain6_name"
				placeholder="crowdsec6-chain"
				validate={chain}
			/>
		</Fields>
	</Section>

	<Section
		title={t('crowdsec-firewall-bouncer.logging')}
		description={t('crowdsec-firewall-bouncer.logging_help')}
	>
		<Fields>
			<Toggle label={t('crowdsec-firewall-bouncer.deny_log')} uci="{at}.deny_log" />
			<TextField
				label={t('crowdsec-firewall-bouncer.log_prefix')}
				uci="{at}.log_prefix"
				placeholder="crowdsec: "
				validate={logPrefix}
			/>
			<Select
				label={t('crowdsec-firewall-bouncer.log_level')}
				uci="{at}.log_level"
				placeholder={t('crowdsec-firewall-bouncer.level_info')}
				options={[
					{ value: 'error', label: t('crowdsec-firewall-bouncer.level_error') },
					{ value: 'warn', label: t('crowdsec-firewall-bouncer.level_warn') },
					{ value: 'info', label: t('crowdsec-firewall-bouncer.level_info') },
					{ value: 'debug', label: t('crowdsec-firewall-bouncer.level_debug') },
					{ value: 'trace', label: t('crowdsec-firewall-bouncer.level_trace') },
				]}
			/>
			<TextField
				label={t('crowdsec-firewall-bouncer.log_size')}
				uci="{at}.log_max_size"
				placeholder="100"
				validate={validators.integer(1, 4096)}
				testid="cs-field-log_max_size"
			/>
			<TextField
				label={t('crowdsec-firewall-bouncer.log_backups')}
				uci="{at}.log_max_backups"
				placeholder="3"
				validate={validators.integer(0, 100)}
				testid="cs-field-log_max_backups"
			/>
			<TextField
				label={t('crowdsec-firewall-bouncer.log_age')}
				uci="{at}.log_max_age"
				placeholder="30"
				validate={validators.integer(0, 3650)}
			/>
		</Fields>
	</Section>
{/if}
