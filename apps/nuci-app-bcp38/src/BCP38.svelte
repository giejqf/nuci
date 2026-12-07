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
		Toggle,
		DynamicList,
		poll,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { bcp38Api, type Status, type Action } from './api';
	import { normalize, validate } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(bcp38Api(host));
	const canEdit = $derived(host.uci.canWrite('bcp38')),
		canRun = $derived(host.hasAccess('nuci-app-bcp38', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false),
		open = $state(false),
		dialogError = $state('');
	let values = $state<Record<string, string>>({
			enabled: '0',
			interface: '',
			detect_upstream: '1',
			priority: '',
		}),
		match = $state<string[]>([]),
		nomatch = $state<string[]>([]);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const section = $derived(uci.sections('bcp38', 'bcp38')[0]?.['.name']);
	const bool = (v: unknown) => ['1', 'true', 'yes', 'on', 'enabled'].includes(String(v));
	const format = (v: number) => new Intl.NumberFormat(host.locale).format(v);
	const list = (k: string) => {
		const v = section ? uci.get('bcp38', section, k) : undefined;
		return Array.isArray(v) ? [...v] : v ? [v] : [];
	};
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('bcp38').catch((e: unknown) => (loadError = String(e)));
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
	function edit() {
		const s = section ? uci.getSection('bcp38', section) : undefined;
		values = {
			enabled: bool(s?.enabled) ? '1' : '0',
			interface: String(s?.interface ?? ''),
			detect_upstream: String(s?.detect_upstream ?? '1'),
			priority: String(s?.priority ?? ''),
		};
		match = list('match');
		nomatch = list('nomatch');
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		const issue = validate(values, match, nomatch);
		if (issue) {
			dialogError = t(issue);
			return;
		}
		const options: Record<string, string | string[]> = {
			...values,
			match: normalize(match)!,
			nomatch: normalize(nomatch)!,
		};
		if (!section) {
			if (uci.getSection('bcp38', 'config')) {
				dialogError = t('bcp38.invalid');
				return;
			}
			uci.add(
				'bcp38',
				'bcp38',
				'config',
				Object.fromEntries(
					Object.entries(options).filter(([, v]) => (Array.isArray(v) ? v.length : !!v)),
				),
			);
		} else
			for (const [k, v] of Object.entries(options)) {
				const next = (Array.isArray(v) ? v.length : !!v) ? v : null;
				const old = uci.get('bcp38', section, k) ?? null;
				if (JSON.stringify(next) !== JSON.stringify(old))
					uci.set('bcp38', section, k, next);
			}
		open = false;
	}
</script>

<Section title={t('bcp38.nav')} description={t('bcp38.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('bcp38.read_only')}</p>{/if}
	{#if st}
		<dl>
			<Stat
				label={t('bcp38.filter')}
				value={t(st.active ? 'bcp38.active' : 'bcp38.inactive')}
				testid="bc-state"
			/><Stat
				label={t('bcp38.boot')}
				value={t(st.boot ? 'bcp38.on' : 'bcp38.off')}
				testid="bc-boot"
			/>
		</dl>
		<p>
			{t('bcp38.device')}: {st.devices.join(', ') || '—'} · {t('bcp38.priority')}: {st.priority ===
			null
				? '—'
				: format(st.priority)}
		</p>
		{#if !st.config_valid}<p role="status" class="text-warning">
				{t('bcp38.invalid_config')}
			</p>{/if}
		{#if st.sections > 1}<p role="status">{t('bcp38.first_only')}</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['reload', 'stop', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}
					data-testid="bc-{a}">{t(`bcp38.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.running}<p role="status">{t('bcp38.working')}</p>{:else if st.job.rc}<p
				role="alert"
				class="text-error"
			>
				{t('bcp38.failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.job.log}<pre class="max-h-48 overflow-auto text-xs" data-testid="bc-job-log">{st.job
					.log}</pre>{/if}
	{/if}
</Section>
{#if uci.isLoaded('bcp38')}<Section title={t('bcp38.settings')}>
		<div data-testid="bc-config">
			<p>
				{t('bcp38.configured')}: {t(
					bool(section ? uci.get('bcp38', section, 'enabled') : undefined)
						? 'bcp38.on'
						: 'bcp38.off',
				)}
			</p>
			<p>
				{t('bcp38.device')}: {String(
					section ? (uci.get('bcp38', section, 'interface') ?? '—') : '—',
				)}
			</p>
			<p>{t('bcp38.apply_help')}</p>
			<button
				type="button"
				class="btn btn-sm"
				disabled={working}
				onclick={edit}
				data-testid="bc-edit">{t(canEdit ? 'bcp38.edit' : 'bcp38.view')}</button
			>
		</div>
	</Section>{/if}
<Section title={t('bcp38.counters')} description={t('bcp38.counter_help')}>
	<table class="table table-sm">
		<thead
			><tr
				><th>{t('bcp38.rule')}</th><th>{t('bcp38.packets')}</th><th>{t('bcp38.bytes')}</th
				></tr
			></thead
		><tbody
			>{#each ['dhcp', 'outgoing', 'incoming'] as k (k)}<tr data-testid="bc-counter-{k}"
					><td>{t(`bcp38.${k}`)}</td><td
						>{format(st?.counters[k as keyof Status['counters']].packets ?? 0)}</td
					><td>{format(st?.counters[k as keyof Status['counters']].bytes ?? 0)}</td></tr
				>{/each}</tbody
		>
	</table>
</Section>
<Section title={t('bcp38.runtime_sets')} description={t('bcp38.runtime_help')}>
	<div class="grid gap-4 md:grid-cols-2">
		{#each ['match', 'nomatch'] as k (k)}<div>
				<h3 class="font-semibold">{t(`bcp38.${k}`)}</h3>
				<ul data-testid="bc-runtime-{k}">
					{#each (k === 'match' ? st?.match : st?.nomatch) ?? [] as value, i (`${value}-${i}`)}<li
						>
							{value}
						</li>{:else}<li>{t('bcp38.empty')}</li>{/each}
				</ul>
			</div>{/each}
	</div>
	{#if st?.truncated}<p>{t('bcp38.truncated')}</p>{/if}
</Section>
<Modal bind:open title={t('bcp38.settings')} testid="bc-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	<Toggle
		label={t('bcp38.enabled')}
		checked={values.enabled === '1'}
		onchange={(v) => (values.enabled = v ? '1' : '0')}
		readonly={!canEdit}
		testid="bc-enabled"
	/>
	<TextField
		label={t('bcp38.device')}
		bind:value={values.interface}
		readonly={!canEdit}
		description={t('bcp38.device_help', { devices: st?.devices_available.join(', ') || '—' })}
		testid="bc-device"
	/>
	<Toggle
		label={t('bcp38.detect_upstream')}
		checked={values.detect_upstream === '1'}
		onchange={(v) => (values.detect_upstream = v ? '1' : '0')}
		readonly={!canEdit}
		description={t('bcp38.auto_help')}
		testid="bc-detect"
	/>
	<TextField
		label={t('bcp38.priority')}
		bind:value={values.priority}
		readonly={!canEdit}
		description={t('bcp38.priority_help')}
		testid="bc-priority"
	/>
	<DynamicList
		label={t('bcp38.match')}
		bind:values={match}
		readonly={!canEdit}
		description={t('bcp38.list_help')}
		testid="bc-match"
	/>
	<DynamicList
		label={t('bcp38.nomatch')}
		bind:values={nomatch}
		readonly={!canEdit}
		description={t('bcp38.list_help')}
		testid="bc-nomatch"
	/>
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="bc-cancel">{t('bcp38.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="bc-done"
			>{t('bcp38.done')}</button
		>{/snippet}
</Modal>
