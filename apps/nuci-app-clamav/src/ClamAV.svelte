<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Stat, Modal, TextField, Select, poll } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { clamavApi, type Status, type Action, type Report } from './api';
	import { fields, kinds, sections, truth, validate, scanPathOk, type Kind } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(clamavApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-clamav', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false),
		report = $state<Report | null>(null);
	let open = $state(false),
		kind = $state<Kind>('clamav'),
		dialogError = $state(''),
		scanPath = $state('');
	let values = $state<Record<string, string>>(
		Object.fromEntries(fields.clamav.map((f) => [f.key, ''])),
	);
	const canEdit = $derived(host.uci.canWrite(kind));
	const working = $derived(
		busy || uci.busy || !!st?.job.running || !!st?.scan_job.running || !!st?.update_job.running,
	);
	const scalar = (v: unknown) => (typeof v === 'string' ? v : '');
	const number = (v: number) => new Intl.NumberFormat(host.locale).format(v);
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load(...kinds).catch((e: unknown) => (loadError = String(e)));
		return poll(refresh, 3000);
	});
	async function operate(fn: () => Promise<unknown>) {
		busy = true;
		try {
			await fn();
			await refresh();
		} catch (e) {
			error = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
	async function showReport(service: Kind, which: 'config' | 'log') {
		try {
			report = await api.report(service, which);
		} catch (e) {
			error = String(e);
		}
	}
	function edit(k: Kind) {
		kind = k;
		const s = uci.getSection(k, sections[k]);
		values = Object.fromEntries(
			fields[k].map((f) => {
				const raw = scalar(s?.[f.key]);
				return [
					f.key,
					f.kind === 'bool' && raw
						? truth(raw)
							? 'yes'
							: 'no'
						: f.kind === 'enum'
							? (f.choices?.find((c) => c.toLowerCase() === raw.toLowerCase()) ?? raw)
							: raw,
				];
			}),
		);
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		const invalid = validate(kind, values);
		if (invalid) {
			dialogError = t('clamav.invalid', { field: t(`clamav.field_${invalid}`) });
			return;
		}
		const id = sections[kind];
		if (!uci.getSection(kind, id)) uci.add(kind, kind, id);
		for (const f of fields[kind]) {
			const v = values[f.key] || null;
			if (v !== (uci.get(kind, id, f.key) ?? null)) uci.set(kind, id, f.key, v);
		}
		// The native mail-filter controller requires foreground mode for procd.
		if (kind === 'clamav-milter' && !truth(uci.get(kind, id, 'Foreground')))
			uci.set(kind, id, 'Foreground', 'true');
		open = false;
	}
	function scan() {
		if (!scanPathOk(scanPath)) {
			error = t('clamav.invalid_scan');
			return;
		}
		void operate(() => api.scan(scanPath));
	}
</script>

<Section title={t('clamav.nav')} description={t('clamav.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canRun}<p>{t('clamav.read_only')}</p>{/if}
	{#if st}<p>{t(st.custom_only ? 'clamav.custom_mode' : 'clamav.all_mode')}</p>{/if}
	{#if report}<pre class="max-h-64 overflow-auto text-xs" data-testid="av-report">{report.text ||
				t('clamav.empty')}</pre>
		{#if report.truncated}<p>{t('clamav.truncated')}</p>{/if}{/if}
</Section>
{#if uci.isLoaded('clamav') && uci.isLoaded('freshclam') && uci.isLoaded('clamav-milter')}<div
		data-testid="av-config"
	>
		{#each kinds as k (k)}{@const s = st?.services.find((s) => s.id === k)}<Section
				title={t(`clamav.${k}_title`)}
				description={t(`clamav.${k}_help`)}
			>
				<dl class="grid gap-3 md:grid-cols-2">
					<Stat
						label={t('clamav.service')}
						value={t(s?.running ? 'clamav.running' : 'clamav.stopped')}
						testid="av-state-{k}"
					/><Stat
						label={t('clamav.boot')}
						value={t(s?.boot ? 'clamav.on' : 'clamav.off')}
						testid="av-boot-{k}"
					/>
				</dl>
				{#if s && !s.valid}<p role="status" class="text-warning">
						{t('clamav.invalid_config')}
					</p>{/if}
				<div class="flex flex-wrap gap-2">
					<button
						type="button"
						class="btn btn-sm btn-primary"
						disabled={working}
						onclick={() => edit(k)}
						data-testid="av-edit-{k}"
						>{t(host.uci.canWrite(k) ? 'clamav.edit' : 'clamav.view')}</button
					>
					{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
							type="button"
							class="btn btn-sm"
							disabled={!canRun || working}
							onclick={() => operate(() => api.service(k, a as Action))}
							data-testid="av-{k}-{a}">{t(`clamav.${a}`)}</button
						>{/each}
					{#if k === 'clamav'}{#each ['ping', 'reload-database'] as a (a)}<button
								type="button"
								class="btn btn-sm"
								disabled={!canRun || working || !s?.running}
								onclick={() => operate(() => api.service(k, a as Action))}
								data-testid="av-{a}">{t(`clamav.${a}`)}</button
							>{/each}{/if}
					{#each ['config', 'log'] as r (r)}<button
							type="button"
							class="btn btn-sm"
							onclick={() => showReport(k, r as 'config' | 'log')}
							data-testid="av-{k}-report-{r}">{t(`clamav.report_${r}`)}</button
						>{/each}
				</div>
			</Section>{/each}
	</div>{/if}
<Section title={t('clamav.database')}>
	<p>{st?.databases.directory || t('clamav.empty')}</p>
	<div class="overflow-x-auto">
		<table class="table table-sm" data-testid="av-databases">
			<thead
				><tr
					><th>{t('clamav.filename')}</th><th>{t('clamav.size')}</th><th
						>{t('clamav.modified')}</th
					></tr
				></thead
			><tbody
				>{#each st?.databases.files ?? [] as f (f.name)}<tr
						><td>{f.name}</td><td>{number(f.size)}</td><td
							>{new Date(f.mtime * 1000).toLocaleString(host.locale)}</td
						></tr
					>{:else}<tr><td colspan="3">{t('clamav.empty')}</td></tr>{/each}</tbody
			>
		</table>
	</div>
	{#if st?.databases.truncated}<p>{t('clamav.truncated')}</p>{/if}
	<p>{t('clamav.update_help')}</p>
	<button
		type="button"
		class="btn btn-sm"
		disabled={!canRun || working || st?.services.some((s) => s.id === 'freshclam' && s.running)}
		onclick={() => operate(() => api.update())}
		data-testid="av-update">{t('clamav.update')}</button
	>
</Section>
<Section title={t('clamav.scan')} description={t('clamav.scan_help')}>
	<TextField
		label={t('clamav.scan_path')}
		bind:value={scanPath}
		readonly={!canRun}
		testid="av-scan-path"
	/><button
		type="button"
		class="btn btn-sm"
		disabled={!canRun || working || !st?.services.some((s) => s.id === 'clamav' && s.running)}
		onclick={scan}
		data-testid="av-scan">{t('clamav.scan')}</button
	>
</Section>
{#if st}<Section title={t('clamav.jobs')}
		>{#each [['service', st.job], ['scan', st.scan_job], ['update', st.update_job]] as [name, job] (name)}{@const j =
				job as Status['job']}
			<div data-testid="av-job-{name}">
				<h3 class="font-medium">{t(`clamav.job_${name}`)}</h3>
				{#if j.running}<p role="status">{t('clamav.working')}</p>{:else if j.rc != null}<p
						role="status"
					>
						{name === 'scan' && j.rc === 1
							? t('clamav.detected')
							: j.rc === 0
								? t('clamav.success')
								: t('clamav.failed', { code: j.rc })}
					</p>{/if}{#if j.log}<pre
						class="max-h-48 overflow-auto text-xs">{j.log}</pre>{/if}
			</div>{/each}</Section
	>{/if}
<Modal bind:open title={t(`clamav.${kind}_title`)} testid="av-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	{#each fields[kind] as f (f.key)}{#if f.kind === 'bool' || f.kind === 'enum'}<Select
				label={t(`clamav.field_${f.key}`)}
				bind:value={values[f.key]}
				options={(f.kind === 'bool' ? ['', 'yes', 'no'] : (f.choices ?? [])).map((v) => ({
					value: v,
					label:
						v === ''
							? t('clamav.defaults')
							: f.kind === 'bool'
								? t(v === 'yes' ? 'clamav.on' : 'clamav.off')
								: f.key === 'LogFacility'
									? v
									: t(`clamav.choice_${v.toLowerCase()}`),
				}))}
				readonly={!canEdit}
				testid="av-field-{f.key}"
			/>{:else}<TextField
				label={t(`clamav.field_${f.key}`)}
				bind:value={values[f.key]}
				readonly={!canEdit}
				testid="av-field-{f.key}"
			/>{/if}{/each}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="av-cancel">{t('clamav.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="av-done"
			>{t('clamav.done')}</button
		>{/snippet}
</Modal>
