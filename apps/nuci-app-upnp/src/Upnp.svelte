<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → UPnP: miniupnpd settings (uci upnpd), access rules and the
	port mappings clients requested. Changes are staged in the host.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		DataTable,
		Fields,
		formatDateTime,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { upnpApi, type Redirect } from './api';
	import { ports } from './rules';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	const api = $derived(upnpApi(host));
	const writable = $derived(host.uci.canWrite('upnpd'));
	let running = $state<boolean | null>(null);
	let redirects = $state<Redirect[]>([]);
	let error = $state('');

	async function refresh() {
		try {
			({ running, redirects } = await api.status());
			error = '';
		} catch (e) {
			running = null;
			error = String((e as Error)?.message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('upnpd').catch((e) => (error = String((e as Error)?.message ?? e)));
		return poll(refresh, 5000);
	});
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('upnp.settings')} description={t('upnp.help')}>
	{#snippet actions()}
		{#if running !== null}
			<Badge kind={running ? 'success' : 'neutral'} testid="upnp-state"
				>{t(running ? 'ui.service.running' : 'ui.service.stopped')}</Badge
			>
		{/if}
	{/snippet}
	{#if uci.isLoaded('upnpd')}
		<Fields>
			<Toggle
				label={t('upnp.enabled')}
				uci="upnpd.config.enabled"
				default={true}
				testid="upnp-enabled"
			/>
			<Toggle
				label={t('upnp.secure_mode')}
				uci="upnpd.config.secure_mode"
				default={true}
				description={t('upnp.secure_mode_help')}
			/>
			<Toggle label={t('upnp.enable_upnp')} uci="upnpd.config.enable_upnp" default={true} />
			<Toggle
				label={t('upnp.enable_natpmp')}
				uci="upnpd.config.enable_natpmp"
				default={true}
			/>
			<TextField
				label={t('upnp.download')}
				uci="upnpd.config.download"
				validate={validators.integer(0, 10_000_000)}
				description={t('upnp.speed_help')}
				testid="upnp-download"
			/>
			<TextField
				label={t('upnp.upload')}
				uci="upnpd.config.upload"
				validate={validators.integer(0, 10_000_000)}
				testid="upnp-upload"
			/>
			<TextField
				label={t('upnp.external_ip')}
				uci="upnpd.config.external_ip"
				validate={validators.ipv4}
				description={t('upnp.external_ip_help')}
				testid="upnp-external-ip"
			/>
		</Fields>
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Section title={t('upnp.redirects')}>
	<DataTable
		testid="upnp-redirects"
		rows={redirects}
		rowKey={(r) => `${r.proto}:${r.external_port}`}
		empty={t('upnp.no_redirects')}
		columns={[
			{ key: 'description', label: t('upnp.description'), sortable: true },
			{ key: 'proto', label: t('upnp.proto') },
			{
				key: 'external_port',
				label: t('upnp.external_port'),
				align: 'right',
				sortable: true,
			},
			{ key: 'client', label: t('upnp.client'), sortable: true, mono: true },
			{ key: 'internal_port', label: t('upnp.internal_port'), align: 'right' },
			{ key: 'expires', label: t('upnp.expires') },
		]}
	>
		{#snippet cell(r, c)}
			{#if c.key === 'expires'}{r.expires ? formatDateTime(r.expires) : t('upnp.permanent')}
			{:else if c.key === 'description'}{r.description || '—'}
			{:else}{r[c.key as 'proto' | 'client' | 'external_port' | 'internal_port']}{/if}
		{/snippet}
	</DataTable>
</Section>

{#if uci.isLoaded('upnpd')}
	<Section title={t('upnp.rules')} description={t('upnp.rules_help')}>
		<SectionList
			config="upnpd"
			type="perm_rule"
			testid="upnp-rules"
			movable
			addLabel={t('upnp.add_rule')}
			editTitle={t('upnp.rule')}
			defaults={{
				action: 'allow',
				ext_ports: '1024-65535',
				int_addr: '0.0.0.0/0',
				int_ports: '1024-65535',
			}}
			columns={[
				{ option: 'comment', label: t('upnp.description') },
				{
					option: 'action',
					label: t('upnp.action'),
					format: (v) => t(v === 'allow' ? 'upnp.allow' : 'upnp.deny'),
				},
				{ option: 'ext_ports', label: t('upnp.external_ports'), mono: true },
				{ option: 'int_addr', label: t('upnp.client'), mono: true },
				{ option: 'int_ports', label: t('upnp.internal_ports'), mono: true },
			]}
		>
			{#snippet editor(s)}
				<Fields>
					<TextField
						label={t('upnp.description')}
						uci="upnpd.{s}.comment"
						maxlength={64}
						testid="upnp-rule-comment"
					/>
					<Select
						label={t('upnp.action')}
						uci="upnpd.{s}.action"
						default="deny"
						options={[
							{ value: 'allow', label: t('upnp.allow') },
							{ value: 'deny', label: t('upnp.deny') },
						]}
					/>
					<TextField
						label={t('upnp.external_ports')}
						uci="upnpd.{s}.ext_ports"
						validate={ports}
						placeholder="0-65535"
						testid="upnp-rule-ext"
					/>
					<TextField
						label={t('upnp.internal_ports')}
						uci="upnpd.{s}.int_ports"
						validate={ports}
						placeholder="0-65535"
						testid="upnp-rule-int"
					/>
					<TextField
						label={t('upnp.client')}
						uci="upnpd.{s}.int_addr"
						validate={validators.cidr4}
						placeholder="0.0.0.0/0"
						description={t('upnp.client_help')}
						testid="upnp-rule-client"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
{/if}
