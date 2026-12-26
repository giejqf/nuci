<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The fields of one E-MailRelay instance, by what its mode uses. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		DynamicList,
		Fields,
		FileField,
		formatBytes,
		getFormContext,
		getNuciContext,
		Select,
		Tabs,
		TextField,
		toasts,
		Toggle,
		uid,
	} from '@nuci/ui';
	import { bytesBase64, emailApi, fileRoles, type FileMetadata, type FileRole } from './api';
	import {
		fields,
		hints,
		isPrivate,
		modes,
		required,
		shown,
		tabsOf,
		validate,
		type Field,
	} from './validate';

	let {
		host,
		name,
		files,
		canUpload,
		onupload,
	}: {
		host: HostContext;
		name: string;
		/** The committed files of the instance. */
		files?: Record<FileRole, FileMetadata>;
		canUpload: boolean;
		onupload: () => Promise<void>;
	} = $props();

	const uci = getNuciContext().uci;
	const get = (option: string) => uci.get('emailrelay', name, option);
	const mode = $derived(String(get('mode') ?? 'server'));
	const tabs = $derived(tabsOf(mode).map((id) => ({ id, label: t(`email.group.${id}`) })));
	const isFile = (f: Field) => fileRoles.includes(f.key as FileRole);
	let tab = $state('main');
	let uploading = $state('');

	/** Fields of the tabs that are not shown report nothing, so this does it for them. */
	const form = getFormContext();
	const missingId = uid('email-missing');
	const missing = $derived(
		fields.filter((f) => f.group !== tab && required(f, get) && !get(f.key)),
	);
	$effect(() => {
		form?.report(missingId, missing.length ? 'validate.required' : null);
		return () => form?.report(missingId, null);
	});

	/** Require TLS means nothing, and is refused, without TLS. */
	function changed(field: Field, on: boolean) {
		if (field.key.endsWith('_tls') && !on && get(`${field.key}_required`) !== undefined)
			uci.set('emailrelay', name, `${field.key}_required`, null);
	}

	async function upload(role: FileRole, chosen: File[]) {
		const file = chosen[0];
		if (!file) return;
		if (file.size < 1 || file.size > 32768) return toasts.error(t('email.file_limit'));
		uploading = role;
		try {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const { path } = await emailApi(host).upload(name, role, bytesBase64(bytes));
			uci.set('emailrelay', name, role, path);
			await onupload();
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		} finally {
			uploading = '';
		}
	}

	/** What is known about the file of a role that has not been changed here. */
	function fileState(role: FileRole): string | undefined {
		const info = files?.[role];
		const path = get(role);
		if (!info || !path || path !== uci.getBase('emailrelay', name, role)) return undefined;
		if (!info.present) return t('email.file_missing');
		if (isPrivate(role) && !info.private) return t('email.file_not_private');
		return info.size === null
			? undefined
			: t('email.file_present', { size: formatBytes(info.size) });
	}
</script>

{#if missing.length}
	<Alert kind="warning" testid="email-missing"
		>{t('email.still_needed', {
			fields: missing
				.map((f) => `${t(`email.field.${f.key}`)} (${t(`email.group.${f.group}`)})`)
				.join(', '),
		})}</Alert
	>
{/if}
<Tabs {tabs} bind:active={tab}>
	{#snippet children(id)}
		{@const here = fields.filter((f) => f.group === id && shown(f, get))}
		{@const files = here.filter((f) => isFile(f))}
		{#if id === 'advanced'}<Alert>{t('email.extra_help')}</Alert>{/if}
		<Fields>
			{#each here.filter((f) => !isFile(f)) as f (f.key)}{@render control(f)}{/each}
		</Fields>
		<!-- Of their own, so that each path has its upload beside it. -->
		{#if files.length}
			<Fields>
				{#each files as f (f.key)}{@render control(f)}{/each}
			</Fields>
		{/if}
	{/snippet}
</Tabs>

{#snippet control(f: Field)}
	{@const label = t(`email.field.${f.key}`)}
	{@const ref = `emailrelay.${name}.${f.key}`}
	{@const testid = `email-${f.key}`}
	{@const hint = hints[f.key] ? t(`email.${hints[f.key]}`) : undefined}
	{#if f.kind === 'bool'}
		<Toggle {label} uci={ref} {testid} onchange={(on) => changed(f, on)} />
	{:else if f.kind === 'mode'}
		<Select
			{label}
			uci={ref}
			options={modes.map((value) => ({ value, label: t(`email.mode_long.${value}`) }))}
			placeholder={t('email.mode_long.server')}
			{testid}
		/>
	{:else if ['ips', 'programs', 'list', 'argv'].includes(f.kind)}
		<DynamicList
			{label}
			uci={ref}
			description={hint}
			placeholder={f.placeholder}
			validate={(v) => validate(f, v)}
			{testid}
		/>
	{:else}
		{@const role = f.key as FileRole}
		<TextField
			{label}
			uci={ref}
			description={(isFile(f) ? fileState(role) : undefined) ?? hint}
			placeholder={f.placeholder}
			validate={(v) => (v === '' && required(f, get) ? 'validate.required' : validate(f, v))}
			{testid}
		/>
		{#if isFile(f) && canUpload}
			<FileField
				label={t('email.upload_label', { name: label })}
				disabled={uploading !== ''}
				onfiles={(chosen) => void upload(role, chosen)}
				testid="email-upload-{f.key}"
			/>
		{/if}
	{/if}
{/snippet}
