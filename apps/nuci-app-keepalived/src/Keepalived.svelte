<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, TextField, Select, DynamicList, Modal, getNuciContext, poll } from '@nuci/ui';
	import { schema, kinds, validate, type Values } from './validate';
	import { keepalivedApi, type Status, type Action, type FileData } from './api';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(keepalivedApi(host)),
		writable = $derived(host.uci.canWrite('keepalived')),
		canRun = $derived(host.hasAccess('nuci-app-keepalived', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		kind = $state('globals'),
		open = $state(false),
		editing = $state<string | null>(null),
		values = $state<Values>({}),
		dialogError = $state('');
	let loadedName = $state(''),
		loadedKind = $state('');
	let fileKind = $state('notification'),
		fileName = $state(''),
		file = $state<FileData | null>(null),
		fileText = $state(''),
		fileError = $state('');
	const working = $derived(busy || uci.busy || !!st?.job.running),
		rows = $derived(uci.sections('keepalived', kind)),
		fields = $derived(schema[kind] ?? []);
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('keepalived').catch((e) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function snapshot() {
		try {
			await api.snapshot();
			await refresh();
		} catch (e) {
			error = String(e);
		}
	}
	function edit(id: string | null) {
		editing = id;
		const s = id ? uci.getSection('keepalived', id) : null;
		values = Object.fromEntries(
			fields.map((f) => {
				const v = s?.[f.key];
				return [
					f.key,
					f.kind === 'list'
						? Array.isArray(v)
							? [...v]
							: typeof v === 'string'
								? v.split(/\s+/).filter(Boolean)
								: []
						: f.kind === 'flag'
							? v && v !== '0'
								? '1'
								: ''
							: typeof v === 'string'
								? v
								: f.kind === 'bool'
									? '0'
									: '',
				];
			}),
		);
		dialogError = '';
		open = true;
	}
	function done() {
		if (!writable) return;
		const field = validate(kind, values);
		if (field) {
			dialogError = t('keepalived.invalid', { field: t(`keepalived.field_${field}`) });
			return;
		}
		const name = values.name;
		if (
			typeof name === 'string' &&
			uci.sections('keepalived', kind).some((s) => s['.name'] !== editing && s.name === name)
		) {
			dialogError = t('keepalived.duplicate');
			return;
		}
		for (const f of fields) {
			if (!f.ref) continue;
			const ref = values[f.key] ?? [],
				list = Array.isArray(ref) ? ref : [ref];
			if (
				list.some((v) => v && !uci.sections('keepalived', f.ref).some((s) => s.name === v))
			) {
				dialogError = t('keepalived.invalid', { field: t(`keepalived.field_${f.key}`) });
				return;
			}
		}
		const options = Object.fromEntries(Object.entries(values).filter(([, v]) => v.length > 0));
		if (!editing) {
			if (uci.sections('keepalived').length >= 256) {
				dialogError = t('keepalived.section_limit');
				return;
			}
			uci.add('keepalived', kind, kind === 'globals' ? 'globals' : undefined, options);
		} else {
			for (const f of fields) {
				const v = options[f.key] ?? null;
				if (
					JSON.stringify(uci.get('keepalived', editing, f.key) ?? null) !==
					JSON.stringify(v)
				)
					uci.set('keepalived', editing, f.key, v);
			}
		}
		open = false;
	}
	function remove(id: string) {
		const s = uci.getSection('keepalived', id);
		for (const other of uci.sections('keepalived'))
			for (const f of schema[other['.type']] ?? [])
				if (f.ref === kind && s?.name) {
					const v = other[f.key];
					if (
						(Array.isArray(v)
							? v
							: typeof v === 'string'
								? v.split(/\s+/)
								: []
						).includes(String(s.name))
					) {
						error = t('keepalived.in_use');
						return;
					}
				}
		uci.remove('keepalived', id);
	}
	async function fileLoad() {
		fileError = '';
		file = null;
		try {
			loadedKind = fileKind;
			loadedName = fileKind === 'notification' ? '' : fileName;
			file = await api.fileGet(loadedKind, loadedName);
			fileText = file.text;
		} catch (e) {
			fileError = String(e);
		}
	}
	async function fileSave() {
		if (!file || !canRun) return;
		fileError = '';
		try {
			file = await api.fileSet(loadedKind, loadedName, fileText, file.revision);
			fileText = file.text;
			host.notify('success', t('keepalived.file_saved'));
		} catch (e) {
			fileError = String(e);
		}
	}
	async function upload(event: Event) {
		const input = event.currentTarget as HTMLInputElement,
			selected = input.files?.[0];
		if (!selected) return;
		try {
			if (selected.size > 16384) throw Error(t('keepalived.file_too_large'));
			fileText = new TextDecoder('utf-8', { fatal: true }).decode(
				await selected.arrayBuffer(),
			);
			fileError = '';
		} catch (e) {
			fileError = String(e);
		} finally {
			input.value = '';
		}
	}

	function fileReset() {
		file = null;
		fileText = '';
		fileError = '';
	}
	const display = (n: number | null) =>
		n == null ? '—' : new Intl.NumberFormat(host.locale).format(n);
	const date = (n: number | null) =>
		n == null
			? '—'
			: new Intl.DateTimeFormat(host.locale, {
					dateStyle: 'short',
					timeStyle: 'medium',
				}).format(n * 1000);
</script>

<Section title={t('keepalived.nav')} description={t('keepalived.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('keepalived.read_only')}</p>{/if}
	{#if st}<p data-testid="keepalived-ready">
			<span class="badge badge-ghost"
				>{t(st.running ? 'keepalived.running' : 'keepalived.stopped')}</span
			>
			<span class="badge badge-ghost"
				>{t(st.boot ? 'keepalived.boot_on' : 'keepalived.boot_off')}</span
			>
		</p>
		<div class="flex flex-wrap gap-2 my-3">
			{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as action (action)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun ||
						working ||
						(['start', 'restart'].includes(action) &&
							(!st.enabled || st.issues.length > 0))}
					data-testid={`keepalived-${action}`}
					onclick={() => run(action as Action)}>{t(`keepalived.${action}`)}</button
				>{/each}<button
				type="button"
				class="btn btn-sm"
				disabled={!st.running || st.snapshot_job.running}
				onclick={snapshot}
				data-testid="keepalived-snapshot">{t('keepalived.snapshot')}</button
			>
		</div>
		{#if st.job.running}<p role="status">{t('keepalived.working')}</p>{:else if st.job.rc}<p
				role="alert"
				class="text-error"
			>
				{t('keepalived.job_failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.alternative}<p>{t('keepalived.alternative_active')}</p>{/if}
		{#if !st.sync_available}<p>{t('keepalived.sync_missing')}</p>{/if}
		{#each st.issues as issue, i (i)}<p role="alert" class="text-error">
				{issue.section}: {t('keepalived.invalid', {
					field: t(`keepalived.field_${issue.field}`),
				})}
			</p>{/each}
	{/if}
</Section>
<Section title={t('keepalived.runtime')} description={t('keepalived.runtime_help')}>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div class="overflow-x-auto" role="region" aria-label={t('keepalived.runtime')} tabindex="0">
		<table class="table">
			<thead
				><tr
					>{#each ['name', 'interface', 'state', 'initial', 'sent', 'received', 'transition'] as c (c)}<th
							scope="col">{t(`keepalived.column_${c}`)}</th
						>{/each}</tr
				></thead
			><tbody
				>{#each st?.instances ?? [] as row (row.name)}<tr
						data-testid={`keepalived-instance-${row.name}`}
						><th scope="row">{row.name}</th><td>{row.device}</td><td
							>{t(`keepalived.state_${row.state}`)}</td
						><td>{row.initial}</td><td>{display(row.sent)}</td><td
							>{display(row.received)}</td
						><td>{date(row.transition ?? row.event)}</td></tr
					>{:else}<tr><td colspan="7">{t('keepalived.empty')}</td></tr>{/each}</tbody
			>
		</table>
	</div>
	{#each st?.groups ?? [] as group (group.name)}<p>
			{group.name}: {t(`keepalived.state_${group.state}`)} · {date(group.event)}
		</p>{/each}
	{#if st?.snapshot_time}<p>
			{t('keepalived.snapshot_time', { time: date(st.snapshot_time) })}
		</p>{/if}
	{#if st?.truncated}<p>{t('keepalived.truncated')}</p>{/if}
</Section>
{#if uci.isLoaded('keepalived')}<Section
		title={t('keepalived.configuration')}
		description={t('keepalived.config_help')}
	>
		<Select
			label={t('keepalived.section_kind')}
			bind:value={kind}
			options={kinds.map((value) => ({ value, label: t(`keepalived.kind_${value}`) }))}
			testid="keepalived-kind"
		/>
		<button
			type="button"
			class="btn btn-sm my-3"
			disabled={!writable || working || (kind === 'globals' && rows.length > 0)}
			onclick={() => edit(null)}
			data-testid="keepalived-add">{t('keepalived.add')}</button
		>
		<table class="table">
			<thead
				><tr
					><th scope="col">{t('keepalived.column_name')}</th><th scope="col"
						>{t('keepalived.actions')}</th
					></tr
				></thead
			><tbody
				>{#each rows as row (row['.name'])}<tr
						data-testid={`keepalived-config-${row['.name']}`}
						><th scope="row">{row.name ?? row['.name']}</th><td
							><button
								type="button"
								class="btn btn-ghost btn-sm"
								disabled={working}
								onclick={() => edit(row['.name'])}
								data-testid={`keepalived-edit-${row['.name']}`}
								>{t(writable ? 'keepalived.edit' : 'keepalived.view')}</button
							><button
								type="button"
								class="btn btn-ghost btn-sm"
								disabled={!writable || working || kind === 'globals'}
								onclick={() => remove(row['.name'])}
								data-testid={`keepalived-remove-${row['.name']}`}
								>{t('keepalived.remove')}</button
							></td
						></tr
					>{:else}<tr><td colspan="2">{t('keepalived.empty')}</td></tr>{/each}</tbody
			>
		</table>
	</Section>{/if}
<Modal bind:open title={t(`keepalived.kind_${kind}`)} testid="keepalived-editor">
	{#if open}
		{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		{#each fields as f (f.key)}
			{#if f.kind === 'bool' || f.kind === 'flag'}<label
					class="label text-base-content justify-start gap-3"
					><input
						type="checkbox"
						class="checkbox"
						checked={values[f.key] === '1'}
						disabled={!writable}
						onchange={(e) =>
							(values[f.key] = e.currentTarget.checked
								? '1'
								: f.kind === 'bool'
									? '0'
									: '')}
						data-testid={`keepalived-field-${f.key}`}
					/>{t(`keepalived.field_${f.key}`)}</label
				>
			{:else if f.kind === 'list'}<DynamicList
					label={t(`keepalived.field_${f.key}`)}
					bind:values={values[f.key] as string[]}
					readonly={!writable}
				/>
			{:else if f.kind === 'enum'}<Select
					label={t(`keepalived.field_${f.key}`)}
					value={String(values[f.key] ?? '')}
					onchange={(v) => (values[f.key] = v)}
					options={['', ...(f.choices ?? [])].map((value) => ({
						value,
						label: value || t('keepalived.default'),
					}))}
					readonly={!writable}
					testid={`keepalived-field-${f.key}`}
				/>
			{:else}<TextField
					label={t(`keepalived.field_${f.key}`)}
					bind:value={values[f.key] as string}
					readonly={!writable}
					type={f.kind === 'password' ? 'password' : 'text'}
					testid={`keepalived-field-${f.key}`}
				/>{/if}
			{#if f.ref}<p class="text-sm">
					{t('keepalived.references', {
						names:
							uci
								.sections('keepalived', f.ref)
								.map((s) => String(s.name ?? s['.name']))
								.join(', ') || t('keepalived.empty'),
					})}
				</p>{/if}
		{/each}
		<div class="modal-action">
			<button
				type="button"
				class="btn"
				onclick={() => (open = false)}
				data-testid="keepalived-cancel">{t('keepalived.cancel')}</button
			><button
				type="button"
				class="btn btn-primary"
				disabled={!writable}
				onclick={done}
				data-testid="keepalived-done">{t('keepalived.done')}</button
			>
		</div>
	{/if}
</Modal>
<Section title={t('keepalived.files')} description={t('keepalived.files_help')}>
	<Select
		label={t('keepalived.file_kind')}
		bind:value={fileKind}
		onchange={fileReset}
		options={['notification', 'alternative', 'key', 'script'].map((value) => ({
			value,
			label: t(`keepalived.file_${value}`),
		}))}
		testid="keepalived-file-kind"
	/>
	{#if fileKind !== 'notification'}<TextField
			label={t('keepalived.file_name')}
			bind:value={fileName}
			testid="keepalived-file-name"
		/>{/if}
	<button
		type="button"
		class="btn btn-sm my-3"
		disabled={!canRun && fileKind !== 'notification'}
		onclick={fileLoad}
		data-testid="keepalived-file-load">{t('keepalived.file_load')}</button
	>
	{#if fileError}<p role="alert" class="text-error">{fileError}</p>{/if}
	{#if file}<p>{file.path}</p>
		<label class="block my-3"
			><span class="label text-base-content">{t('keepalived.file_upload')}</span><input
				class="file-input w-full"
				type="file"
				disabled={!canRun}
				onchange={upload}
				data-testid="keepalived-file-upload"
			/></label
		>
		<label class="block"
			><span class="label text-base-content">{t('keepalived.file_text')}</span><textarea
				class="textarea font-mono w-full"
				rows="12"
				bind:value={fileText}
				readonly={!canRun}
				data-testid="keepalived-file-text"></textarea></label
		><button
			type="button"
			class="btn btn-primary my-3"
			disabled={!canRun || fileText === file.text}
			onclick={fileSave}
			data-testid="keepalived-file-save">{t('keepalived.file_save')}</button
		>{/if}
</Section>
