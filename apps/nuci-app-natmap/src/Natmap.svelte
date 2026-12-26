<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → NATMap: port mappings through full-cone NAT (uci natmap). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Fields,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { natmapApi, type Status } from './api';
	import {
		bindPort,
		congestion,
		fwmark,
		host as address,
		script,
		server,
		targetPort,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(natmapApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-natmap', 'write'));

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);

	const get = (id: string, option: string) => String(uci.get('natmap', id, option) ?? '');
	const flag = (id: string, option: string) =>
		['1', 'on', 'true', 'yes', 'enabled'].includes(get(id, option));
	const endpoint = (ip: string, port: string | number) =>
		`${ip.includes(':') ? `[${ip}]` : ip}:${port}`;

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('natmap').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		if (action === 'reload') return;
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

	function interfaces(id: string) {
		const names = [...(status?.interfaces ?? []), get(id, 'interface')].filter(Boolean);
		return [
			{ value: '', label: t('natmap.interface_any') },
			...[...new Set(names)].map((value) => ({ value, label: value })),
		];
	}

	function listens(id: string): string {
		const port = get(id, 'port') || '—';
		const random = port.includes('-') && flag(id, 'port_random');
		return `${flag(id, 'udp_mode') ? 'UDP' : 'TCP'} ${port}${random ? ` (${t('natmap.random')})` : ''}`;
	}

	function forwards(id: string): string {
		const target = get(id, 'forward_target');
		return target ? endpoint(target, get(id, 'forward_port')) : '—';
	}

	function external(id: string): string {
		const live = status?.instances[id];
		return live?.ip && live.port != null ? endpoint(live.ip, live.port) : '—';
	}

	/** Options that only mean something together with a forward target. */
	function targetChanged(id: string, target: string) {
		if (target) return;
		for (const option of ['forward_port', 'forward_timeout', 'forward_congestion'])
			uci.set('natmap', id, option, null);
	}
</script>

{#if !host.uci.canWrite('natmap')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('natmap.help')}>
	{#if status}
		<ServiceControls
			testid="natmap"
			running={status.running}
			enabled={status.enabled}
			canControl={canRun}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('natmap')}
	<Section title={t('natmap.rules_title')} description={t('natmap.rules_help')}>
		<SectionList
			config="natmap"
			type="natmap"
			testid="natmap"
			columns={[
				{
					option: 'port',
					label: t('natmap.field_port'),
					mono: true,
					format: (_, id) => listens(id),
				},
				{
					option: 'forward_target',
					label: t('natmap.field_forward_target'),
					mono: true,
					format: (_, id) => forwards(id),
				},
				{
					option: 'ip',
					label: t('natmap.external'),
					mono: true,
					format: (_, id) => external(id),
				},
				{ option: 'enable', label: t('natmap.state') },
			]}
			defaults={{
				enable: '1',
				udp_mode: '1',
				stun_server: 'stunserver.stunprotocol.org',
				http_server: 'example.com',
				port: '8080',
			}}
			addLabel={t('natmap.add_rule')}
			editTitle={t('natmap.rule')}
			empty={t('natmap.no_rules')}
			editor={rule}
			{cell}
		/>
	</Section>
{/if}

{#snippet cell(column: { option: string }, id: string, text: string)}
	{#if column.option !== 'enable'}
		{text}
	{:else if !flag(id, 'enable')}
		<Badge>{t('natmap.state_disabled')}</Badge>
	{:else if status?.instances[id]?.running}
		<Badge kind="success">{t('ui.service.running')}</Badge>
	{:else}
		<Badge kind="warning">{t('ui.service.stopped')}</Badge>
	{/if}
{/snippet}

{#snippet rule(id: string)}
	{@const at = `natmap.${id}`}
	{@const udp = flag(id, 'udp_mode')}
	<Fields>
		<Toggle label={t('natmap.field_enable')} uci="{at}.enable" testid="natmap-field-enable" />
		<Select
			label={t('natmap.field_udp_mode')}
			uci="{at}.udp_mode"
			options={[
				{ value: '1', label: 'UDP' },
				{ value: '0', label: 'TCP' },
			]}
			default="0"
			testid="natmap-field-protocol"
		/>
		<Select
			label={t('natmap.field_family')}
			uci="{at}.family"
			options={[
				{ value: '', label: t('natmap.family_both') },
				{ value: 'ipv4', label: 'IPv4' },
				{ value: 'ipv6', label: 'IPv6' },
			]}
			testid="natmap-field-family"
		/>
		<Select
			label={t('natmap.field_interface')}
			uci="{at}.interface"
			options={interfaces(id)}
			testid="natmap-field-interface"
		/>
		<TextField
			label={t('natmap.field_port')}
			description={t('natmap.port_help')}
			uci="{at}.port"
			validate={validators.all(validators.required, bindPort)}
			placeholder="8080"
			testid="natmap-field-port"
		/>
		{#if get(id, 'port').includes('-')}
			<Toggle
				label={t('natmap.field_port_random')}
				uci="{at}.port_random"
				testid="natmap-field-port-random"
			/>
		{/if}
		<TextField
			label={t('natmap.field_stun_server')}
			description={t('natmap.stun_help')}
			uci="{at}.stun_server"
			validate={validators.all(validators.required, server)}
			placeholder="stunserver.stunprotocol.org"
			testid="natmap-field-stun"
		/>
		{#if udp}
			<TextField
				label={t('natmap.field_stun_cycle')}
				description={t('natmap.stun_cycle_help')}
				uci="{at}.stun_cycle"
				validate={validators.integer(0, 86400)}
				testid="natmap-field-stun-cycle"
			/>
		{:else}
			<TextField
				label={t('natmap.field_http_server')}
				description={t('natmap.http_server_help')}
				uci="{at}.http_server"
				validate={validators.all(validators.required, server)}
				placeholder="example.com"
				testid="natmap-field-http"
			/>
		{/if}
		<TextField
			label={t('natmap.field_interval')}
			uci="{at}.interval"
			validate={validators.integer(1, 86400)}
			testid="natmap-field-interval"
		/>
		<TextField
			label={t('natmap.field_fwmark')}
			uci="{at}.fwmark"
			validate={fwmark}
			placeholder="0x1"
			testid="natmap-field-fwmark"
		/>
		<TextField
			label={t('natmap.field_forward_target')}
			description={t('natmap.forward_help')}
			uci="{at}.forward_target"
			validate={address}
			placeholder="192.168.1.10"
			onchange={(v) => targetChanged(id, v)}
			testid="natmap-field-forward-target"
		/>
		{#if get(id, 'forward_target')}
			<TextField
				label={t('natmap.field_forward_port')}
				description={t('natmap.forward_port_help')}
				uci="{at}.forward_port"
				validate={validators.all(validators.required, targetPort)}
				placeholder="8080"
				testid="natmap-field-forward-port"
			/>
			<TextField
				label={t('natmap.field_forward_timeout')}
				uci="{at}.forward_timeout"
				validate={validators.integer(1, 86400)}
				testid="natmap-field-forward-timeout"
			/>
			{#if !udp}
				<TextField
					label={t('natmap.field_forward_congestion')}
					uci="{at}.forward_congestion"
					validate={congestion}
					placeholder="cubic"
				/>
			{/if}
		{/if}
		<TextField
			label={t('natmap.field_notify_script')}
			description={t('natmap.notify_help')}
			uci="{at}.notify_script"
			validate={script}
			placeholder="/etc/natmap/notify.sh"
			testid="natmap-field-notify"
		/>
		<Toggle label={t('natmap.field_log_stdout')} uci="{at}.log_stdout" default={true} />
		<Toggle label={t('natmap.field_log_stderr')} uci="{at}.log_stderr" default={true} />
	</Fields>
{/snippet}
