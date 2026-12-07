<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, TextField, Toggle, Modal, getNuciContext, poll } from '@nuci/ui';
	import { ksmbdApi, type Status, type Info, type Action, type Template } from './api';
	import { shareFields, defaults, fieldOk, validate } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(ksmbdApi(host)),
		writable = $derived(host.uci.canWrite('ksmbd')),
		canRun = $derived(host.hasAccess('nuci-app-ksmbd', 'write'));
	let st = $state<Status | null>(null),
		info = $state<Info | null>(null),
		error = $state(''),
		busy = $state(false),
		open = $state(false),
		editing = $state<string | null>(null),
		values = $state<Record<string, string>>({}),
		dialogError = $state(''),
		template = $state<Template | null>(null),
		templateText = $state(''),
		templateError = $state('');
	const working = $derived(busy || uci.busy || !!st?.job.running),
		global_ = $derived(uci.sections('ksmbd', 'globals')[0]),
		shares = $derived(uci.sections('ksmbd', 'share'));
	const networks = $derived.by(() => {
		const raw = global_ ? uci.get('ksmbd', global_['.name'], 'interface') : undefined;
		return Array.isArray(raw)
			? raw
			: typeof raw === 'string'
				? raw.split(/\s+/).filter(Boolean)
				: [];
	});
	const available = $derived([...new Set([...(st?.networks ?? []), ...networks])]);
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('ksmbd').catch((e) => (error = String(e)));
		void api
			.info()
			.then((v) => (info = v))
			.catch((e) => (error = String(e)));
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
	function network(name: string, checked: boolean) {
		if (global_)
			uci.set(
				'ksmbd',
				global_['.name'],
				'interface',
				checked
					? [...networks, name].join(' ')
					: networks.filter((n) => n !== name).join(' ') || null,
			);
	}
	function edit(id: string | null) {
		editing = id;
		const s = id ? uci.getSection('ksmbd', id) : null;
		values = Object.fromEntries(
			shareFields.map(([key]) => [key, String(s?.[key] ?? defaults[key] ?? '')]),
		);
		dialogError = '';
		open = true;
	}
	function done() {
		if (!writable) return;
		const invalid = validate(values);
		if (invalid) {
			dialogError = t('ksmbd.invalid', { field: t(`ksmbd.field_${invalid}`) });
			return;
		}
		if (
			shares.some(
				(s) =>
					s['.name'] !== editing &&
					String(s.name ?? '').toLowerCase() === values.name?.toLowerCase(),
			)
		) {
			dialogError = t('ksmbd.duplicate');
			return;
		}
		if (!editing) {
			if (shares.length >= 128) {
				dialogError = t('ksmbd.share_limit');
				return;
			}
			uci.add(
				'ksmbd',
				'share',
				undefined,
				Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '')),
			);
		} else
			for (const [key] of shareFields) {
				const next = values[key] || null;
				if (uci.get('ksmbd', editing, key) !== next) uci.set('ksmbd', editing, key, next);
			}
		open = false;
	}
	async function loadTemplate() {
		try {
			template = await api.templateGet();
			templateText = template.text;
			templateError = '';
		} catch (e) {
			templateError = String(e);
		}
	}
	async function saveTemplate() {
		if (!template || !canRun) return;
		try {
			template = await api.templateSet(templateText, template.revision);
			templateText = template.text;
			templateError = '';
			host.notify('success', t('ksmbd.saved'));
		} catch (e) {
			templateError = String(e);
		}
	}
	const validator = (key: string) => (v: string) =>
		fieldOk(key, v) ? null : 'ksmbd.invalid_value';
</script>

<Section title={t('ksmbd.nav')} description={t('ksmbd.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('ksmbd.read_only')}</p>{/if}
	{#if st}<p data-testid="ksmbd-ready">
			<span class="badge badge-ghost"
				>{t(st.running ? 'ksmbd.running' : 'ksmbd.stopped')}</span
			>
			<span class="badge badge-ghost">{t(st.boot ? 'ksmbd.boot_on' : 'ksmbd.boot_off')}</span>
		</p>
		<p>{t(st.module_loaded ? 'ksmbd.module_loaded' : 'ksmbd.module_unloaded')}</p>
		<div class="flex flex-wrap gap-2 my-3">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					type="button"
					class="btn btn-sm"
					disabled={working ||
						!canRun ||
						(['start', 'restart'].includes(action) && st.errors.length > 0)}
					onclick={() => run(action as Action)}
					data-testid={`ksmbd-${action}`}>{t(`ksmbd.${action}`)}</button
				>{/each}
		</div>
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('ksmbd.job_failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.custom}<p role="status">{t('ksmbd.custom')}</p>{/if}
		{#each st.errors as issue, i (i)}<p role="alert" class="text-error">
				{issue.id}: {t('ksmbd.invalid', { field: t(`ksmbd.field_${issue.field}`) })}
			</p>{/each}
	{/if}
	{#if info}<p>
			{t('ksmbd.versions', {
				tools: info.version || '—',
				kernel: info.kernel || '—',
				module: info.module_version || '—',
			})}
		</p>{/if}
</Section>
{#if uci.isLoaded('ksmbd')}<Section title={t('ksmbd.general')} description={t('ksmbd.apply_help')}>
		{#if global_}
			<fieldset class="fieldset">
				<legend class="fieldset-legend">{t('ksmbd.interfaces')}</legend
				>{#each available as name (name)}<label
						class="label text-base-content justify-start gap-3"
						><input
							type="checkbox"
							class="checkbox"
							checked={networks.includes(name)}
							disabled={!writable || working}
							onchange={(e) => network(name, e.currentTarget.checked)}
							data-testid={`ksmbd-network-${name}`}
						/>{name}</label
					>{/each}
				<p>{t('ksmbd.interface_help')}</p>
			</fieldset>
			<TextField
				label={t('ksmbd.field_workgroup')}
				uci={`ksmbd.${global_['.name']}.workgroup`}
				placeholder="WORKGROUP"
				validate={validator('workgroup')}
				testid="ksmbd-workgroup"
			/>
			<TextField
				label={t('ksmbd.field_description')}
				uci={`ksmbd.${global_['.name']}.description`}
				validate={validator('description')}
				testid="ksmbd-description"
			/>
			<Toggle
				label={t('ksmbd.guest_ipc')}
				uci={`ksmbd.${global_['.name']}.allow_guest_ipc`}
				testid="ksmbd-guest-ipc"
			/>
			<Toggle
				label={t('ksmbd.legacy')}
				uci={`ksmbd.${global_['.name']}.allow_legacy_protocols`}
				description={t('ksmbd.legacy_help')}
				testid="ksmbd-legacy"
			/>
		{:else}<button
				type="button"
				class="btn btn-sm"
				disabled={!writable}
				onclick={() => uci.add('ksmbd', 'globals', undefined, { workgroup: 'WORKGROUP' })}
				data-testid="ksmbd-initialize">{t('ksmbd.initialize')}</button
			>{/if}
	</Section>
	<Section title={t('ksmbd.shares')} description={t('ksmbd.shares_help')}>
		<button
			type="button"
			class="btn btn-sm my-3"
			disabled={!writable || working}
			onclick={() => edit(null)}
			data-testid="ksmbd-add">{t('ksmbd.add')}</button
		>
		<p>{t('ksmbd.accounts', { users: st?.accounts.join(', ') || t('ksmbd.empty') })}</p>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="overflow-x-auto" role="region" aria-label={t('ksmbd.shares')} tabindex="0">
			<table class="table">
				<thead
					><tr
						>{#each ['name', 'path', 'access', 'actions'] as key (key)}<th scope="col"
								>{t(`ksmbd.column_${key}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each shares as row (row['.name'])}<tr
							data-testid={`ksmbd-share-${row['.name']}`}
							><th scope="row">{row.name}</th><td
								>{row.path}{#if st?.shares.find((s) => s.id === row['.name'])?.exists === false}<p
									>
										{t('ksmbd.missing')}
									</p>{/if}</td
							><td
								>{t(
									row.read_only === 'no'
										? 'ksmbd.writable'
										: 'ksmbd.readonly_share',
								)}</td
							><td
								><button
									type="button"
									class="btn btn-ghost btn-sm"
									disabled={working}
									onclick={() => edit(row['.name'])}
									data-testid={`ksmbd-edit-${row['.name']}`}
									>{t(writable ? 'ksmbd.edit' : 'ksmbd.view')}</button
								><button
									type="button"
									class="btn btn-ghost btn-sm"
									disabled={!writable || working}
									onclick={() => uci.remove('ksmbd', row['.name'])}
									data-testid={`ksmbd-remove-${row['.name']}`}
									>{t('ksmbd.remove')}</button
								></td
							></tr
						>{:else}<tr><td colspan="4">{t('ksmbd.empty')}</td></tr>{/each}</tbody
				>
			</table>
		</div>
		{#if info?.mounts.length}<details>
				<summary class="cursor-pointer">{t('ksmbd.mounts')}</summary>
				<ul>
					{#each info.mounts as mount, i (i)}<li>{mount.path} ({mount.type})</li>{/each}
				</ul>
			</details>{/if}
	</Section>{/if}
<Modal bind:open title={t('ksmbd.share_title')} testid="ksmbd-editor">
	{#if open}
		{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		{#each shareFields as [key, kind] (key)}{#if kind === 'yesno' || kind === 'bool'}<label
					class="label text-base-content justify-start gap-3"
					><input
						type="checkbox"
						class="checkbox"
						checked={values[key] === (kind === 'bool' ? '1' : 'yes')}
						disabled={!writable}
						onchange={(e) =>
							(values[key] = e.currentTarget.checked
								? kind === 'bool'
									? '1'
									: 'yes'
								: kind === 'bool'
									? '0'
									: 'no')}
						data-testid={`ksmbd-field-${key}`}
					/>{t(`ksmbd.field_${key}`)}</label
				>{:else}<TextField
					label={t(`ksmbd.field_${key}`)}
					bind:value={values[key]}
					readonly={!writable}
					testid={`ksmbd-field-${key}`}
				/>{/if}{/each}
		<div class="modal-action">
			<button
				type="button"
				class="btn"
				onclick={() => (open = false)}
				data-testid="ksmbd-cancel">{t('ksmbd.cancel')}</button
			><button
				type="button"
				class="btn btn-primary"
				disabled={!writable}
				onclick={done}
				data-testid="ksmbd-done">{t('ksmbd.done')}</button
			>
		</div>
	{/if}
</Modal>
<Section title={t('ksmbd.template')} description={t('ksmbd.template_help')}>
	<button
		type="button"
		class="btn btn-sm my-3"
		onclick={loadTemplate}
		data-testid="ksmbd-template-load">{t('ksmbd.template_load')}</button
	>
	{#if templateError}<p role="alert" class="text-error">{templateError}</p>{/if}
	{#if template}<label class="block"
			><span class="label text-base-content">{t('ksmbd.template_contents')}</span><textarea
				class="textarea font-mono w-full"
				rows="14"
				bind:value={templateText}
				readonly={!canRun}
				data-testid="ksmbd-template-text"></textarea></label
		><button
			type="button"
			class="btn btn-primary my-3"
			disabled={!canRun || templateText === template.text}
			onclick={saveTemplate}
			data-testid="ksmbd-template-save">{t('ksmbd.template_save')}</button
		>{/if}
</Section>
