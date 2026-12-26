<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → frp server: service state and the server settings (uci frps.common). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Fields,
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
	import { frpsApi, type Status } from './api';
	import { allowPorts } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(frpsApi(host));

	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');

	const get = (option: string) => String(uci.get('frps', 'common', option) ?? '');
	/** frps serves the dashboard without asking when no password is set. */
	const openDashboard = $derived(
		!['', '0'].includes(get('dashboard_port')) && !get('dashboard_pwd'),
	);
	const portOrOff = validators.integer(0, 65535);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('frps').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

{#if !host.uci.canWrite('frps')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('frps.help')}>
	{#if st}
		<ServiceControls
			testid="frps"
			running={st.running}
			enabled={st.enabled}
			canControl={host.hasAccess('nuci-app-frps', 'write')}
			busy={busy || uci.busy || st.job.running}
			rc={st.job.rc}
			onaction={run}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('frps') && uci.getSection('frps', 'common')}
	<Section title={t('frps.listener')}>
		<Fields>
			<TextField
				label={t('frps.bind_addr')}
				uci="frps.common.bind_addr"
				validate={validators.ipaddr}
				placeholder="0.0.0.0"
				testid="frps-address"
			/>
			<TextField
				label={t('frps.bind_port')}
				uci="frps.common.bind_port"
				validate={validators.all(validators.required, validators.port)}
				placeholder="7000"
				testid="frps-port"
			/>
			<TextField
				label={t('frps.token')}
				uci="frps.common.token"
				type="password"
				autocomplete="new-password"
				description={t('frps.token_help')}
				testid="frps-token"
			/>
			<Toggle label={t('frps.tls_force')} uci="frps.common.tls_only" on="true" off="false" />
			<TextField
				label={t('frps.kcp_port')}
				uci="frps.common.kcp_bind_port"
				validate={portOrOff}
				description={t('frps.port_off_help')}
			/>
			<TextField
				label={t('frps.quic_port')}
				uci="frps.common.quic_bind_port"
				validate={portOrOff}
				description={t('frps.port_off_help')}
			/>
			<TextField
				label={t('frps.proxy_addr')}
				uci="frps.common.proxy_bind_addr"
				validate={validators.ipaddr}
				description={t('frps.proxy_addr_help')}
			/>
			<TextField
				label={t('frps.allow_ports')}
				uci="frps.common.allow_ports"
				validate={allowPorts}
				description={t('frps.allow_ports_help')}
				testid="frps-allow-ports"
			/>
			<TextField
				label={t('frps.max_ports')}
				uci="frps.common.max_ports_per_client"
				validate={portOrOff}
				description={t('frps.max_ports_help')}
			/>
		</Fields>
	</Section>
	<Section title={t('frps.http')}>
		<Fields>
			<TextField
				label={t('frps.http_port')}
				uci="frps.common.vhost_http_port"
				validate={portOrOff}
				description={t('frps.port_off_help')}
			/>
			<TextField
				label={t('frps.https_port')}
				uci="frps.common.vhost_https_port"
				validate={portOrOff}
				description={t('frps.port_off_help')}
			/>
			<TextField
				label={t('frps.subdomain')}
				uci="frps.common.subdomain_host"
				validate={validators.hostname}
				description={t('frps.subdomain_help')}
			/>
		</Fields>
	</Section>
	<Section title={t('frps.dashboard')} description={t('frps.dashboard_help')}>
		{#if openDashboard}
			<Alert kind="warning" testid="frps-dashboard-open">{t('frps.dashboard_open')}</Alert>
		{/if}
		<Fields>
			<TextField
				label={t('frps.dashboard_addr')}
				uci="frps.common.dashboard_addr"
				validate={validators.ipaddr}
				placeholder="0.0.0.0"
			/>
			<TextField
				label={t('frps.dashboard_port')}
				uci="frps.common.dashboard_port"
				validate={portOrOff}
			/>
			<TextField label={t('frps.dashboard_user')} uci="frps.common.dashboard_user" />
			<TextField
				label={t('frps.dashboard_pwd')}
				uci="frps.common.dashboard_pwd"
				type="password"
				autocomplete="new-password"
			/>
		</Fields>
	</Section>
	<Section title={t('frps.transport')}>
		<Fields>
			<Toggle
				label={t('frps.tcp_mux')}
				uci="frps.common.tcp_mux"
				on="true"
				off="false"
				default={true}
			/>
			<TextField
				label={t('frps.max_pool')}
				uci="frps.common.max_pool_count"
				validate={portOrOff}
			/>
			<TextField
				label={t('frps.heartbeat')}
				uci="frps.common.heartbeat_timeout"
				validate={validators.integer(1, 86400)}
				description={t('frps.heartbeat_help')}
			/>
			<Select
				label={t('frps.log_level')}
				uci="frps.common.log_level"
				options={['trace', 'debug', 'info', 'warn', 'error'].map((value) => ({
					value,
					label: value,
				}))}
				default="info"
			/>
		</Fields>
	</Section>
{/if}
