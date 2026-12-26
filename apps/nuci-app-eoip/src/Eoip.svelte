<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → EoIP tunnels: the supervised native daemon, its tunnels (uci
	"eoip", staged in the host; an apply restarts running tunnels) and the
	counters of the devices it created.
-->
<script lang="ts">
	import { RefreshCw } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatBytes,
		getNuciContext,
		Loading,
		Output,
		poll,
		Section,
		SectionList,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { eoipApi, type Report, type Status } from './api';
	import {
		conflicts,
		destination,
		nextFree,
		suffix,
		tunnelId,
		vlanId,
		type Row,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(eoipApi(host));

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	let report = $state<Report | null>(null);

	const text = (e: unknown) => String((e as Error)?.message ?? e);
	const loaded = $derived(uci.isLoaded('eoip'));
	const option = (section: string, name: string) => String(uci.get('eoip', section, name) ?? '');
	const rows = $derived<Row[]>(
		uci.sections('eoip', 'eoip').map((s) => ({
			section: s['.name'],
			enabled: s.enabled === '1',
			name: String(s.name ?? ''),
			id: String(s.idtun ?? ''),
			vlans: asList(uci.get('eoip', s['.name'], 'vlan')),
		})),
	);
	const conflict = $derived(conflicts(rows));
	const links = $derived(
		(status?.tunnels ?? []).flatMap((tunnel) => [
			...(tunnel.device ? [{ ...tunnel.device, testid: `eoip-${tunnel.name}-state` }] : []),
			...tunnel.vlans.map((vlan) => ({ ...vlan, testid: `eoip-link-${vlan.name}` })),
		]),
	);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = text(e);
		}
	}

	async function loadReport() {
		try {
			report = await api.report();
		} catch (e) {
			toasts.error(text(e));
		}
	}

	onMount(() => {
		host.uci.load('eoip').catch((e) => (error = text(e)));
		void loadReport();
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
			await loadReport();
		} catch (e) {
			toasts.error(text(e));
		} finally {
			busy = false;
		}
	}

	const traffic = (packets: number | null, bytes: number | null) =>
		t('eoip.traffic', {
			bytes: formatBytes(bytes),
			packets: packets === null ? '—' : new Intl.NumberFormat(host.locale).format(packets),
		});
</script>

{#if loaded && !host.uci.canWrite('eoip')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('eoip.help')}>
	{#if status}
		<ServiceControls
			testid="eoip"
			running={status.running}
			enabled={status.boot}
			canControl={host.hasAccess('nuci-app-eoip', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.config_valid}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if !status.tun_available}<Alert kind="error">{t('eoip.no_tun')}</Alert>{/if}
		{#if !status.config_valid}
			<Alert kind="error" testid="eoip-invalid">{t('eoip.invalid_config')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
	<Alert kind="warning">{t('eoip.security')}</Alert>
</Section>

{#if loaded}
	<Section title={t('eoip.tunnels')} description={t('eoip.tunnels_help')}>
		{#if conflict}<Alert kind="error" testid="eoip-conflict">{t(conflict)}</Alert>{/if}
		<SectionList
			config="eoip"
			type="eoip"
			testid="eoip-tunnels"
			addLabel={t('eoip.add')}
			editTitle={t('eoip.tunnel')}
			empty={t('eoip.no_tunnels')}
			defaults={{
				enabled: '1',
				name: nextFree(rows.map((r) => r.name)),
				idtun: nextFree(rows.map((r) => r.id)),
				dynamic: '0',
			}}
			columns={[
				{
					option: 'name',
					label: t('eoip.device'),
					format: (v) => `zeoip${String(v ?? '')}`,
					mono: true,
				},
				{ option: 'dst', label: t('eoip.destination'), mono: true },
				{ option: 'idtun', label: t('eoip.id'), mono: true },
				{
					option: 'vlan',
					label: t('eoip.vlans'),
					format: (v) => asList(v).join(', ') || '—',
					mono: true,
				},
				{
					option: 'enabled',
					label: t('eoip.enabled'),
					format: (v) => t(v === '1' ? 'eoip.yes' : 'eoip.no'),
				},
			]}
			editor={tunnel}
		/>
	</Section>
{/if}

{#if status}
	<Section title={t('eoip.links')} description={t('eoip.links_help')}>
		<DataTable
			testid="eoip-links"
			caption={t('eoip.links')}
			rows={links}
			rowKey={(l) => l.name}
			rowTestid={(l) => l.testid}
			empty={t('eoip.no_links')}
			columns={[
				{ key: 'name', label: t('eoip.device'), mono: true },
				{ key: 'present', label: t('eoip.state') },
				{ key: 'rx', label: t('eoip.received'), align: 'right' },
				{ key: 'tx', label: t('eoip.sent'), align: 'right' },
			]}
		>
			{#snippet cell(link, col)}
				{#if col.key === 'present'}
					<Badge kind={link.present ? 'success' : 'neutral'}
						>{t(link.present ? 'eoip.present' : 'eoip.absent')}</Badge
					>
				{:else if col.key === 'rx'}
					{link.present ? traffic(link.rx, link.rx_bytes) : '—'}
				{:else if col.key === 'tx'}
					{link.present ? traffic(link.tx, link.tx_bytes) : '—'}
				{:else}
					{link.name}
				{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

<Section title={t('eoip.log')} description={report?.truncated ? t('eoip.truncated') : undefined}>
	{#snippet actions()}
		<Button kind="ghost" icon={RefreshCw} onclick={loadReport} testid="eoip-log-refresh"
			>{t('ui.refresh')}</Button
		>
	{/snippet}
	{#if report}
		{#if report.text.includes('Operation not permitted')}
			<Alert kind="warning" testid="eoip-dropped">{t('eoip.dropped')}</Alert>
		{/if}
		<Output
			text={report.text}
			label={t('eoip.log')}
			empty={t('eoip.empty_log')}
			testid="eoip-log"
		/>
	{:else}
		<Loading />
	{/if}
</Section>

{#snippet tunnel(s: string)}
	{@const at = `eoip.${s}`}
	{@const others = rows.filter((r) => r.section !== s && r.enabled)}
	{@const name = option(s, 'name')}
	{@const vlans = asList(uci.get('eoip', s, 'vlan'))}
	<Fields>
		<TextField
			label={t('eoip.name')}
			uci="{at}.name"
			validate={suffix(
				others.map((r) => r.name),
				vlans,
			)}
			description={t('eoip.name_help')}
			testid="eoip-name"
		/>
		<Toggle label={t('eoip.enabled')} uci="{at}.enabled" testid="eoip-enabled" />
		<TextField
			label={t('eoip.destination')}
			uci="{at}.dst"
			validate={destination}
			placeholder="192.0.2.1"
			description={t('eoip.destination_help')}
			testid="eoip-dst"
		/>
		<TextField
			label={t('eoip.id')}
			uci="{at}.idtun"
			validate={tunnelId(others.map((r) => r.id))}
			description={t('eoip.id_help')}
			testid="eoip-idtun"
		/>
		<DynamicList
			label={t('eoip.vlans')}
			uci="{at}.vlan"
			validate={vlanId(name, vlans)}
			placeholder="100"
			description={t('eoip.vlans_help')}
			testid="eoip-vlan"
		/>
		<Toggle
			label={t('eoip.dynamic')}
			uci="{at}.dynamic"
			description={t('eoip.dynamic_help')}
			testid="eoip-dynamic"
		/>
	</Fields>
{/snippet}
