<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → AntiBlock: routes the addresses found in DNS replies through
	chosen devices. Settings are staged in the host; the domain files under
	/etc/antiblock are saved directly (nuci.antiblock write_domains).
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatNumber,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		ServiceControls,
		Stat,
		Tabs,
		TextArea,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { Pencil } from '@lucide/svelte';
	import { onMount, untrack } from 'svelte';
	import { antiblockApi, type Domains, type Report, type Status } from './api';
	import {
		device,
		domainText,
		managedName,
		MAX_EXCLUDED,
		MAX_RULES,
		source,
		subnet,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(antiblockApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-antiblock', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state('settings');
	let log = $state<Report | null>(null);
	let statistics = $state<Report | null>(null);

	let fileOpen = $state(false);
	let fileName = $state('');
	let fileText = $state('');
	let fileData = $state<Domains | null>(null);
	let fileError = $state('');

	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const isOn = (v: unknown, fallback = false) =>
		v == null || v === ''
			? fallback
			: ['1', 'true', 'yes', 'on', 'enabled'].includes(String(v));
	const rules = $derived(uci.isLoaded('antiblock') ? uci.sections('antiblock', 'route') : []);
	const noRule = $derived(
		uci.isLoaded('antiblock') &&
			isOn(uci.get('antiblock', 'config', 'enabled')) &&
			!rules.some((r) => isOn(r.enabled, true)),
	);
	const files = $derived(
		[...new Set(rules.map((r) => managedName(String(r.domains_path ?? ''))))]
			.filter((name) => name !== null)
			.map((name) => ({ name })),
	);
	const excluded = $derived.by(() => {
		const v = uci.get('antiblock', 'config', 'blacklist');
		return Array.isArray(v) ? v.length : v ? 1 : 0;
	});
	async function refresh() {
		try {
			st = await api.status();
			if (tab === 'log') log = await api.report('log');
			if (tab === 'status') statistics = await api.report('statistics');
			error = '';
		} catch (e) {
			error = message(e);
		}
	}
	onMount(() => {
		// The configuration comes with the backend: without it there is nothing to load.
		host.uci.load('antiblock').catch((e) => (loadError = message(e)));
		return poll(refresh, 3000);
	});
	$effect(() => {
		// Fill a newly opened tab at once.
		if (tab === 'log' || tab === 'status') untrack(() => void refresh());
	});

	async function run(action: ServiceAction) {
		if (action === 'reload') return;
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

	async function openFile(name: string) {
		fileName = name;
		fileText = '';
		fileData = null;
		fileError = '';
		fileOpen = true;
		try {
			fileData = await api.domains(name);
			fileText = fileData.text;
		} catch (e) {
			fileError = message(e);
		}
	}
	async function saveFile() {
		if (domainText(fileText)) return;
		busy = true;
		try {
			await api.writeDomains(fileName, fileText);
			toasts.success(t('antiblock.saved', { name: fileName }));
			fileOpen = false;
		} catch (e) {
			fileError = message(e);
		} finally {
			busy = false;
		}
	}
</script>

{#if !host.uci.canWrite('antiblock')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || (loadError && st?.installed)}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('antiblock.help')}>
	{#if st}
		<ServiceControls
			testid="ab"
			running={st.running}
			enabled={st.enabled}
			installed={st.installed}
			canControl={canRun}
			busy={busy || uci.busy || st.job.running}
			rc={st.job.rc}
			onaction={run}
		/>
		{#if st.installed && !st.listen}
			<Alert kind="warning">{t('antiblock.no_lan')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if st?.installed && uci.isLoaded('antiblock')}
	<Tabs
		tabs={['settings', 'domains', 'status', 'log'].map((id) => ({
			id,
			label: t(`antiblock.tab.${id}`),
		}))}
		bind:active={tab}
	>
		{#snippet children(active)}
			{#if active === 'settings'}
				{#if noRule}<Alert kind="warning" testid="ab-need-route"
						>{t('antiblock.need_route')}</Alert
					>{/if}
				{#if uci.getSection('antiblock', 'config')}
					<Section title={t('antiblock.settings')}>
						<Fields>
							<Toggle
								label={t('antiblock.enabled')}
								uci="antiblock.config.enabled"
								testid="ab-enabled"
							/>
							<Toggle
								label={t('antiblock.test')}
								uci="antiblock.config.test"
								description={t('antiblock.test_help')}
							/>
							<Toggle
								label={t('antiblock.log')}
								uci="antiblock.config.log"
								testid="ab-log"
							/>
							<Toggle
								label={t('antiblock.stat')}
								uci="antiblock.config.stat"
								testid="ab-stat"
							/>
							<DynamicList
								label={t('antiblock.blacklist')}
								uci="antiblock.config.blacklist"
								validate={(v) =>
									subnet(v) ??
									(excluded > MAX_EXCLUDED ? 'antiblock.blacklist_limit' : null)}
								placeholder="192.0.2.0/24"
								description={t('antiblock.blacklist_help')}
								testid="ab-blacklist"
							/>
						</Fields>
					</Section>
				{:else}
					<Alert kind="warning">{t('antiblock.no_config')}</Alert>
				{/if}
				<Section title={t('antiblock.rules')} description={t('antiblock.rules_help')}>
					{#if rules.length > MAX_RULES}<Alert kind="error"
							>{t('antiblock.route_limit')}</Alert
						>{/if}
					<SectionList
						config="antiblock"
						type="route"
						testid="ab-rules"
						defaults={{ enabled: '1' }}
						addLabel={t('antiblock.add')}
						editTitle={t('antiblock.rule')}
						empty={t('antiblock.no_rules')}
						columns={[
							{ option: 'gateway', label: t('antiblock.gateway'), mono: true },
							{ option: 'domains_path', label: t('antiblock.source'), mono: true },
							{ option: 'enabled', label: t('antiblock.state') },
						]}
						{cell}
					>
						{#snippet editor(s)}
							<Toggle
								label={t('antiblock.rule_enabled')}
								uci="antiblock.{s}.enabled"
								default
							/>
							<TextField
								label={t('antiblock.gateway')}
								uci="antiblock.{s}.gateway"
								validate={device}
								placeholder="wg0"
								description={t('antiblock.devices_help', {
									devices: st?.devices.join(', ') || '—',
								})}
								testid="ab-gateway"
							/>
							<TextField
								label={t('antiblock.source')}
								uci="antiblock.{s}.domains_path"
								validate={source}
								placeholder="/etc/antiblock/domains.txt"
								description={t('antiblock.source_help')}
								testid="ab-source"
							/>
						{/snippet}
					</SectionList>
				</Section>
			{:else if active === 'domains'}
				<Section
					title={t('antiblock.tab.domains')}
					description={t('antiblock.domains_help')}
				>
					<DataTable
						columns={[
							{ key: 'name', label: t('antiblock.file'), mono: true },
							{ key: 'actions', label: t('ui.actions'), align: 'right' },
						]}
						rows={files}
						rowKey={(f) => f.name}
						caption={t('antiblock.tab.domains')}
						empty={t('antiblock.no_files')}
						testid="ab-files"
					>
						{#snippet cell(f, column)}
							{#if column.key === 'name'}
								/etc/antiblock/{f.name}
							{:else}
								<Button
									kind="ghost"
									size="xs"
									icon={Pencil}
									label={t('ui.edit_entry', { name: f.name })}
									onclick={() => openFile(f.name)}
									testid="ab-file-{f.name}"
								/>
							{/if}
						{/snippet}
					</DataTable>
				</Section>
			{:else if active === 'status' && st}
				<Section title={t('antiblock.statistics')}>
					{#if !st.running}<Alert>{t('antiblock.stale')}</Alert>{/if}
					{#if !st.stat_enabled}<Alert>{t('antiblock.stat_disabled')}</Alert>{/if}
					<dl>
						<Stat
							label={t('antiblock.listen')}
							value={st.listen ? `${st.listen}:53` : '—'}
							testid="ab-listen"
						/>
						<Stat
							label={t('antiblock.processed')}
							value={formatNumber(st.statistics.processed)}
							testid="ab-processed"
						/>
						<Stat
							label={t('antiblock.errors')}
							value={formatNumber(st.statistics.errors)}
						/>
					</dl>
					{#if statistics?.exists}
						<Output text={statistics.text} label={t('antiblock.statistics')} />
					{/if}
				</Section>
				<Section
					title={t('antiblock.host_routes')}
					description={t('antiblock.host_routes_help')}
				>
					{#if st.host_routes.truncated}<Alert kind="warning"
							>{t('antiblock.routes_truncated')}</Alert
						>{/if}
					<DataTable
						columns={[
							{ key: 'address', label: t('antiblock.address'), sortable: true },
							{ key: 'device', label: t('antiblock.gateway'), sortable: true },
						]}
						rows={st.host_routes.rows}
						rowKey={(r) => `${r.device} ${r.address}`}
						rowTestid={() => 'ab-host-route'}
						filter={st.host_routes.rows.length > 10}
						caption={t('antiblock.host_routes')}
						empty={t('antiblock.no_host_routes')}
					/>
				</Section>
			{:else}
				<Section title={t('antiblock.tab.log')}>
					{#if st && !st.log_enabled}<Alert>{t('antiblock.log_disabled')}</Alert>{/if}
					{#if log?.truncated}<Alert>{t('antiblock.report_truncated')}</Alert>{/if}
					{#if log}
						<Output
							text={log.text}
							label={t('antiblock.tab.log')}
							empty={t('antiblock.no_report')}
							testid="ab-report"
						/>
					{:else}
						<Loading />
					{/if}
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet cell(column: { option: string }, section: string)}
	{@const value = uci.get('antiblock', section, column.option)}
	{#if column.option === 'enabled'}
		<Badge kind={isOn(value, true) ? 'success' : 'neutral'}
			>{t(isOn(value, true) ? 'antiblock.on' : 'antiblock.off')}</Badge
		>
	{:else}{value || '—'}{/if}
{/snippet}

<Modal bind:open={fileOpen} title={fileName} testid="ab-file-modal">
	{#if fileError}<Alert kind="error">{fileError}</Alert>{/if}
	{#if fileData?.truncated}<Alert kind="warning">{t('antiblock.too_large')}</Alert>{/if}
	{#if fileData}
		<TextArea
			label={t('antiblock.domain_lines')}
			description={t('antiblock.file_help')}
			bind:value={fileText}
			validate={domainText}
			readonly={!canRun || fileData.truncated}
			rows={14}
			testid="ab-file-text"
		/>
	{:else if fileOpen && !fileError}
		<Loading />
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (fileOpen = false)} testid="ab-file-cancel"
			>{t(canRun ? 'ui.cancel' : 'ui.close')}</Button
		>
		{#if canRun}
			<Button
				kind="primary"
				{busy}
				disabled={!fileData || fileData.truncated || !!domainText(fileText)}
				onclick={saveFile}
				testid="ab-file-save">{t('ui.save')}</Button
			>
		{/if}
	{/snippet}
</Modal>
