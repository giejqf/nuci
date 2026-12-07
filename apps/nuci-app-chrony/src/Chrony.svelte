<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext, UciValue } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Stat, Modal, TextField, Select, poll } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { chronyApi, type Status, type Action, type Report } from './api';
	import { fields, kinds, singleton, sourceKinds, validate, nameOk, type Kind } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(chronyApi(host));
	const canEdit = $derived(host.uci.canWrite('chrony')),
		canRun = $derived(host.hasAccess('nuci-app-chrony', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false),
		report = $state<Report | null>(null);
	let open = $state(false),
		kind = $state<Kind>('server'),
		editing = $state<string | null>(null),
		name = $state(''),
		dialogError = $state('');
	let values = $state<Record<string, string>>(
		Object.fromEntries(fields.server.map((f) => [f.key, ''])),
	);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const scalar = (v: unknown) =>
		Array.isArray(v) ? v.join(' ') : typeof v === 'string' ? v : '';
	const number = (v: number | null | undefined, digits = 6) =>
		v == null
			? '—'
			: new Intl.NumberFormat(host.locale, { maximumFractionDigits: digits }).format(v);
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('chrony').catch((e: unknown) => (loadError = String(e)));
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
	async function showReport(k: 'config' | 'log') {
		try {
			report = await api.report(k);
		} catch (e) {
			error = String(e);
		}
	}
	function edit(k: Kind, id: string | null) {
		kind = k;
		editing = id;
		const s = id ? uci.getSection('chrony', id) : undefined;
		name =
			id ??
			(singleton(k) ? k : k === 'pool' && !uci.getSection('chrony', 'pool') ? 'pool' : '');
		// The native init emits maxsources only for the literal section name "pool".
		if (k === 'pool' && s?.maxsources && s['.anonymous'] && !uci.getSection('chrony', 'pool'))
			name = 'pool';
		values = Object.fromEntries(fields[k].map((f) => [f.key, scalar(s?.[f.key])]));
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		if (!nameOk(name) || (name !== editing && uci.getSection('chrony', name))) {
			dialogError = t('chrony.invalid_name');
			return;
		}
		const invalid = validate(kind, values, name);
		if (invalid) {
			dialogError = t('chrony.invalid', { field: t(`chrony.field_${invalid}`) });
			return;
		}
		if (
			sourceKinds.includes(kind) &&
			values.nts === '1' &&
			values.disabled !== '1' &&
			!st?.nts
		) {
			dialogError = t('chrony.nts_missing');
			return;
		}
		const original = editing ? uci.getSection('chrony', editing) : undefined;
		const options: Record<string, UciValue> = {};
		if (original)
			for (const [key, v] of Object.entries(original))
				if (!key.startsWith('.') && (typeof v === 'string' || Array.isArray(v)))
					options[key] = v;
		for (const f of fields[kind]) {
			if (values[f.key]) options[f.key] = values[f.key]!;
			else delete options[f.key];
		}
		if (!editing || name !== editing) {
			if (editing) uci.remove('chrony', editing);
			uci.add('chrony', kind, name, options);
		} else
			for (const f of fields[kind])
				if (scalar(uci.get('chrony', editing, f.key)) !== (values[f.key] ?? ''))
					uci.set('chrony', editing, f.key, values[f.key] || null);
		open = false;
	}
</script>

<Section title={t('chrony.nav')} description={t('chrony.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('chrony.read_only')}</p>{/if}
	{#if st}
		<dl class="grid gap-3 md:grid-cols-3">
			<Stat
				label={t('chrony.service')}
				value={t(st.running ? 'chrony.running' : 'chrony.stopped')}
				testid="ch-state"
			/><Stat
				label={t('chrony.boot')}
				value={t(st.boot ? 'chrony.on' : 'chrony.off')}
				testid="ch-boot"
			/><Stat label={t('chrony.nts')} value={t(st.nts ? 'chrony.on' : 'chrony.off')} />
		</dl>
		{#if st.sysntpd_running}<p role="status" class="text-warning">{t('chrony.conflict')}</p>
			<button
				type="button"
				class="btn btn-sm"
				disabled={!canRun || working}
				onclick={() => run('stop-sysntpd')}
				data-testid="ch-stop-sysntpd">{t('chrony.stop_sysntpd')}</button
			>{/if}
		{#if !st.config_valid}<p role="status" class="text-warning">
				{t('chrony.invalid_config')}
			</p>{/if}
		<p>{t('chrony.apply_help')}</p>
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun ||
						working ||
						(['start', 'restart'].includes(a) && st.sysntpd_running)}
					onclick={() => run(a as Action)}
					data-testid="ch-{a}">{t(`chrony.${a}`)}</button
				>{/each}
			{#each ['config', 'log'] as r (r)}<button
					type="button"
					class="btn btn-sm"
					onclick={() => showReport(r as 'config' | 'log')}
					data-testid="ch-report-{r}">{t(`chrony.report_${r}`)}</button
				>{/each}
		</div>
		{#if st.job.running}<p role="status">{t('chrony.working')}</p>{:else if st.job.rc}<p
				role="alert"
				class="text-error"
			>
				{t('chrony.failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.job.log}<pre class="max-h-40 overflow-auto text-xs">{st.job.log}</pre>{/if}
	{/if}
	{#if report}<pre class="max-h-64 overflow-auto text-xs" data-testid="ch-report">{report.text ||
				t('chrony.empty')}</pre>
		{#if report.truncated}<p>{t('chrony.truncated')}</p>{/if}{/if}
</Section>
<Section title={t('chrony.tracking')}>
	{#if st?.tracking}<dl class="grid gap-3 md:grid-cols-3" data-testid="ch-tracking">
			{#each ['reference', 'address', 'stratum', 'system_offset', 'last_offset', 'rms_offset', 'frequency', 'residual_frequency', 'skew', 'root_delay', 'root_dispersion', 'interval', 'leap'] as key (key)}{@const value =
					st.tracking[key as keyof typeof st.tracking]}<Stat
					label={t(`chrony.tracking_${key}`)}
					value={key === 'leap'
						? t(`chrony.leap_${String(value).toLowerCase().replaceAll(' ', '_')}`)
						: typeof value === 'number'
							? number(value)
							: value}
					testid="ch-track-{key}"
				/>{/each}
			<Stat
				label={t('chrony.tracking_reference_time')}
				value={new Date(st.tracking.reference_time * 1000).toLocaleString(host.locale)}
			/>
		</dl>{:else}<p>{t('chrony.no_tracking')}</p>{/if}
	{#if st?.activity.length}<dl class="grid gap-3 md:grid-cols-5">
			{#each ['online', 'offline', 'burst_online', 'burst_offline', 'unresolved'] as key, i (key)}<Stat
					label={t(`chrony.activity_${key}`)}
					value={number(st.activity[i], 0)}
				/>{/each}
		</dl>{/if}
</Section>
<Section title={t('chrony.sources')}>
	<div class="overflow-x-auto">
		<table class="table table-sm" data-testid="ch-sources">
			<thead
				><tr
					>{#each ['state', 'address', 'stratum', 'poll', 'reach', 'last_rx', 'offset', 'error'] as key (key)}<th
							>{t(`chrony.column_${key}`)}</th
						>{/each}</tr
				></thead
			><tbody
				>{#each st?.sources ?? [] as s (s.address)}<tr
						><td>{s.mode}{s.state}</td><td>{s.address}</td><td
							>{number(s.stratum, 0)}</td
						><td>{number(s.poll, 0)}</td><td>{s.reach}</td><td
							>{number(s.last_rx, 0)}</td
						><td>{number(s.offset, 9)}</td><td>{number(s.error, 9)}</td></tr
					>{:else}<tr><td colspan="8">{t('chrony.empty')}</td></tr>{/each}</tbody
			>
		</table>
	</div>
	<p>{t('chrony.source_help')}</p>
</Section>
<Section title={t('chrony.stats')}>
	<div class="overflow-x-auto">
		<table class="table table-sm" data-testid="ch-stats">
			<thead
				><tr
					>{#each ['address', 'samples', 'runs', 'span', 'frequency', 'skew', 'offset', 'stddev'] as key (key)}<th
							>{t(`chrony.column_${key}`)}</th
						>{/each}</tr
				></thead
			><tbody
				>{#each st?.stats ?? [] as s (s.address)}<tr
						><td>{s.address}</td><td>{number(s.samples, 0)}</td><td
							>{number(s.runs, 0)}</td
						><td>{number(s.span, 0)}</td><td>{number(s.frequency)}</td><td
							>{number(s.skew)}</td
						><td>{number(s.offset, 9)}</td><td>{number(s.stddev, 9)}</td></tr
					>{:else}<tr><td colspan="8">{t('chrony.empty')}</td></tr>{/each}</tbody
			>
		</table>
	</div>
	{#if st?.truncated}<p>{t('chrony.truncated')}</p>{/if}
</Section>
{#if uci.isLoaded('chrony')}<div data-testid="ch-config">
		{#each kinds as k (k)}<Section
				title={t(`chrony.${k}_title`)}
				description={t(`chrony.${k}_help`)}
			>
				<button
					type="button"
					class="btn btn-sm"
					disabled={!canEdit ||
						working ||
						(singleton(k) && uci.sections('chrony', k).length > 0)}
					onclick={() => edit(k, null)}
					data-testid="ch-add-{k}">{t('chrony.add')}</button
				>
				<div class="overflow-x-auto">
					<table class="table table-sm">
						<thead
							><tr
								><th>{t('chrony.section')}</th><th>{t('chrony.settings')}</th><th
									>{t('chrony.actions')}</th
								></tr
							></thead
						><tbody
							>{#each uci.sections('chrony', k) as s (s['.name'])}<tr
									data-testid="ch-row-{k}"
									><td>{s['.name']}</td><td
										>{scalar(
											s.hostname ??
												s.interface ??
												s.threshold ??
												s.precision ??
												s.logchange,
										) || t('chrony.defaults')}</td
									><td
										><button
											type="button"
											class="btn btn-ghost btn-xs"
											onclick={() => edit(k, s['.name'])}
											data-testid="ch-edit-{s['.name']}"
											>{t(canEdit ? 'chrony.edit' : 'chrony.view')}</button
										><button
											type="button"
											class="btn btn-ghost btn-xs"
											disabled={!canEdit || working}
											onclick={() => uci.remove('chrony', s['.name'])}
											data-testid="ch-remove-{s['.name']}"
											>{t('chrony.remove')}</button
										></td
									></tr
								>{:else}<tr><td colspan="3">{t('chrony.empty')}</td></tr
								>{/each}</tbody
						>
					</table>
				</div>
			</Section>{/each}
	</div>{/if}
<Modal bind:open title={t(`chrony.${kind}_title`)} testid="ch-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	<TextField label={t('chrony.section')} bind:value={name} readonly={!canEdit} testid="ch-name" />
	{#each fields[kind] as f (f.key)}
		{#if f.kind === 'enum'}<Select
				label={t(`chrony.field_${f.key}`)}
				bind:value={values[f.key]}
				options={(f.choices ?? []).map((v) => ({
					value: v,
					label: t(v === '' ? 'chrony.defaults' : v === '1' ? 'chrony.on' : 'chrony.off'),
				}))}
				readonly={!canEdit}
				testid="ch-field-{f.key}"
			/>
		{:else}<TextField
				label={t(`chrony.field_${f.key}`)}
				bind:value={values[f.key]}
				readonly={!canEdit}
				testid="ch-field-{f.key}"
			/>{/if}
	{/each}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="ch-cancel">{t('chrony.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="ch-done"
			>{t('chrony.done')}</button
		>{/snippet}
</Modal>
