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
		DynamicList,
		poll,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { babeldApi, type Status, type Action, type Report } from './api';
	import { fields, kinds, validate, type Kind } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(babeldApi(host));
	const canEdit = $derived(host.uci.canWrite('babeld')),
		canRun = $derived(host.hasAccess('nuci-app-babeld', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false),
		log = $state<Report | null>(null);
	let open = $state(false),
		kind = $state<Kind>('general'),
		editing = $state<string | null>(null),
		name = $state(''),
		dialogError = $state('');
	let values = $state<Record<string, string>>(
			Object.fromEntries(fields.general.map((f) => [f.key, ''])),
		),
		tables = $state<string[]>([]);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const defaults = $derived(
		!uci
			.sections('babeld', 'interface')
			.some(
				(s) =>
					s.ifname &&
					!['true', '1', 'yes', 'on', 'enabled'].includes(String(s.ignore ?? '')),
			),
	);
	const yes = (v: unknown) => ['true', '1', 'yes', 'on', 'enabled'].includes(String(v));
	const format = (v: number | null) =>
		v === null
			? '—'
			: new Intl.NumberFormat(host.locale, { maximumFractionDigits: 3 }).format(v);
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('babeld').catch((e: unknown) => (loadError = String(e)));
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
		name = id ?? '';
		const s = id ? uci.getSection('babeld', id) : null;
		values = Object.fromEntries(
			fields[k].map((f) => [
				f.key,
				f.key === 'ignore'
					? yes(s?.ignore)
						? 'true'
						: ''
					: String(s?.[f.key] ?? (k === 'filter' && f.key === 'type' ? 'in' : '')),
			]),
		);
		const list = s?.import_table;
		tables = Array.isArray(list) ? [...list] : typeof list === 'string' ? [list] : [];
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		if (!editing && (!nameOk(name) || uci.getSection('babeld', name))) {
			dialogError = t('babeld.invalid_name');
			return;
		}
		const invalid = validate(kind, values, tables);
		if (invalid) {
			dialogError = t('babeld.invalid', { field: t(`babeld.field_${invalid}`) });
			return;
		}
		const options: Record<string, string | string[]> = {};
		for (const f of fields[kind]) {
			const v = f.kind === 'tables' ? tables : (values[f.key] ?? '');
			if (Array.isArray(v) ? v.length : !!v) options[f.key] = v;
		}
		if (!editing) uci.add('babeld', kind, name, options);
		else
			for (const f of fields[kind]) {
				const v = options[f.key] ?? null;
				const old = uci.get('babeld', editing, f.key) ?? null;
				if (JSON.stringify(v) !== JSON.stringify(old)) uci.set('babeld', editing, f.key, v);
			}
		open = false;
	}
	import { nameOk } from './validate';
	function move(k: Kind, id: string, delta: number) {
		const all = uci.sections('babeld'),
			index = all.findIndex((s) => s['.name'] === id);
		let other = index + delta;
		while (other >= 0 && other < all.length && all[other]?.['.type'] !== k) other += delta;
		if (other < 0 || other >= all.length) return;
		const ids = all.map((s) => s['.name']);
		[ids[index], ids[other]] = [ids[other]!, ids[index]!];
		uci.order('babeld', ids);
	}
</script>

<Section title={t('babeld.nav')} description={t('babeld.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('babeld.read_only')}</p>{/if}
	{#if st}
		<dl>
			<Stat
				label={t('babeld.service')}
				value={t(st.running ? 'babeld.running' : 'babeld.stopped')}
				testid="bb-state"
			/><Stat
				label={t('babeld.boot')}
				value={t(st.enabled ? 'babeld.on' : 'babeld.off')}
				testid="bb-boot"
			/>
		</dl>
		{#if st.info.version}<p>{st.info.version} · {st.info.id} · {st.info.host}</p>{/if}
		{#if !st.config_valid}<p role="status" class="text-warning">
				{t('babeld.invalid_config')}
			</p>{/if}
		{#if !st.available}<p role="status">{t('babeld.unavailable')}</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}
					data-testid="bb-{a}">{t(`babeld.${a}`)}</button
				>{/each}<button
				type="button"
				class="btn btn-sm"
				onclick={showLog}
				data-testid="bb-log">{t('babeld.log')}</button
			>
		</div>
		{#if st.job.running}<p role="status">{t('babeld.working')}</p>{:else if st.job.rc}<p
				role="alert"
				class="text-error"
			>
				{t('babeld.failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.job.log}<pre class="max-h-40 overflow-auto text-xs">{st.job.log}</pre>{/if}
	{/if}
	{#if log}<pre class="max-h-64 overflow-auto text-xs" data-testid="bb-log-text">{log.text ||
				t('babeld.empty')}</pre>
		{#if log.truncated}<p>{t('babeld.truncated')}</p>{/if}{/if}
</Section>
{#if uci.isLoaded('babeld')}<div data-testid="bb-config">
		{#if defaults}<p>{t('babeld.no_interfaces')}</p>{/if}
		{#each kinds as k (k)}<Section
				title={t(`babeld.${k}_title`)}
				description={t(`babeld.${k}_help`)}
			>
				<button
					type="button"
					class="btn btn-sm"
					disabled={!canEdit || working}
					onclick={() => edit(k, null)}
					data-testid="bb-add-{k}">{t('babeld.add')}</button
				>
				<div class="overflow-x-auto">
					<table class="table table-sm">
						<thead
							><tr
								><th>{t('babeld.name')}</th><th>{t('babeld.settings')}</th><th
									>{t('babeld.actions')}</th
								></tr
							></thead
						><tbody>
							{#each uci.sections('babeld', k) as s (s['.name'])}<tr
									data-testid="bb-row-{k}"
									><td>{s['.name']}</td><td
										>{k === 'interface'
											? s.ifname || t('babeld.defaults')
											: k === 'filter'
												? `${s.type ?? ''} ${s.ip ?? ''} ${s.action ?? 'allow'}`
												: t('babeld.general_title')}{yes(s.ignore)
											? ` · ${t('babeld.off')}`
											: ''}</td
									><td>
										<button
											type="button"
											class="btn btn-ghost btn-xs"
											onclick={() => edit(k, s['.name'])}
											data-testid={k === 'general' &&
											s['.name'] ===
												uci.sections('babeld', 'general')[0]?.['.name']
												? 'bb-edit-general'
												: `bb-edit-${s['.name']}`}
											>{t(canEdit ? 'babeld.edit' : 'babeld.view')}</button
										>
										<button
											type="button"
											class="btn btn-ghost btn-xs"
											disabled={!canEdit || working}
											onclick={() => uci.remove('babeld', s['.name'])}
											data-testid="bb-remove-{s['.name']}"
											>{t('babeld.remove')}</button
										>
										{#if k === 'filter'}{#each [-1, 1] as d (d)}<button
													type="button"
													class="btn btn-ghost btn-xs"
													disabled={!canEdit || working}
													onclick={() => move(k, s['.name'], d)}
													aria-label={t(
														d < 0 ? 'babeld.up' : 'babeld.down',
													)}
													data-testid="bb-move-{s['.name']}-{d}"
													>{t(
														d < 0 ? 'babeld.up' : 'babeld.down',
													)}</button
												>{/each}{/if}
									</td></tr
								>{:else}<tr><td colspan="3">{t('babeld.empty')}</td></tr>{/each}
						</tbody>
					</table>
				</div>
			</Section>{/each}
	</div>{/if}
<Section title={t('babeld.neighbours')}>
	<div class="overflow-x-auto">
		<table class="table table-sm">
			<thead
				><tr
					>{#each ['family', 'address', 'device', 'rxcost', 'txcost', 'rtt', 'hello', 'state'] as k (k)}<th
							>{t(`babeld.${k}`)}</th
						>{/each}</tr
				></thead
			><tbody>
				{#each st?.neighbours ?? [] as r, i (`${r.family}-${r.address}-${r.device}-${i}`)}<tr
						data-testid="bb-neighbour"
						><td>{r.family}</td><td>{r.address}</td><td>{r.device}</td><td
							>{format(r.rxcost)}</td
						><td>{format(r.txcost)}</td><td>{r.rtt} ms</td><td
							>{r.hello_reach?.toString(16).padStart(4, '0') ?? '—'}</td
						><td>{t(r.up ? 'babeld.on' : 'babeld.off')}</td></tr
					>{:else}<tr><td colspan="8">{t('babeld.empty')}</td></tr>{/each}
			</tbody>
		</table>
	</div>
</Section>
<Section title={t('babeld.routes')} description={t('babeld.routes_help')}>
	<div class="overflow-x-auto">
		<table class="table table-sm">
			<thead
				><tr
					>{#each ['family', 'prefix', 'source', 'via', 'metric', 'smoothed', 'router_id', 'age', 'installed', 'feasible'] as k (k)}<th
							>{t(`babeld.${k}`)}</th
						>{/each}</tr
				></thead
			><tbody>
				{#each st?.routes ?? [] as r, i (`${r.family}-${r.address}-${r.source}-${r.via}-${i}`)}<tr
						data-testid="bb-route"
						><td>{r.family}</td><td>{r.address}</td><td>{r.source}</td><td
							>{r.nexthop || r.via}</td
						><td>{format(r.metric)}</td><td>{format(r.smoothed_metric)}</td><td
							>{r.id}</td
						><td>{format(r.age)} s</td><td
							>{t(r.installed ? 'babeld.on' : 'babeld.off')}</td
						><td>{t(r.feasible ? 'babeld.on' : 'babeld.off')}</td></tr
					>{:else}<tr><td colspan="10">{t('babeld.empty')}</td></tr>{/each}
			</tbody>
		</table>
	</div>
</Section>
<Section title={t('babeld.xroutes')}>
	<div class="overflow-x-auto">
		<table class="table table-sm">
			<thead
				><tr
					>{#each ['family', 'prefix', 'source', 'metric'] as k (k)}<th
							>{t(`babeld.${k}`)}</th
						>{/each}</tr
				></thead
			><tbody
				>{#each st?.xroutes ?? [] as r, i (`${r.family}-${r.address}-${r.source}-${i}`)}<tr
						data-testid="bb-xroute"
						><td>{r.family}</td><td>{r.address}</td><td>{r.source}</td><td
							>{format(r.metric)}</td
						></tr
					>{:else}<tr><td colspan="4">{t('babeld.empty')}</td></tr>{/each}</tbody
			>
		</table>
	</div>
	{#if st?.truncated}<p>{t('babeld.truncated')}</p>{/if}
</Section>
<Modal bind:open title={t(`babeld.${kind}_title`)} testid="bb-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	<TextField
		label={t('babeld.name')}
		bind:value={name}
		readonly={!canEdit || !!editing}
		testid="bb-name"
	/>
	{#each fields[kind] as f (f.key)}
		{#if f.kind === 'enum'}<Select
				label={t(`babeld.field_${f.key}`)}
				bind:value={values[f.key]}
				options={(f.choices ?? []).map((v) => ({
					value: v,
					label:
						v === ''
							? t('babeld.defaults')
							: v === 'true'
								? t('babeld.on')
								: v === 'false'
									? t('babeld.off')
									: v,
				}))}
				readonly={!canEdit}
				testid="bb-field-{f.key}"
			/>
		{:else if f.kind === 'tables'}<DynamicList
				label={t(`babeld.field_${f.key}`)}
				bind:values={tables}
				readonly={!canEdit}
				description={t('babeld.tables_help')}
				testid="bb-field-{f.key}"
			/>
		{:else}<TextField
				label={t(`babeld.field_${f.key}`)}
				bind:value={values[f.key]}
				readonly={!canEdit}
				description={f.key === 'action'
					? t('babeld.action_help')
					: f.key === 'export_table'
						? t('babeld.tables_help')
						: undefined}
				testid="bb-field-{f.key}"
			/>{/if}
	{/each}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="bb-cancel">{t('babeld.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="bb-done"
			>{t('babeld.done')}</button
		>{/snippet}
</Modal>
