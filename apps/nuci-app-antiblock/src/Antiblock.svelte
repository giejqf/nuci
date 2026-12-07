<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		Form,
		getNuciContext,
		Modal,
		poll,
		Section,
		Stat,
		TextField,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		antiblockApi,
		type Action,
		type Domains,
		type Report,
		type ReportKind,
		type Status,
	} from './api';
	import { device, source, subnet, managedName, domainText } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(antiblockApi(host));
	const canEdit = $derived(host.uci.canWrite('antiblock'));
	const canRun = $derived(host.hasAccess('nuci-app-antiblock', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false);
	let mainOpen = $state(false),
		ruleOpen = $state(false),
		fileOpen = $state(false),
		editing = $state<string | null>(null);
	let main = $state({ enabled: false, log: false, stat: false, test: false }),
		blacklist = $state<string[]>([]);
	let rule = $state({ enabled: true, gateway: '', domains_path: '' });
	let mainForm = $state<{ reveal(): boolean }>(),
		ruleForm = $state<{ reveal(): boolean }>();
	let dialogError = $state(''),
		fileName = $state(''),
		fileText = $state(''),
		fileData = $state<Domains | null>(null),
		fileError = $state('');
	let shown = $state<ReportKind | null>(null),
		report = $state<Report | null>(null);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const rules = $derived(uci.sections('antiblock', 'route'));
	const files = $derived([
		...new Set(
			rules
				.map((r) => managedName(String(r.domains_path ?? '')))
				.filter((x): x is string => x !== null),
		),
	]);
	const num = (v: number | null) =>
		v === null ? '—' : new Intl.NumberFormat(host.locale).format(v);
	const bool = (v: unknown) => ['1', 'true', 'yes', 'on', 'enabled'].includes(String(v ?? ''));
	async function refresh() {
		try {
			st = await api.status();
			if (shown) report = await api.report(shown);
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('antiblock').catch((e: unknown) => {
			loadError = String(e);
		});
		return poll(refresh, 3000);
	});
	async function run(a: Action) {
		busy = true;
		try {
			await api.service(a);
			await refresh();
		} catch (e) {
			error = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
	function editMain() {
		main = {
			enabled: bool(uci.get('antiblock', 'config', 'enabled')),
			log: bool(uci.get('antiblock', 'config', 'log')),
			stat: bool(uci.get('antiblock', 'config', 'stat')),
			test: bool(uci.get('antiblock', 'config', 'test')),
		};
		const b = uci.get('antiblock', 'config', 'blacklist');
		blacklist = Array.isArray(b) ? [...b] : b ? [b] : [];
		dialogError = '';
		mainOpen = true;
	}
	function doneMain() {
		if (!canEdit) {
			mainOpen = false;
			return;
		}
		if (!mainForm?.reveal()) return;
		if (blacklist.length > 122) {
			dialogError = t('antiblock.blacklist_limit');
			return;
		}
		if (main.enabled && !rules.some((r) => r.enabled !== '0')) {
			dialogError = t('antiblock.need_route');
			return;
		}
		if (!uci.getSection('antiblock', 'config')) uci.add('antiblock', 'main', 'config');
		for (const k of ['enabled', 'log', 'stat', 'test'] as const) {
			const v = main[k] ? '1' : '0';
			if (v !== String(uci.get('antiblock', 'config', k) ?? ''))
				uci.set('antiblock', 'config', k, v);
		}
		const current = uci.get('antiblock', 'config', 'blacklist');
		const old = Array.isArray(current) ? current : current ? [current] : [];
		if (JSON.stringify(old) !== JSON.stringify(blacklist))
			uci.set('antiblock', 'config', 'blacklist', blacklist.length ? [...blacklist] : null);
		mainOpen = false;
	}
	function editRule(name: string | null) {
		editing = name;
		rule = {
			enabled: name ? uci.get('antiblock', name, 'enabled') !== '0' : true,
			gateway: name ? String(uci.get('antiblock', name, 'gateway') ?? '') : '',
			domains_path: name ? String(uci.get('antiblock', name, 'domains_path') ?? '') : '',
		};
		dialogError = '';
		ruleOpen = true;
	}
	function doneRule() {
		if (!canEdit) {
			ruleOpen = false;
			return;
		}
		if (!ruleForm?.reveal()) return;
		if (!editing && rules.length >= 32) {
			dialogError = t('antiblock.route_limit');
			return;
		}
		const values = {
			enabled: rule.enabled ? '1' : '0',
			gateway: rule.gateway,
			domains_path: rule.domains_path,
		};
		if (editing) {
			for (const [k, v] of Object.entries(values))
				if (v !== String(uci.get('antiblock', editing, k) ?? ''))
					uci.set('antiblock', editing, k, v);
		} else uci.add('antiblock', 'route', undefined, values);
		ruleOpen = false;
	}
	async function editFile(name: string) {
		fileName = name;
		fileText = '';
		fileData = null;
		fileError = '';
		fileOpen = true;
		busy = true;
		try {
			fileData = await api.domains(name);
			fileText = fileData.text;
		} catch (e) {
			fileError = String(e);
		} finally {
			busy = false;
		}
	}
	async function saveFile() {
		const invalid = domainText(fileText);
		if (invalid) {
			fileError = t(invalid);
			return;
		}
		busy = true;
		try {
			fileData = await api.writeDomains(fileName, fileText);
			fileText = fileData.text;
			host.notify('success', t('antiblock.saved'));
			fileOpen = false;
		} catch (e) {
			fileError = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('antiblock.nav')} description={t('antiblock.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('antiblock.read_only')}</p>{/if}
	{#if st}
		<dl>
			<Stat
				label={t('antiblock.listen')}
				value={st.listen ? `${st.listen}:53` : t('antiblock.no_lan')}
				testid="ab-listen"
			/>
			<Stat
				label={t('antiblock.state')}
				value={st.running ? t('antiblock.running') : t('antiblock.stopped')}
				testid="ab-state"
			/><Stat
				label={t('antiblock.boot')}
				value={st.enabled ? t('antiblock.on') : t('antiblock.off')}
				testid="ab-boot"
			/>
		</dl>
		{#if canRun}<div class="flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(a as Action)}
						data-testid="ab-{a}">{t(`antiblock.${a}`)}</button
					>{/each}
			</div>{/if}
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('antiblock.failed', { code: st.job.rc })}
			</p>{/if}
	{/if}
</Section>
{#if uci.isLoaded('antiblock')}
	<Section title={t('antiblock.settings')}>
		<p data-testid="ab-config">
			{bool(uci.get('antiblock', 'config', 'enabled'))
				? t('antiblock.on')
				: t('antiblock.off')}
		</p>
		<button
			type="button"
			class="btn btn-sm"
			disabled={working}
			onclick={editMain}
			data-testid="ab-edit">{canEdit ? t('antiblock.edit') : t('antiblock.view')}</button
		>
	</Section>
	<Section title={t('antiblock.rules')} description={t('antiblock.rules_help')}>
		<div class="overflow-x-auto">
			<table class="table table-sm nuci-stack">
				<thead
					><tr
						><th>{t('antiblock.gateway')}</th><th>{t('antiblock.source')}</th><th
							>{t('antiblock.enabled')}</th
						><th>{t('antiblock.actions')}</th></tr
					></thead
				><tbody>
					{#each rules as r (r['.name'])}<tr data-testid="ab-rule"
							><td data-label={t('antiblock.gateway')}>{r.gateway}</td><td
								class="break-all"
								data-label={t('antiblock.source')}>{r.domains_path}</td
							><td data-label={t('antiblock.enabled')}
								>{r.enabled === '0' ? t('antiblock.off') : t('antiblock.on')}</td
							><td class="whitespace-nowrap"
								><button
									type="button"
									class="btn btn-ghost btn-xs"
									disabled={working}
									onclick={() => editRule(r['.name'])}
									>{canEdit ? t('antiblock.edit') : t('antiblock.view')}</button
								>{#if canEdit}<button
										type="button"
										class="btn btn-ghost btn-xs"
										disabled={working}
										onclick={() => uci.remove('antiblock', r['.name'])}
										>{t('antiblock.remove')}</button
									>{/if}</td
							></tr
						>{/each}
				</tbody>
			</table>
		</div>
		{#if !rules.length}<p>{t('antiblock.no_rules')}</p>{/if}
		{#if canEdit}<button
				type="button"
				class="btn btn-sm"
				disabled={working || rules.length >= 32}
				onclick={() => editRule(null)}
				data-testid="ab-add">{t('antiblock.add')}</button
			>{/if}
	</Section>
	<Section title={t('antiblock.domains')} description={t('antiblock.domains_help')}>
		{#if !files.length}<p>{t('antiblock.no_files')}</p>{/if}
		{#each files as name (name)}<button
				type="button"
				class="btn btn-sm"
				disabled={working}
				onclick={() => editFile(name)}
				data-testid="ab-file">{name}</button
			>{/each}
		<p>{t('antiblock.remote_tls')}</p>
	</Section>
{/if}
{#if st}
	<Section title={t('antiblock.statistics')}>
		{#if !st.running}<p>{t('antiblock.stale')}</p>{/if}
		{#if !st.stat_enabled}<p>{t('antiblock.stat_disabled')}</p>{/if}
		<dl>
			<Stat
				label={t('antiblock.processed')}
				value={num(st.statistics.processed)}
				testid="ab-processed"
			/><Stat label={t('antiblock.errors')} value={num(st.statistics.errors)} /><Stat
				label={t('antiblock.reported_routes')}
				value={num(st.statistics.routes.reduce<number>((n, v) => n + (v ?? 0), 0))}
			/>
		</dl>
	</Section>
	<Section title={t('antiblock.host_routes')} description={t('antiblock.host_routes_help')}>
		{#if st.host_routes.truncated}<p>{t('antiblock.routes_truncated')}</p>{/if}
		<ul>
			{#each st.host_routes.rows as r (r.device + '-' + r.address)}<li
					data-testid="ab-host-route"
				>
					{r.address}/32 · {r.device}
				</li>{/each}
		</ul>
		{#if !st.host_routes.rows.length}<p>{t('antiblock.no_host_routes')}</p>{/if}
	</Section>
	<Section title={t('antiblock.reports')}>
		{#if !st.log_enabled}<p>{t('antiblock.log_disabled')}</p>{/if}
		<div class="flex gap-2">
			{#each ['log', 'statistics'] as kind (kind)}<button
					type="button"
					class="btn btn-sm"
					aria-pressed={shown === kind}
					onclick={() => {
						shown = shown === kind ? null : (kind as ReportKind);
						report = null;
						void refresh();
					}}
					data-testid="ab-report-{kind}">{t(`antiblock.${kind}`)}</button
				>{/each}
		</div>
		{#if shown && report}{#if report.truncated}<p>
					{t('antiblock.report_truncated')}
				</p>{/if}{#if !report.exists}<p>{t('antiblock.no_report')}</p>{:else}<pre
					class="max-h-96 overflow-auto whitespace-pre-wrap break-all"
					data-testid="ab-report">{report.text}</pre>{/if}{/if}
	</Section>
{/if}
<Modal bind:open={mainOpen} title={t('antiblock.settings')} testid="ab-main-modal">
	{#if mainOpen}<Form bind:this={mainForm} onsubmit={doneMain} class="grid gap-3">
			{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
			<Toggle
				label={t('antiblock.enabled')}
				bind:checked={main.enabled}
				readonly={!canEdit}
				testid="ab-enabled"
			/>
			<Toggle
				label={t('antiblock.log')}
				bind:checked={main.log}
				readonly={!canEdit}
				testid="ab-log"
			/>
			<Toggle
				label={t('antiblock.statistics')}
				bind:checked={main.stat}
				readonly={!canEdit}
				testid="ab-stat"
			/>
			<Toggle label={t('antiblock.test')} bind:checked={main.test} readonly={!canEdit} />
			<DynamicList
				label={t('antiblock.blacklist')}
				bind:values={blacklist}
				validate={subnet}
				readonly={!canEdit}
				testid="ab-blacklist"
			/>
		</Form>{/if}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => {
				mainOpen = false;
			}}
			data-testid="ab-main-cancel">{t('antiblock.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={doneMain} data-testid="ab-main-done"
			>{t('antiblock.done')}</button
		>{/snippet}
</Modal>
<Modal bind:open={ruleOpen} title={t('antiblock.rule')} testid="ab-rule-modal">
	{#if ruleOpen}<Form bind:this={ruleForm} onsubmit={doneRule} class="grid gap-3">
			{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
			<Toggle
				label={t('antiblock.enabled')}
				bind:checked={rule.enabled}
				readonly={!canEdit}
			/>
			<TextField
				label={t('antiblock.gateway')}
				bind:value={rule.gateway}
				validate={device}
				readonly={!canEdit}
				description={t('antiblock.devices_help', { devices: st?.devices.join(', ') ?? '' })}
				testid="ab-gateway"
			/>
			<TextField
				label={t('antiblock.source')}
				bind:value={rule.domains_path}
				validate={source}
				readonly={!canEdit}
				placeholder="/etc/antiblock/domains.txt"
				testid="ab-source"
			/>
		</Form>{/if}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => {
				ruleOpen = false;
			}}
			data-testid="ab-rule-cancel">{t('antiblock.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={doneRule} data-testid="ab-rule-done"
			>{t('antiblock.done')}</button
		>{/snippet}
</Modal>
<Modal bind:open={fileOpen} title={t('antiblock.domains')} testid="ab-file-modal">
	{#if fileError}<p role="alert" class="text-error">{fileError}</p>{/if}
	<p>{fileName}</p>
	<p>{t('antiblock.file_help')}</p>
	{#if fileData?.truncated}<p>{t('antiblock.too_large')}</p>{/if}
	<label class="fieldset"
		><span class="fieldset-legend">{t('antiblock.domain_lines')}</span><textarea
			class="textarea h-64 w-full font-mono"
			bind:value={fileText}
			readonly={!canRun || !!fileData?.truncated}
			disabled={busy}
			maxlength="32768"
			data-testid="ab-file-text"></textarea></label
	>
	{#if fileData?.count != null}<p>{t('antiblock.count', { count: num(fileData.count) })}</p>{/if}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			disabled={busy}
			onclick={() => {
				fileOpen = false;
			}}
			data-testid="ab-file-cancel">{t('antiblock.cancel')}</button
		>{#if canRun}<button
				type="button"
				class="btn btn-primary"
				disabled={busy || !fileData || fileData.truncated}
				onclick={saveFile}
				data-testid="ab-file-save">{t('antiblock.save_file')}</button
			>{/if}{/snippet}
</Modal>
