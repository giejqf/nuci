<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Qosify: traffic shaping with CAKE, and classes for ports, addresses and names. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		DataTable,
		formatNumber,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		ServiceControls,
		Tabs,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { qosifyApi, type MapEntry, type Status } from './api';
	import ClassFields from './ClassFields.svelte';
	import Defaults from './Defaults.svelte';
	import InterfaceFields from './InterfaceFields.svelte';
	import Rules from './Rules.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(qosifyApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-qosify', 'write'));

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);

	const message = (e: unknown) => String((e as Error).message ?? e);
	const text = (section: string, option: string) =>
		String(uci.get('qosify', section, option) ?? '');
	const isOn = (section: string) =>
		!['1', 'yes', 'on', 'true', 'enabled'].includes(text(section, 'disabled'));

	const shaped = $derived(
		Object.entries({
			...status?.qosify_status?.interfaces,
			...status?.qosify_status?.devices,
		}).map(([name, state]) => ({ name, ...state })),
	);
	const idle = $derived(
		uci.isLoaded('qosify') &&
			!['interface', 'device'].some((type) =>
				uci.sections('qosify', type).some((s) => isOn(s['.name'])),
			),
	);

	/** Qosify runs, but the init script could not hand it the settings. */
	const blank = $derived(
		!!status?.running &&
			!status.job.running &&
			!!status.stats &&
			Object.keys(status.stats).length === 0 &&
			uci.sections('qosify', 'class').length > 0,
	);

	/** Whether a setting, another class or a loaded rule assigns traffic to this class. */
	const inUse = (name: string) =>
		[...uci.sections('qosify', 'defaults'), ...uci.sections('qosify', 'class')].some(
			(s) =>
				s['.name'] !== name &&
				Object.entries(s).some(
					([key, v]) => key.startsWith('dscp_') && String(v).replace(/^\+/, '') === name,
				),
		) || !!status?.entries.some((e) => e.dscp.replace(/^\+/, '') === name);

	const TYPES = ['tcp_port', 'udp_port', 'ipv4_addr', 'ipv6_addr', 'dns'];
	const kind = (type: string) => (TYPES.includes(type) ? t(`qosify.type_${type}`) : type);
	const source = (row: MapEntry) => t(row.file ? 'qosify.source_file' : 'qosify.source_runtime');

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('qosify').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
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

{#if !host.uci.canWrite('qosify')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section
	title={t('ui.service.title')}
	description={t('qosify.help')}
	testid={status ? 'qosify-ready' : undefined}
>
	{#if status}
		<ServiceControls
			testid="qosify"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={canRun}
			busy={busy || uci.busy || status.job.running}
			reload
			rc={status.job.rc}
			onaction={run}
		/>
		{#if blank}<Alert kind="warning" testid="qosify-blank">{t('qosify.blank')}</Alert>
		{:else if idle}<Alert>{t('qosify.idle')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if status && uci.isLoaded('qosify')}
	{@const st = status}
	<Tabs
		tabs={['interfaces', 'classes', 'rules', 'activity'].map((id) => ({
			id,
			label: t(`qosify.tab_${id}`),
		}))}
	>
		{#snippet children(tab)}
			{#if tab === 'interfaces'}
				{@render shapers('interface')}
				{@render shapers('device')}
			{:else if tab === 'classes'}
				<Section title={t('qosify.classes')} description={t('qosify.classes_help')}>
					<SectionList
						config="qosify"
						type="class"
						testid="qosify-classes"
						columns={[
							{ option: '.name', label: t('qosify.class') },
							{ option: 'ingress', label: t('qosify.download') },
							{ option: 'egress', label: t('qosify.upload') },
						]}
						named={{ label: t('qosify.class'), placeholder: 'gaming' }}
						defaults={{ ingress: 'CS0', egress: 'CS0' }}
						addLabel={t('qosify.class_add')}
						canRemove={(id) => (inUse(id) ? t('qosify.class_in_use') : null)}
						editor={classEditor}
					/>
				</Section>
				<Defaults />
			{:else if tab === 'rules'}
				<Rules {host} running={st.running} reload={() => run('reload')} />
			{:else}
				<Section title={t('qosify.shaped')} description={t('qosify.shaped_help')}>
					<DataTable
						rows={shaped}
						rowKey={(row) => row.name}
						empty={t('qosify.shaped_empty')}
						testid="qosify-shaped"
						columns={[
							{ key: 'name', label: t('qosify.name') },
							{ key: 'ifname', label: t('qosify.device'), mono: true },
							{ key: 'active', label: t('qosify.state') },
							{ key: 'ingress', label: t('qosify.download') },
							{ key: 'egress', label: t('qosify.upload') },
						]}
					>
						{#snippet cell(row, column)}
							{#if column.key === 'active'}
								<Badge kind={row.active ? 'success' : 'neutral'}
									>{t(row.active ? 'qosify.active' : 'qosify.waiting')}</Badge
								>
							{:else if column.key === 'ifname'}
								{row.ifname || '—'}
							{:else if column.key === 'name'}
								{row.name}
							{:else}
								{t(row[column.key as 'ingress'] ? 'qosify.yes' : 'qosify.no')}
							{/if}
						{/snippet}
					</DataTable>
				</Section>
				<Section title={t('qosify.packets')} description={t('qosify.packets_help')}>
					<DataTable
						rows={Object.entries(st.stats ?? {})
							.map(([name, s]) => ({ name, packets: s.packets ?? 0 }))
							.sort((a, b) => a.name.localeCompare(b.name))}
						rowKey={(row) => row.name}
						empty={t(st.running ? 'qosify.packets_empty' : 'qosify.not_running')}
						testid="qosify-stats"
						columns={[
							{ key: 'name', label: t('qosify.class') },
							{ key: 'packets', label: t('qosify.packets'), align: 'right' },
						]}
					>
						{#snippet cell(row, column)}
							{column.key === 'packets' ? formatNumber(row.packets) : row.name}
						{/snippet}
					</DataTable>
				</Section>
				<Section title={t('qosify.loaded')} description={t('qosify.loaded_help')}>
					<DataTable
						rows={st.entries}
						rowKey={(row) => `${row.type} ${row.addr}`}
						filter
						empty={t('qosify.loaded_empty')}
						testid="qosify-map"
						columns={[
							{
								key: 'type',
								label: t('qosify.type'),
								value: (row) => kind(row.type),
							},
							{
								key: 'addr',
								label: t('qosify.match'),
								value: (row) => row.addr,
								mono: true,
							},
							{ key: 'dscp', label: t('qosify.class'), value: (row) => row.dscp },
							{ key: 'source', label: t('qosify.source'), value: source },
						]}
					/>
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet classEditor(id: string)}<ClassFields {id} />{/snippet}

{#snippet shapers(type: 'interface' | 'device')}
	<Section title={t(`qosify.${type}s`)} description={t(`qosify.${type}s_help`)}>
		<SectionList
			config="qosify"
			{type}
			testid="qosify-{type}s"
			columns={[
				{ option: 'name', label: t(`qosify.${type}`), mono: type === 'device' },
				{
					option: 'bandwidth_down',
					label: t('qosify.download'),
					format: (v, id) => String(v ?? text(id, 'bandwidth')) || t('qosify.no_limit'),
				},
				{
					option: 'bandwidth_up',
					label: t('qosify.upload'),
					format: (v, id) => String(v ?? text(id, 'bandwidth')) || t('qosify.no_limit'),
				},
				{
					option: 'disabled',
					label: t('qosify.enabled'),
					format: (_, id) => t(isOn(id) ? 'qosify.yes' : 'qosify.no'),
				},
			]}
			defaults={{ disabled: '0' }}
			addLabel={t(`qosify.${type}_add`)}
		>
			{#snippet editor(id)}
				<InterfaceFields {id} {type} networks={status?.networks ?? []} />
			{/snippet}
		</SectionList>
	</Section>
{/snippet}
