<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → ClamAV: scanner daemon, signature updater and mail filter
	(nuci.clamav), their settings staged in the host, and scans on request.
	The settings come from fields.json: one card per group.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Fields,
		formatBytes,
		formatDateTime,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		Select,
		ServiceControls,
		Tabs,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { clamavApi, jobKind, type Action, type Job, type Report, type Status } from './api';
	import {
		crossError,
		fieldError,
		fields,
		groups,
		kinds,
		scanPathOk,
		sections,
		truth,
		type Field,
		type Kind,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(clamavApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-clamav', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state<string>('clamav');
	let scanPath = $state('');
	let reportOpen = $state(false);
	let reportTitle = $state('');
	let report = $state<Report | null>(null);

	const loaded = $derived(kinds.every((k) => uci.isLoaded(k)));
	const working = $derived(
		busy || uci.busy || !!st?.job.running || !!st?.scan_job.running || !!st?.update_job.running,
	);
	const scanner = $derived(st?.services.find((s) => s.id === 'clamav'));
	const updater = $derived(st?.services.find((s) => s.id === 'freshclam'));
	const message = (e: unknown) => String((e as Error)?.message ?? e);

	const get = (k: Kind, key: string) => {
		const v = uci.get(k, sections[k], key);
		return typeof v === 'string' ? v : '';
	};
	const rule = (k: Kind, f: Field) => (v: string) =>
		fieldError(f)(v) ?? crossError(k, f.key, v, (key) => get(k, key));
	const help = (k: Kind, f: Field) => {
		const key = HELP[`${k}.${f.key}`] ?? HELP[f.key];
		return key ? t(`clamav.help_${key}`) : undefined;
	};
	/** Fields that say more than their label. */
	const HELP: Record<string, string> = {
		DetectPUA: 'pua',
		OfficialDatabaseOnly: 'official',
		MaxFileSize: 'size',
		LocalSocket: 'local',
		TCPAddr: 'address',
		'clamav.User': 'user',
		SelfCheck: 'selfcheck',
		'freshclam.Debug': 'debug',
		DatabaseMirror: 'mirror',
		PrivateMirror: 'private',
		DatabaseCustomURL: 'url',
		nuci_custom_only: 'only',
		ExtraDatabase: 'database',
		NotifyClamd: 'notify',
		'freshclam.DatabaseOwner': 'owner',
		MilterSocket: 'milter',
		ClamdSocket: 'clamd',
		RejectMsg: 'reject',
		MilterSocketMode: 'mode',
	};
	// Only of use together with another option.
	const shown = (k: Kind, f: Field) =>
		f.key === 'nuci_custom_only'
			? !!get(k, 'DatabaseCustomURL') || truth(get(k, f.key))
			: f.key === 'LogFacility'
				? truth(get(k, 'LogSyslog'))
				: f.key === 'TCPAddr'
					? !!get(k, 'TCPSocket') || !!get(k, f.key)
					: true;
	const choice = (f: Field, v: string) =>
		f.key === 'LogFacility'
			? v.replace(/^LOG_/, '').toLowerCase()
			: t(`clamav.choice_${v.toLowerCase()}`);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}
	onMount(() => {
		host.uci.load(...kinds).catch((e) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	async function run(start: () => Promise<unknown>) {
		busy = true;
		try {
			await start();
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const service = (k: Kind, action: string) => run(() => api.service(k, action as Action));

	async function show(k: Kind, which: 'config' | 'log') {
		report = null;
		reportTitle = t(`clamav.title_${which}`);
		reportOpen = true;
		try {
			report = await api.report(k, which);
		} catch (e) {
			reportOpen = false;
			toasts.error(message(e));
		}
	}
</script>

{#snippet result(job: Job, testid: string)}
	{#if job.log?.trim()}
		<Output text={job.log} label={t('clamav.output')} {testid} />
	{/if}
{/snippet}

{#if !kinds.some((k) => host.uci.canWrite(k))}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{loadError || error}</Alert>{/if}

{#if loaded && st}
	<Tabs
		tabs={[...kinds, 'scan'].map((id) => ({ id, label: t(`clamav.tab_${id}`) }))}
		bind:active={tab}
	>
		{#snippet children(active)}
			{#if active === 'scan'}
				<Section title={t('clamav.tab_scan')} description={t('clamav.scan_help')}>
					<TextField
						label={t('clamav.scan_path')}
						bind:value={scanPath}
						readonly={!canRun}
						placeholder="/mnt/data"
						validate={(v) => (v === '' || scanPathOk(v) ? null : 'clamav.bad_scan')}
						testid="av-scan-path"
					/>
					{#if !scanner?.running}<Alert>{t('clamav.scan_needs_scanner')}</Alert>{/if}
					{#if canRun}
						<div>
							<Button
								kind="primary"
								busy={st!.scan_job.running}
								disabled={working || !scanner?.running || !scanPathOk(scanPath)}
								onclick={() => run(() => api.scan(scanPath))}
								testid="av-scan">{t('clamav.scan')}</Button
							>
						</div>
					{/if}
					{#if !st!.scan_job.running && st!.scan_job.rc != null}
						<Alert
							kind={st!.scan_job.rc === 0
								? 'success'
								: st!.scan_job.rc === 1
									? 'warning'
									: 'error'}
							testid="av-scan-result"
							>{st!.scan_job.rc === 0
								? t('clamav.clean')
								: st!.scan_job.rc === 1
									? t('clamav.detected')
									: t('clamav.scan_failed', { code: st!.scan_job.rc })}</Alert
						>
					{/if}
					{@render result(st!.scan_job, 'av-job-scan')}
				</Section>
			{:else}
				{@const k = active as Kind}
				{@const s = st!.services.find((s) => s.id === k)!}
				{@const mine = jobKind(st!.job) === k}
				<Section title={t('ui.service.title')} description={t(`clamav.${k}_help`)}>
					<ServiceControls
						testid="av-{k}"
						running={s.running}
						enabled={s.boot}
						canControl={canRun}
						busy={working}
						blocked={!s.valid}
						rc={mine ? st!.job.rc : null}
						onaction={(action) => service(k, action)}
					>
						{#snippet badges()}
							{#if s.pid}<Badge mono>PID {s.pid}</Badge>{/if}
						{/snippet}
					</ServiceControls>
					{#if k === 'clamav-milter' && !truth(get(k, 'Foreground'))}
						<!-- procd can only watch a mail filter that stays in the foreground. -->
						<Alert kind="warning">{t('clamav.foreground')}</Alert>
						{#if host.uci.canWrite(k)}
							<div>
								<Button
									onclick={() => uci.set(k, sections[k], 'Foreground', 'true')}
									testid="av-foreground">{t('clamav.foreground_set')}</Button
								>
							</div>
						{/if}
					{:else if !s.valid}
						<Alert kind="warning" testid="av-{k}-invalid"
							>{t('clamav.invalid_config')}</Alert
						>
					{/if}
					{#if mine}{@render result(st!.job, 'av-job-service')}{/if}
					<div class="flex flex-wrap gap-2">
						{#if k === 'clamav' && canRun}
							<Button
								disabled={working || !s.running}
								onclick={() => service(k, 'ping')}
								testid="av-ping">{t('clamav.ping')}</Button
							>
							<Button
								disabled={working || !s.running}
								onclick={() => service(k, 'reload-database')}
								testid="av-reload-database">{t('clamav.reload')}</Button
							>
						{/if}
						<Button onclick={() => show(k, 'log')} testid="av-{k}-report-log"
							>{t('clamav.report_log')}</Button
						>
						<Button onclick={() => show(k, 'config')} testid="av-{k}-report-config"
							>{t('clamav.report_config')}</Button
						>
					</div>
				</Section>
				{#if k === 'freshclam'}
					<Section
						title={t('clamav.database')}
						description={st!.databases.directory ?? ''}
					>
						<DataTable
							columns={[
								{ key: 'name', label: t('clamav.filename'), sortable: true },
								{
									key: 'size',
									label: t('clamav.size'),
									sortable: true,
									align: 'right',
								},
								{ key: 'mtime', label: t('clamav.modified'), sortable: true },
							]}
							rows={st!.databases.files}
							rowKey={(f) => f.name}
							caption={t('clamav.database')}
							empty={t('clamav.no_files')}
							testid="av-databases"
						>
							{#snippet cell(f, column)}
								{column.key === 'size'
									? formatBytes(f.size)
									: column.key === 'mtime'
										? formatDateTime(f.mtime)
										: f.name}
							{/snippet}
						</DataTable>
						{#if st!.databases.truncated}<Alert>{t('clamav.truncated_files')}</Alert
							>{/if}
						{#if updater?.running}<Alert>{t('clamav.update_help')}</Alert>{/if}
						{#if canRun}
							<div>
								<Button
									busy={st!.update_job.running}
									disabled={working || updater?.running || !updater?.valid}
									onclick={() => run(() => api.update())}
									testid="av-update">{t('clamav.update')}</Button
								>
							</div>
						{/if}
						{#if !st!.update_job.running && st!.update_job.rc}
							<Alert kind="error"
								>{t('ui.service.failed', { code: st!.update_job.rc })}</Alert
							>
						{/if}
						{@render result(st!.update_job, 'av-job-update')}
					</Section>
				{/if}
				{#each groups(k) as group (k + group)}
					<Section title={t(`clamav.group_${group}`)}>
						<Fields>
							{#each fields[k].filter((f) => f.group === group && shown(k, f)) as f (f.key)}
								{@const ref = `${k}.${sections[k]}.${f.key}`}
								{@const raw = get(k, f.key)}
								{#if f.kind === 'bool'}
									<Toggle
										label={t(`clamav.field_${f.key}`)}
										description={help(k, f)}
										uci={ref}
										on={truth(raw) ? raw : 'yes'}
										off="no"
										default={f.default === true}
										testid="av-field-{f.key}"
									/>
								{:else if f.kind === 'enum'}
									<Select
										label={t(`clamav.field_${f.key}`)}
										description={help(k, f)}
										uci={ref}
										options={f.choices!.map((v) => ({
											value: v,
											label: choice(f, v),
										}))}
										default={String(f.default)}
										testid="av-field-{f.key}"
									/>
								{:else}
									<TextField
										label={t(`clamav.field_${f.key}`)}
										description={help(k, f)}
										uci={ref}
										validate={rule(k, f)}
										placeholder={f.default ? String(f.default) : undefined}
										testid="av-field-{f.key}"
									/>
								{/if}
							{/each}
						</Fields>
					</Section>
				{/each}
			{/if}
		{/snippet}
	</Tabs>
{:else if !error && !loadError}
	<Section title={t('ui.service.title')}><Loading /></Section>
{/if}

<Modal bind:open={reportOpen} title={reportTitle} testid="av-report-dialog">
	{#if report}
		{#if report.truncated}<Alert>{t('clamav.truncated')}</Alert>{/if}
		<Output
			text={report.text}
			label={reportTitle}
			empty={t('clamav.empty')}
			testid="av-report"
		/>
	{:else if reportOpen}
		<Loading />
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (reportOpen = false)} testid="av-report-close"
			>{t('ui.close')}</Button
		>
	{/snippet}
</Modal>
