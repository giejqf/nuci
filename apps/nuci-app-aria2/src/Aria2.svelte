<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Aria2: download service instances (uci aria2). An instance is edited in a
	local draft: its rules span groups that are not on screen together.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Eye, EyeOff, KeyRound, Pencil, Plus, Trash2 } from '@lucide/svelte';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		Select,
		ServiceControls,
		TextField,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { aria2Api, type Report, type ReportKind, type Status } from './api';
	import {
		check,
		fields,
		groups,
		nameOk,
		on,
		overlapDirs,
		readDht,
		readHeaders,
		validate,
		writeDht,
		writeHeaders,
		type Values,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(aria2Api(host));
	const canEdit = $derived(host.uci.canWrite('aria2'));

	let status = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);

	let open = $state(false);
	let editing = $state<string | null>(null);
	let name = $state('');
	let group = $state('general');
	let reveal = $state(false);
	let dialogError = $state('');
	let scalar = $state<Record<string, string>>(Object.fromEntries(fields.map((f) => [f.key, ''])));
	let lists = $state<Record<string, string[]>>(
		Object.fromEntries(fields.filter((f) => f.kind === 'list').map((f) => [f.key, []])),
	);

	const KINDS: ReportKind[] = ['system', 'config', 'session', 'log'];
	let reportInstance = $state('');
	let reportKind = $state<ReportKind | ''>('');
	let report = $state<Report | null>(null);
	let reportError = $state('');

	const instances = $derived(uci.sections('aria2', 'aria2'));
	const rows = $derived(
		instances.map((s) => ({
			name: s['.name'],
			dir: String(s.dir ?? ''),
			enabled: on(s.enabled),
			state: status?.instances.find((i) => i.name === s['.name']),
		})),
	);
	const values = $derived<Values>({ ...scalar, ...lists });
	const shown = $derived(fields.filter((f) => f.group === group));

	$effect(() => {
		if (!instances.some((s) => s['.name'] === reportInstance))
			reportInstance = instances[0]?.['.name'] ?? '';
	});

	const message = (e: unknown) => String((e as Error).message ?? e);

	async function readReport() {
		const instance = reportInstance;
		const kind = reportKind;
		if (!instance || !kind) return;
		let data: Report | null = null;
		let problem = '';
		try {
			data = await api.report(instance, kind);
		} catch (e) {
			problem = message(e);
		}
		// Another report may have been chosen meanwhile.
		if (instance !== reportInstance || kind !== reportKind) return;
		report = data;
		reportError = problem;
	}

	function choose() {
		report = null;
		reportError = '';
		void readReport();
	}

	async function refresh() {
		try {
			status = await api.status();
			error = '';
			await readReport();
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('aria2').catch((e: unknown) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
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
		[lists.header, lists.extra_settings] = readHeaders(
			lists.header ?? [],
			readDht(scalar, lists.extra_settings ?? []),
		);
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
		const checked = writeDht(values);
		const issue = validate(name, checked);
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
		const prepared = writeHeaders(checked);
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
		const instance = status?.instances.find((s) => s.name === id);
		const hostName = location.hostname;
		return `${instance?.rpc_secure ? 'https' : 'http'}://${hostName.includes(':') ? `[${hostName.replace(/^\[|\]$/g, '')}]` : hostName}:${instance?.rpc_port ?? '6800'}/jsonrpc`;
	}
</script>

{#if !canEdit}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if loadError || error}<Alert kind="error">{loadError || error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('aria2.help')}>
	{#if status}
		<ServiceControls
			testid="aria2"
			running={status.instances.some((i) => i.running)}
			enabled={status.enabled}
			canControl={host.hasAccess('nuci-app-aria2', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.config_valid}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if !status.config_valid}
			<Alert kind="warning" testid="aria2-invalid">{t('aria2.invalid_config')}</Alert>
		{/if}
		{#if status.job.rc && status.job.log}
			<Output text={status.job.log} label={t('aria2.job_log')} />
		{/if}
		{#if status.truncated}<Alert>{t('aria2.instance_limit')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Section title={t('aria2.instances')} description={t('aria2.instances_help')}>
	{#if uci.isLoaded('aria2')}
		<DataTable
			testid="aria2-config"
			{rows}
			rowKey={(r) => r.name}
			rowTestid={() => 'aria2-instance'}
			empty={t('aria2.empty')}
			columns={[
				{ key: 'name', label: t('aria2.name') },
				{ key: 'state', label: t('aria2.state'), value: () => '' },
				{ key: 'dir', label: t('aria2.directory'), mono: true },
				{
					key: 'url',
					label: t('aria2.rpc_endpoint'),
					mono: true,
					class: 'sm:whitespace-nowrap',
					value: (r) => endpoint(r.name),
				},
				{ key: 'actions', label: t('ui.actions'), align: 'right' },
			]}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'name'}{r.name}
				{:else if c.key === 'state'}
					<Badge kind={r.state?.running ? 'success' : 'neutral'}
						>{t(
							r.state?.running
								? 'ui.service.running'
								: r.enabled
									? 'ui.service.stopped'
									: 'aria2.switched_off',
						)}</Badge
					>
				{:else if c.key === 'dir'}
					<span class="block">
						{r.dir || '—'}
						{#if r.enabled && r.state && !r.state.directory_exists}
							<span class="mt-1 block">
								<Badge kind="warning">{t('aria2.directory_missing')}</Badge>
							</span>
						{/if}
					</span>
				{:else if c.key === 'url'}
					{endpoint(r.name)}
				{:else}
					<span class="flex justify-end gap-1">
						<Button
							kind="ghost"
							size="xs"
							icon={canEdit ? Pencil : Eye}
							label={t(canEdit ? 'ui.edit_entry' : 'ui.view_entry', { name: r.name })}
							onclick={() => edit(r.name)}
							testid="aria2-edit-{r.name}"
						/>
						{#if canEdit}
							<Button
								kind="ghost-danger"
								size="xs"
								icon={Trash2}
								label={t('ui.delete_entry', { name: r.name })}
								disabled={uci.busy}
								onclick={() => uci.remove('aria2', r.name)}
								testid="aria2-remove-{r.name}"
							/>
						{/if}
					</span>
				{/if}
			{/snippet}
		</DataTable>
		{#if canEdit}
			<div>
				<Button
					icon={Plus}
					disabled={uci.busy || instances.length >= 32}
					onclick={() => edit(null)}
					testid="aria2-add">{t('aria2.add')}</Button
				>
			</div>
		{/if}
	{:else if !loadError}
		<Loading />
	{/if}
</Section>

<Section title={t('aria2.reports')} description={t('aria2.reports_help')}>
	<Fields>
		<Select
			label={t('aria2.instance')}
			bind:value={reportInstance}
			options={instances.map((s) => ({ value: s['.name'], label: s['.name'] }))}
			onchange={choose}
			testid="aria2-report-instance"
		/>
		<Select
			label={t('aria2.report_kind')}
			bind:value={reportKind}
			placeholder={t('aria2.report_choose')}
			options={KINDS.map((value) => ({ value, label: t(`aria2.report.${value}`) }))}
			onchange={choose}
			testid="aria2-report-kind"
		/>
	</Fields>
	{#if reportError}<Alert kind="error">{reportError}</Alert>{/if}
	{#if reportKind && report}
		<Output
			label={t(`aria2.report.${reportKind}`)}
			text={report.text.replaceAll('<redacted>', t('aria2.redacted'))}
			empty={t(report.exists ? 'aria2.empty_report' : 'aria2.no_report')}
			testid="aria2-report"
		/>
		{#if report.truncated}<Alert>{t('aria2.truncated')}</Alert>{/if}
	{:else if reportKind && reportInstance && !reportError}
		<Loading />
	{/if}
</Section>

<Modal
	bind:open
	title={editing ? t('ui.edit_entry', { name: editing }) : t('aria2.add')}
	testid="aria2-editor"
>
	<Fields>
		{#if !editing}
			<TextField
				label={t('aria2.name')}
				description={t('aria2.name_help')}
				bind:value={name}
				validate={(v) => (nameOk(v) ? null : 'aria2.invalid_name')}
				testid="aria2-name"
			/>
		{/if}
		<Select
			label={t('aria2.group')}
			bind:value={group}
			options={groups.map((value) => ({ value, label: t(`aria2.group.${value}`) }))}
			testid="aria2-group"
		/>
	</Fields>
	<p class="text-base-content/70 my-3 text-sm">{t(`aria2.help.${group}`)}</p>
	{#key `${editing} ${group}`}
		<Fields>
			{#each shown as f (f.key)}
				{#if f.kind === 'list'}
					<div class="nuci-wide">
						<DynamicList
							label={t(`aria2.field.${f.key}`)}
							bind:values={lists[f.key]}
							validate={check(f)}
							readonly={!canEdit}
							testid="aria2-field-{f.key}"
						/>
					</div>
				{:else if f.kind === 'enum'}
					<Select
						label={t(`aria2.field.${f.key}`)}
						bind:value={scalar[f.key]}
						placeholder={f.default
							? t('aria2.default', { value: t(`aria2.choice.${f.default}`) })
							: t('aria2.automatic')}
						options={(f.choices ?? []).map((value) => ({
							value,
							label: t(`aria2.choice.${value}`),
						}))}
						readonly={!canEdit}
						testid="aria2-field-{f.key}"
					/>
				{:else}
					<TextField
						label={t(`aria2.field.${f.key}`)}
						bind:value={scalar[f.key]}
						type={f.secret && !reveal ? 'password' : 'text'}
						placeholder={f.default}
						validate={check(f)}
						readonly={!canEdit}
						autocomplete="off"
						testid="aria2-field-{f.key}"
					/>
				{/if}
			{/each}
		</Fields>
	{/key}
	{#if canEdit && shown.some((f) => f.secret)}
		<div class="mt-3 flex flex-wrap gap-2">
			<Button
				icon={reveal ? EyeOff : Eye}
				onclick={() => (reveal = !reveal)}
				testid="aria2-reveal"
				>{t(reveal ? 'aria2.hide_credentials' : 'aria2.show_credentials')}</Button
			>
			{#if group === 'rpc'}
				<Button icon={KeyRound} onclick={generate} testid="aria2-generate"
					>{t('aria2.generate')}</Button
				>
			{/if}
		</div>
	{/if}
	{#if dialogError}
		<div class="mt-3"><Alert kind="error" testid="aria2-error">{dialogError}</Alert></div>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (open = false)} testid="aria2-cancel"
			>{t(canEdit ? 'ui.cancel' : 'ui.close')}</Button
		>
		{#if canEdit}
			<Button kind="primary" onclick={done} testid="aria2-done">{t('ui.done')}</Button>
		{/if}
	{/snippet}
</Modal>
