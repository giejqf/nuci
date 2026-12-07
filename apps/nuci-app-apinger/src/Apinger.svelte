<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		getNuciContext,
		Section,
		Stat,
		Modal,
		TextField,
		Select,
		Toggle,
		LineChart,
		poll,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { apingerApi, type Status, type Action, type History } from './api';
	import { kinds, fields, validate, type Kind } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(apingerApi(host));
	const canEdit = $derived(host.uci.canWrite('apinger'));
	const canRun = $derived(host.hasAccess('nuci-app-apinger', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false);
	let open = $state(false),
		kind = $state<Kind>('interface'),
		editing = $state<string | null>(null),
		name = $state(''),
		values = $state<Record<string, string>>(
			Object.fromEntries(fields.interface.map((key) => [key, ''])),
		),
		dialogError = $state('');
	let selected = $state(''),
		span = $state('3600'),
		history = $state<History | null>(null),
		historyError = $state('');
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const interfaceNames = $derived(uci.sections('apinger', 'interface').map((s) => s['.name']));
	const alarms = $derived(
		Object.fromEntries(
			['alarm_down', 'alarm_delay', 'alarm_loss'].map((k) => [
				k,
				[k.replace('alarm_', ''), ...uci.sections('apinger', k).map((s) => s['.name'])],
			]),
		),
	);
	const rrdTargets = $derived(
		uci
			.sections('apinger', 'target')
			.filter((s) => s.rrd === '1')
			.map((s) => s['.name']),
	);
	const format = (v: number | null) =>
		v === null
			? '—'
			: new Intl.NumberFormat(host.locale, { maximumFractionDigits: 3 }).format(v);
	const bool = (v: unknown, fallback = false) =>
		v == null || v === ''
			? fallback
			: ['1', 'true', 'yes', 'on', 'enabled'].includes(String(v));
	const describe = (k: Kind, s: Record<string, unknown>) =>
		k === 'interface'
			? String(s['.name'])
			: k === 'target'
				? `${s.address ?? '—'} · ${s.interface ?? 'wan'}`
				: k === 'alarm_down'
					? `${s.time ?? '5'} s`
					: k === 'alarm_delay'
						? `${s.delay_low ?? '—'}–${s.delay_high ?? '—'} ms`
						: `${s.percent_low ?? '—'}–${s.percent_high ?? '—'} %`;
	async function fetchHistory() {
		if (!selected) return;
		const target = selected,
			window = Number(span);
		try {
			const result = await api.history(target, window);
			if (selected === target && Number(span) === window) {
				history = result;
				historyError = '';
			}
		} catch (e) {
			if (selected === target) {
				history = null;
				historyError = String((e as Error).message ?? e);
			}
		}
	}
	async function refresh() {
		try {
			st = await api.status();
			error = '';
			if (selected) await fetchHistory();
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('apinger').catch((e: unknown) => (loadError = String(e)));
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
	function edit(k: Kind, id: string | null) {
		kind = k;
		editing = id;
		name =
			id ??
			(k === 'interface'
				? (st?.interfaces.find((n) => !interfaceNames.includes(n)) ?? '')
				: '');
		const s = id ? uci.getSection('apinger', id) : null;
		values = Object.fromEntries(
			fields[k].map((f) => [
				f,
				String(
					s?.[f] ??
						(f === 'enabled'
							? '1'
							: f === 'interface'
								? (interfaceNames[0] ?? '')
								: ''),
				),
			]),
		);
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		const issue = validate(
			kind,
			name,
			values,
			kind === 'interface' ? (st?.interfaces ?? []) : interfaceNames,
			alarms,
		);
		if (issue) {
			dialogError = t(issue);
			return;
		}
		if (!editing && uci.getSection('apinger', name)) {
			dialogError = t('apinger.duplicate');
			return;
		}
		if (!editing)
			uci.add(
				'apinger',
				kind,
				name,
				Object.fromEntries(
					fields[kind].filter((k) => !!values[k]).map((k) => [k, values[k]!]),
				),
			);
		else
			for (const k of fields[kind])
				if (String(uci.get('apinger', editing, k) ?? '') !== values[k])
					uci.set('apinger', editing, k, values[k] || null);
		open = false;
	}
	function remove(k: Kind, id: string) {
		if (
			k === 'interface' &&
			uci.sections('apinger', 'target').some((s) => (s.interface ?? 'wan') === id)
		) {
			error = t('apinger.in_use');
			return;
		}
		if (k.startsWith('alarm_') && uci.sections('apinger', 'target').some((s) => s[k] === id)) {
			error = t('apinger.in_use');
			return;
		}
		uci.remove('apinger', id);
	}
	function historySelect() {
		history = null;
		historyError = '';
		void fetchHistory();
	}
</script>

<Section title={t('apinger.nav')} description={t('apinger.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('apinger.read_only')}</p>{/if}
	{#if st}
		<dl>
			<Stat
				label={t('apinger.service')}
				value={st.instances.some((s) => s.running)
					? t('apinger.running')
					: t('apinger.stopped')}
				testid="ap-state"
			/><Stat
				label={t('apinger.boot')}
				value={t(st.enabled ? 'apinger.on' : 'apinger.off')}
				testid="ap-boot"
			/>
		</dl>
		{#if !st.config_valid}<p role="status" class="text-warning">
				{t('apinger.invalid_config')}
			</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun || working}
					onclick={() => run(action as Action)}
					data-testid="ap-{action}">{t(`apinger.${action}`)}</button
				>{/each}
		</div>
		{#if st.job.running}<p role="status">{t('apinger.working')}</p>{:else if st.job.rc}<p
				role="alert"
				class="text-error"
			>
				{t('apinger.failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.job.log}<pre class="max-h-40 overflow-auto text-xs">{st.job.log}</pre>{/if}
	{/if}
</Section>
<Section title={t('apinger.overview')}>
	<div class="overflow-x-auto">
		<table class="table table-sm">
			<thead
				><tr
					>{#each ['interface', 'name', 'address', 'source', 'sent', 'received', 'latency', 'loss', 'alarms', 'updated'] as k (k)}<th
							>{t(`apinger.${k}`)}</th
						>{/each}</tr
				></thead
			><tbody
				>{#each st?.targets ?? [] as row (`${row.instance}-${row.target}`)}<tr
						data-testid="ap-status-row"
						><td>{row.instance}</td><td>{row.target}</td><td>{row.address}</td><td
							>{row.source}</td
						><td>{format(row.sent)}</td><td>{format(row.received)}</td><td
							>{format(row.latency)} ms</td
						><td>{format(row.loss)} %</td><td
							>{row.alarms.length ? row.alarms.join(', ') : t('apinger.none')}</td
						><td
							>{row.timestamp
								? new Date(row.timestamp * 1000).toLocaleString(host.locale)
								: '—'}</td
						></tr
					>{:else}<tr><td colspan="10">{t('apinger.no_status')}</td></tr>{/each}</tbody
			>
		</table>
	</div>
	{#if st?.truncated || st?.instances.some((i) => i.truncated)}<p>
			{t('apinger.truncated')}
		</p>{/if}
	{#if st?.instances.length}<ul>
			{#each st.instances as i (i.name)}<li>
					{i.name}: {t(i.running ? 'apinger.running' : 'apinger.stopped')}{!i.running &&
					i.report_exists
						? ` · ${t('apinger.stale')}`
						: ''}
				</li>{/each}
		</ul>{/if}
</Section>
{#if uci.isLoaded('apinger')}<div data-testid="ap-config">
		{#each kinds as k (k)}
			<Section
				title={t(`apinger.${k}_title`)}
				description={k === 'target' ? t('apinger.target_help') : undefined}
			>
				<button
					type="button"
					class="btn btn-sm"
					disabled={!canEdit || working}
					onclick={() => edit(k, null)}
					data-testid="ap-add-{k}">{t('apinger.add')}</button
				>
				<table class="table table-sm">
					<thead
						><tr
							><th>{t('apinger.name')}</th><th>{t('apinger.settings')}</th><th
								>{t('apinger.actions')}</th
							></tr
						></thead
					><tbody
						>{#each uci.sections('apinger', k) as s (s['.name'])}<tr
								data-testid="ap-row-{k}"
								><td>{s['.name']}</td><td>{describe(k, s)}</td><td
									><button
										type="button"
										class="btn btn-ghost btn-xs"
										onclick={() => edit(k, s['.name'])}
										data-testid="ap-edit-{s['.name']}"
										>{t(canEdit ? 'apinger.edit' : 'apinger.view')}</button
									><button
										type="button"
										class="btn btn-ghost btn-xs"
										disabled={!canEdit || working}
										onclick={() => remove(k, s['.name'])}
										data-testid="ap-remove-{s['.name']}"
										>{t('apinger.remove')}</button
									></td
								></tr
							>{:else}<tr><td colspan="3">{t('apinger.empty')}</td></tr>{/each}</tbody
					>
				</table>
			</Section>
		{/each}
	</div>{/if}
<Section title={t('apinger.history')} description={t('apinger.history_help')}>
	{#if st && !st.rrdtool}<p>{t('apinger.no_rrdtool')}</p>{/if}
	<Select
		label={t('apinger.target')}
		bind:value={selected}
		options={[
			{ value: '', label: t('apinger.choose') },
			...rrdTargets.map((value) => ({ value, label: value })),
		]}
		onchange={historySelect}
		testid="ap-history-target"
	/>
	<Select
		label={t('apinger.period')}
		bind:value={span}
		options={[300, 3600, 86400, 604800].map((value) => ({
			value: String(value),
			label: t(`apinger.period_${value}`),
		}))}
		onchange={historySelect}
		testid="ap-history-period"
	/>
	{#if historyError}<p role="status">{historyError}</p>{/if}
	{#if history}
		<p data-testid="ap-history-updated">
			{t('apinger.updated')}: {history.updated
				? new Date(history.updated * 1000).toLocaleString(host.locale)
				: '—'}
		</p>
		{#if !history.rows.some((r) => r.delay !== null || r.loss !== null)}<p>
				{t('apinger.history_empty')}
			</p>{/if}
		<LineChart
			title={t('apinger.latency')}
			times={history.rows.map((r) => r.time * 1000)}
			series={[
				{
					id: 'delay',
					label: t('apinger.latency'),
					slot: 1,
					values: history.rows.map((r) => r.delay),
				},
			]}
			windowMs={Number(span) * 1000}
			format={(v) => `${format(v)} ms`}
			testid="ap-delay-chart"
		/>
		<LineChart
			title={t('apinger.loss')}
			times={history.rows.map((r) => r.time * 1000)}
			series={[
				{
					id: 'loss',
					label: t('apinger.loss'),
					slot: 2,
					values: history.rows.map((r) => r.loss),
				},
			]}
			windowMs={Number(span) * 1000}
			yMaxAtLeast={100}
			format={(v) => `${format(v)} %`}
			testid="ap-loss-chart"
		/>
		{#if history.truncated}<p>{t('apinger.truncated')}</p>{/if}
	{/if}
</Section>
<Modal bind:open title={t(`apinger.${kind}_title`)} testid="ap-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	{#if kind === 'interface' && !editing}<Select
			label={t('apinger.interface')}
			bind:value={name}
			options={(st?.interfaces ?? [])
				.filter((n) => !interfaceNames.includes(n))
				.map((value) => ({ value, label: value }))}
			readonly={!canEdit}
			testid="ap-name"
		/>{:else}<TextField
			label={t('apinger.name')}
			bind:value={name}
			readonly={!canEdit || !!editing}
			description={t('apinger.name_help')}
			testid="ap-name"
		/>{/if}
	{#each fields[kind] as field (field)}
		{#if ['enabled', 'debug', 'rrd'].includes(field)}<Toggle
				label={t(`apinger.${field}`)}
				checked={bool(values[field], field === 'enabled')}
				onchange={(v) => (values[field] = v ? '1' : '0')}
				readonly={!canEdit}
				testid="ap-field-{field}"
			/>
		{:else if field === 'interface'}<Select
				label={t('apinger.interface')}
				bind:value={values[field]}
				options={interfaceNames.map((value) => ({ value, label: value }))}
				readonly={!canEdit}
				testid="ap-field-{field}"
			/>
		{:else if field.startsWith('alarm_')}<Select
				label={t(`apinger.${field}_title`)}
				bind:value={values[field]}
				options={[
					{ value: '', label: t('apinger.defaults') },
					...(alarms[field] ?? []).map((value) => ({ value, label: value })),
				]}
				readonly={!canEdit}
				testid="ap-field-{field}"
			/>
		{:else}<TextField
				label={t(`apinger.${field}`)}
				bind:value={values[field]}
				readonly={!canEdit}
				testid="ap-field-{field}"
			/>{/if}
	{/each}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="ap-cancel">{t('apinger.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="ap-done"
			>{t('apinger.done')}</button
		>{/snippet}
</Modal>
