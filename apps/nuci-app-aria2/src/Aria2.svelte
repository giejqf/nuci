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
	import { aria2Api, type Status, type Action, type Report, type ReportKind } from './api';
	import {
		fields,
		groups,
		validate,
		on,
		readDht,
		writeDht,
		overlapDirs,
		type Values,
	} from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(aria2Api(host));
	const canEdit = $derived(host.uci.canWrite('aria2'));
	const canRun = $derived(host.hasAccess('nuci-app-aria2', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false);
	let reveal = $state(false);
	let open = $state(false),
		editing = $state<string | null>(null),
		name = $state(''),
		group = $state('general'),
		dialogError = $state('');
	let scalar = $state<Record<string, string>>(Object.fromEntries(fields.map((f) => [f.key, ''])));
	let lists = $state<Record<string, string[]>>(
		Object.fromEntries(fields.filter((f) => f.kind === 'list').map((f) => [f.key, []])),
	);
	let reportInstance = $state(''),
		reportKind = $state<ReportKind>('system'),
		report = $state<Report | null>(null),
		reportError = $state(''),
		showReport = $state(false);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const instances = $derived(uci.sections('aria2', 'aria2'));
	const values = $derived<Values>({ ...scalar, ...lists });
	$effect(() => {
		if (!reportInstance && instances[0]) reportInstance = instances[0]['.name'];
	});
	async function readReport() {
		const instance = reportInstance,
			kind = reportKind;
		try {
			const data = await api.report(instance, kind);
			if (instance === reportInstance && kind === reportKind) {
				report = data;
				reportError = '';
			}
		} catch (e) {
			if (instance === reportInstance && kind === reportKind) {
				report = null;
				reportError = String((e as Error).message ?? e);
			}
		}
	}
	async function refresh() {
		try {
			st = await api.status();
			error = '';
			if (showReport) await readReport();
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(() => {
		void host.uci.load('aria2').catch((e: unknown) => (loadError = String(e)));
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
	function edit(id: string | null) {
		reveal = false;
		editing = id;
		name = id ?? '';
		group = 'general';
		const s = id ? uci.getSection('aria2', id) : null;
		scalar = Object.fromEntries(
			fields
				.filter((f) => f.kind !== 'list')
				.map((f) => {
					let v = String(s?.[f.key] ?? '');
					if (f.choices?.join(',') === '0,1' && v) v = on(v) ? '1' : '0';
					return [f.key, v];
				}),
		);
		lists = Object.fromEntries(
			fields
				.filter((f) => f.kind === 'list')
				.map((f) => {
					const v = s?.[f.key];
					return [f.key, Array.isArray(v) ? [...v] : v ? [String(v)] : []];
				}),
		);
		lists.extra_settings = readDht(scalar, lists.extra_settings ?? []);
		if (!id) {
			scalar.enabled = '0';
			scalar.user = 'aria2';
			scalar.config_dir = '/var/etc/aria2';
			scalar.dir = '/mnt/sda1/aria2';
		}
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		const prepared = writeDht(values);
		const issue = validate(name, prepared);
		if (issue) {
			dialogError = t(
				issue.key,
				issue.field ? { field: t(`aria2.field.${issue.field}`) } : {},
			);
			if (issue.field) group = fields.find((f) => f.key === issue.field)?.group ?? group;
			return;
		}
		if (!editing && uci.getSection('aria2', name)) {
			dialogError = t('aria2.duplicate');
			return;
		}
		if (
			on(scalar.enabled) &&
			instances.some(
				(s) =>
					s['.name'] !== editing &&
					on(s.enabled) &&
					Number(s.rpc_listen_port || '6800') ===
						Number(scalar.rpc_listen_port || '6800'),
			)
		) {
			dialogError = t('aria2.duplicate_port');
			group = 'rpc';
			return;
		}
		if (
			on(scalar.enabled) &&
			instances.some(
				(s) =>
					s['.name'] !== editing &&
					on(s.enabled) &&
					overlapDirs(
						String(s.config_dir || '/var/etc/aria2'),
						scalar.config_dir || '/var/etc/aria2',
					),
			)
		) {
			dialogError = t('aria2.overlapping_config');
			group = 'general';
			return;
		}
		if (!editing && instances.length >= 32) {
			dialogError = t('aria2.instance_limit');
			return;
		}
		const next = Object.fromEntries(
			Object.entries(prepared).filter(([, v]) =>
				Array.isArray(v) ? v.length > 0 : v !== '',
			),
		);
		if (!editing) uci.add('aria2', 'aria2', name, next);
		else
			for (const f of fields) {
				const prev = uci.get('aria2', editing, f.key);
				const value = prepared[f.key];
				if (f.kind === 'list') {
					const old = Array.isArray(prev) ? prev : prev ? [prev] : [];
					const list = Array.isArray(value) ? value : [];
					if (JSON.stringify(old) !== JSON.stringify(list))
						uci.set('aria2', editing, f.key, list.length ? [...list] : null);
				} else if (String(prev ?? '') !== value)
					uci.set('aria2', editing, f.key, value ? String(value) : null);
			}
		open = false;
	}
	function generate() {
		const bytes = crypto.getRandomValues(new Uint8Array(32));
		scalar.rpc_secret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
		scalar.rpc_auth_method = 'token';
	}
	function endpoint(id: string) {
		const instance = st?.instances.find((s) => s.name === id);
		const hostName = location.hostname;
		return `${instance?.rpc_secure ? 'https' : 'http'}://${hostName.includes(':') ? `[${hostName.replace(/^\[|\]$/g, '')}]` : hostName}:${instance?.rpc_port ?? '6800'}/jsonrpc`;
	}
	async function chooseReport(kind: ReportKind) {
		reportKind = kind;
		showReport = true;
		await readReport();
	}
</script>

<Section title={t('aria2.nav')} description={t('aria2.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{loadError || error}</p>{/if}
	{#if !canEdit}<p>{t('aria2.read_only')}</p>{/if}
	{#if st}
		<dl>
			<Stat
				label={t('aria2.service')}
				value={t(st.instances.some((i) => i.running) ? 'aria2.running' : 'aria2.stopped')}
				testid="aria2-state"
			/><Stat
				label={t('aria2.boot')}
				value={t(st.enabled ? 'aria2.on' : 'aria2.off')}
				testid="aria2-boot"
			/>
		</dl>
		{#if !st.config_valid}<p role="status" class="text-warning">
				{t('aria2.invalid_config')}
			</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun || working}
					onclick={() => run(action as Action)}
					data-testid="aria2-{action}">{t(`aria2.${action}`)}</button
				>{/each}
		</div>
		{#if st.job.running}<p role="status">{t('aria2.working')}</p>{:else if st.job.rc}<p
				role="alert"
				class="text-error"
			>
				{t('aria2.failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.job.log}<pre class="max-h-40 overflow-auto text-xs">{st.job.log}</pre>{/if}
		{#if st.truncated}<p>{t('aria2.instance_limit')}</p>{/if}
	{/if}
</Section>
<Section title={t('aria2.instances')} description={t('aria2.instances_help')}>
	{#if uci.isLoaded('aria2')}<div data-testid="aria2-config">
			<button
				type="button"
				class="btn btn-sm"
				disabled={!canEdit || working}
				onclick={() => edit(null)}
				data-testid="aria2-add">{t('aria2.add')}</button
			>
			<table class="table table-sm">
				<thead
					><tr
						>{#each ['name', 'service', 'directory', 'rpc_endpoint', 'actions'] as k (k)}<th
								>{t(`aria2.${k}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each instances as s (s['.name'])}<tr data-testid="aria2-instance"
							><td>{s['.name']}</td><td
								>{t(
									st?.instances.find((i) => i.name === s['.name'])?.running
										? 'aria2.running'
										: 'aria2.stopped',
								)}</td
							><td
								>{String(
									s.dir ?? '—',
								)}{#if on(s.enabled) && st?.instances.some((i) => i.name === s['.name'] && !i.directory_exists)}<p
										class="text-warning"
									>
										{t('aria2.directory_missing')}
									</p>{/if}</td
							><td><code>{endpoint(s['.name'])}</code></td><td
								><button
									type="button"
									class="btn btn-ghost btn-xs"
									onclick={() => edit(s['.name'])}
									data-testid="aria2-edit-{s['.name']}"
									>{t(canEdit ? 'aria2.edit' : 'aria2.view')}</button
								><button
									type="button"
									class="btn btn-ghost btn-xs"
									disabled={!canEdit || working}
									onclick={() => uci.remove('aria2', s['.name'])}
									data-testid="aria2-remove-{s['.name']}"
									>{t('aria2.remove')}</button
								></td
							></tr
						>{:else}<tr><td colspan="5">{t('aria2.empty')}</td></tr>{/each}</tbody
				>
			</table>
		</div>{/if}
</Section>
<Section title={t('aria2.reports')} description={t('aria2.reports_help')}>
	<Select
		label={t('aria2.instance')}
		bind:value={reportInstance}
		options={instances.map((s) => ({ value: s['.name'], label: s['.name'] }))}
		onchange={() => {
			if (showReport) void readReport();
		}}
		testid="aria2-report-instance"
	/>
	<div class="flex flex-wrap gap-2">
		{#each ['system', 'config', 'session', 'log'] as kind (kind)}<button
				type="button"
				class="btn btn-sm"
				onclick={() => chooseReport(kind as ReportKind)}
				data-testid="aria2-report-{kind}">{t(`aria2.report.${kind}`)}</button
			>{/each}
	</div>
	{#if reportError}<p role="status">{reportError}</p>{/if}
	{#if report}{#if !report.exists}<p>{t('aria2.no_report')}</p>{:else}<pre
				class="max-h-96 overflow-auto text-xs"
				data-testid="aria2-report">{report.text.replaceAll(
					'<redacted>',
					t('aria2.redacted'),
				)}</pre>{/if}{#if report.truncated}<p>{t('aria2.truncated')}</p>{/if}{/if}
</Section>
<Modal bind:open title={t('aria2.settings')} testid="aria2-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	<TextField
		label={t('aria2.name')}
		bind:value={name}
		readonly={!canEdit || !!editing}
		description={t('aria2.name_help')}
		testid="aria2-name"
	/>
	<Select
		label={t('aria2.group')}
		bind:value={group}
		options={groups.map((value) => ({ value, label: t(`aria2.group.${value}`) }))}
		testid="aria2-group"
	/>
	<p>{t(`aria2.help.${group}`)}</p>
	{#each fields.filter((f) => f.group === group) as f (f.key)}
		{#if f.kind === 'list'}<DynamicList
				label={t(`aria2.field.${f.key}`)}
				bind:values={lists[f.key]}
				readonly={!canEdit}
				testid="aria2-field-{f.key}"
			/>
		{:else if f.kind === 'enum'}<Select
				label={t(`aria2.field.${f.key}`)}
				bind:value={scalar[f.key]}
				options={[
					{ value: '', label: t('aria2.automatic') },
					...(f.choices ?? []).map((value) => ({
						value,
						label: t(`aria2.choice.${value}`),
					})),
				]}
				readonly={!canEdit}
				testid="aria2-field-{f.key}"
			/>
		{:else}<TextField
				label={t(`aria2.field.${f.key}`)}
				bind:value={scalar[f.key]}
				type={f.secret && !reveal ? 'password' : 'text'}
				readonly={!canEdit}
				description={f.default ? t('aria2.default', { value: f.default }) : undefined}
				autocomplete="off"
				testid="aria2-field-{f.key}"
			/>{/if}
	{/each}
	{#if canEdit && (group === 'rpc' || group === 'proxy')}<button
			type="button"
			class="btn btn-sm"
			aria-pressed={reveal}
			onclick={() => (reveal = !reveal)}
			data-testid="aria2-reveal"
			>{t(reveal ? 'aria2.hide_credentials' : 'aria2.show_credentials')}</button
		>{/if}
	{#if group === 'rpc'}<button
			type="button"
			class="btn btn-sm"
			disabled={!canEdit}
			onclick={generate}
			data-testid="aria2-generate">{t('aria2.generate')}</button
		>{/if}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="aria2-cancel">{t('aria2.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="aria2-done"
			>{t('aria2.done')}</button
		>{/snippet}
</Modal>
