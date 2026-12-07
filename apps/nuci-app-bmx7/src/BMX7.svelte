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
		poll,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { bmx7Api, type Status, type Action, type Report, type Cell } from './api';
	import { fields, kinds, validate, nameOk, type Kind } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(bmx7Api(host));
	const canEdit = $derived(host.uci.canWrite('bmx7')),
		canRun = $derived(host.hasAccess('nuci-app-bmx7', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false),
		log = $state<Report | null>(null);
	let open = $state(false),
		kind = $state<Kind>('bmx7'),
		editing = $state<string | null>(null),
		name = $state(''),
		dialogError = $state(''),
		monitoring = $state(false);
	let values = $state<Record<string, string>>(
		Object.fromEntries(fields.bmx7.map((f) => [f.key, ''])),
	);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const columns: Record<'interfaces' | 'links' | 'originators' | 'routes', string[]> = {
		interfaces: [
			'dev',
			'state',
			'type',
			'channel',
			'rateMax',
			'localIp',
			'globalIp',
			'rts',
			'rxBpP',
			'txBpP',
			'linkKey',
		],
		links: [
			'shortId',
			'name',
			'nbLocalIp',
			'dev',
			'rts',
			'rq',
			'tq',
			'rxRate',
			'txRate',
			'linkKey',
		],
		originators: [
			'shortId',
			'name',
			'primaryIp',
			'dev',
			'nbName',
			'metric',
			'hops',
			'lastDesc',
		],
		routes: [
			'destination',
			'destination_label',
			'next',
			'next_label',
			'cost_text',
			'hops',
			'device',
		],
	};
	const datasets = ['interfaces', 'links', 'originators', 'routes'] as const;
	const display = (v: Cell | undefined) =>
		typeof v === 'number'
			? new Intl.NumberFormat(host.locale, { maximumFractionDigits: 3 }).format(v)
			: v || '—';
	const sections = (k: Kind) =>
		uci.sections('bmx7', k).filter((s) => k !== 'bmx7' || s['.name'] === 'general');
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('bmx7').catch((e: unknown) => (loadError = String(e)));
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
	async function showLog() {
		try {
			log = await api.report();
		} catch (e) {
			error = String(e);
		}
	}
	function edit(k: Kind, id: string | null) {
		kind = k;
		editing = id;
		name = id ?? (k === 'bmx7' ? 'general' : k === 'ipVersion' ? 'routing' : '');
		const s = id ? uci.getSection('bmx7', id) : undefined;
		values = Object.fromEntries(
			fields[k].map((f) => [f.key, String(s?.[f.key] ?? (f.key === 'ipVersion' ? '6' : ''))]),
		);
		monitoring = uci.sections('bmx7', 'plugin').some((p) => p.plugin === 'bmx7_json.so');
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		if (!editing && (!nameOk(name) || uci.getSection('bmx7', name))) {
			dialogError = t('bmx7.invalid_name');
			return;
		}
		const invalid = validate(kind, values);
		if (invalid) {
			dialogError = t('bmx7.invalid', { field: t(`bmx7.field_${invalid}`) });
			return;
		}
		if (
			kind === 'dev' &&
			uci.sections('bmx7', 'dev').some((s) => s['.name'] !== editing && s.dev === values.dev)
		) {
			dialogError = t('bmx7.duplicate_device');
			return;
		}
		if (kind === 'ipVersion' && !editing && uci.sections('bmx7', 'ipVersion').length) {
			dialogError = t('bmx7.one_routing');
			return;
		}
		if (
			kind === 'bmx7' &&
			monitoring &&
			!uci.sections('bmx7', 'plugin').some((p) => p.plugin === 'bmx7_json.so')
		) {
			const id = uci.add('bmx7', 'plugin');
			uci.set('bmx7', id, 'plugin', 'bmx7_json.so');
			if (!values.jsonUpdateInterval) values.jsonUpdateInterval = '2000';
		}
		if (kind === 'bmx7' && !monitoring)
			for (const p of uci.sections('bmx7', 'plugin'))
				if (p.plugin === 'bmx7_json.so') uci.remove('bmx7', p['.name']);
		const options = Object.fromEntries(
			fields[kind].filter((f) => !!values[f.key]).map((f) => [f.key, values[f.key]!]),
		);
		if (!editing) uci.add('bmx7', kind, name, options);
		else
			for (const f of fields[kind]) {
				const v = options[f.key] ?? null;
				if (v !== (uci.get('bmx7', editing, f.key) ?? null))
					uci.set('bmx7', editing, f.key, v);
			}
		open = false;
	}
</script>

<Section title={t('bmx7.nav')} description={t('bmx7.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('bmx7.read_only')}</p>{/if}
	{#if st}
		<dl>
			<Stat
				label={t('bmx7.service')}
				value={t(st.running ? 'bmx7.running' : 'bmx7.stopped')}
				testid="mx-state"
			/><Stat
				label={t('bmx7.boot')}
				value={t(st.boot ? 'bmx7.on' : 'bmx7.off')}
				testid="mx-boot"
			/>
		</dl>
		{#if !st.config_valid}<p role="status" class="text-warning">
				{t('bmx7.invalid_config')}
			</p>{/if}
		{#if !st.available}<p role="status">{t('bmx7.no_status')}</p>{/if}
		<p>{t('bmx7.restart_help')}</p>
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}
					data-testid="mx-{a}">{t(`bmx7.${a}`)}</button
				>{/each}<button
				type="button"
				class="btn btn-sm"
				onclick={showLog}
				data-testid="mx-log">{t('bmx7.log')}</button
			>
		</div>
		{#if st.job.running}<p role="status">{t('bmx7.working')}</p>{:else if st.job.rc}<p
				role="alert"
				class="text-error"
			>
				{t('bmx7.failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.job.log}<pre class="max-h-40 overflow-auto text-xs">{st.job.log}</pre>{/if}
	{/if}
	{#if log}<pre class="max-h-64 overflow-auto text-xs" data-testid="mx-log-text">{log.text ||
				t('bmx7.empty')}</pre>
		{#if log.truncated}<p>{t('bmx7.truncated')}</p>{/if}{/if}
</Section>
<Section title={t('bmx7.node')}>
	<dl class="grid gap-3 md:grid-cols-3">
		{#each ['name', 'shortId', 'primaryIp', 'nodeKey', 'linkKeys', 'version', 'cv', 'uptime', 'cpu', 'mem', 'nbs', 'rts', 'nodes'] as key (key)}<Stat
				label={t(`bmx7.column_${key}`)}
				value={display(st?.info[key])}
				testid="mx-info-{key}"
			/>{/each}
	</dl>
	{#if st?.sampled}<p>
			{t('bmx7.updated')}: {new Date(st.sampled * 1000).toLocaleString(host.locale)}
		</p>{/if}
</Section>
{#if uci.isLoaded('bmx7')}<div data-testid="mx-config">
		{#each kinds as k (k)}<Section
				title={t(`bmx7.${k}_title`)}
				description={t(`bmx7.${k}_help`)}
			>
				<button
					type="button"
					class="btn btn-sm"
					disabled={!canEdit ||
						working ||
						(['bmx7', 'ipVersion'].includes(k) && sections(k).length > 0)}
					onclick={() => edit(k, null)}
					data-testid="mx-add-{k}">{t('bmx7.add')}</button
				>
				<div class="overflow-x-auto">
					<table class="table table-sm">
						<thead
							><tr
								><th>{t('bmx7.section')}</th><th>{t('bmx7.settings')}</th><th
									>{t('bmx7.actions')}</th
								></tr
							></thead
						><tbody>
							{#each sections(k) as s (s['.name'])}<tr data-testid="mx-row-{k}"
									><td>{s['.name']}</td><td
										>{k === 'bmx7'
											? String(s.hostname ?? t('bmx7.defaults'))
											: k === 'dev'
												? String(s.dev ?? '—')
												: k === 'unicastHna'
													? String(s.unicastHna ?? '—')
													: String(s.tableHnas ?? '70')}</td
									><td
										><button
											type="button"
											class="btn btn-ghost btn-xs"
											onclick={() => edit(k, s['.name'])}
											data-testid="mx-edit-{s['.name']}"
											>{t(canEdit ? 'bmx7.edit' : 'bmx7.view')}</button
										>{#if k !== 'bmx7'}<button
												type="button"
												class="btn btn-ghost btn-xs"
												disabled={!canEdit || working}
												onclick={() => uci.remove('bmx7', s['.name'])}
												data-testid="mx-remove-{s['.name']}"
												>{t('bmx7.remove')}</button
											>{/if}</td
									></tr
								>{:else}<tr><td colspan="3">{t('bmx7.empty')}</td></tr>{/each}
						</tbody>
					</table>
				</div>
			</Section>{/each}
	</div>{/if}
{#each datasets as dataset (dataset)}<Section title={t(`bmx7.${dataset}`)}>
		<div class="overflow-x-auto">
			<table class="table table-sm">
				<thead
					><tr
						>{#each columns[dataset] as col (col)}<th>{t(`bmx7.column_${col}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each st?.[dataset] ?? [] as row, i (i)}<tr data-testid="mx-runtime-{dataset}"
							>{#each columns[dataset] as col (col)}<td>{display(row[col])}</td
								>{/each}</tr
						>{:else}<tr><td colspan={columns[dataset].length}>{t('bmx7.empty')}</td></tr
						>{/each}</tbody
				>
			</table>
		</div>
	</Section>{/each}
{#if st?.truncated}<p>{t('bmx7.truncated')}</p>{/if}
<Modal bind:open title={t(`bmx7.${kind}_title`)} testid="mx-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	<TextField
		label={t('bmx7.section')}
		bind:value={name}
		readonly={!canEdit || !!editing || kind === 'bmx7'}
		testid="mx-name"
	/>
	{#if kind === 'bmx7'}<Toggle
			label={t('bmx7.monitoring')}
			checked={monitoring}
			onchange={(v) => (monitoring = v)}
			readonly={!canEdit}
			testid="mx-monitoring"
		/>{/if}
	{#each fields[kind] as f (f.key)}
		{#if f.kind === 'enum'}<Select
				label={t(`bmx7.field_${f.key}`)}
				bind:value={values[f.key]}
				options={(f.choices ?? []).map((v) => ({
					value: v,
					label:
						v === ''
							? t('bmx7.defaults')
							: f.key === 'linklayer'
								? t(`bmx7.layer_${v}`)
								: f.key === 'strictSignatures'
									? t(`bmx7.signatures_${v}`)
									: f.key === 'ipVersion'
										? v
										: v === '1'
											? t('bmx7.on')
											: t('bmx7.off'),
				}))}
				readonly={!canEdit}
				testid="mx-field-{f.key}"
			/>
		{:else}<TextField
				label={t(`bmx7.field_${f.key}`)}
				bind:value={values[f.key]}
				readonly={!canEdit}
				placeholder={f.def == null ? undefined : String(f.def)}
				description={f.dynamic === 0 || kind === 'ipVersion'
					? t('bmx7.restart_field')
					: undefined}
				testid="mx-field-{f.key}"
			/>{/if}
	{/each}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="mx-cancel">{t('bmx7.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="mx-done"
			>{t('bmx7.done')}</button
		>{/snippet}
</Modal>
