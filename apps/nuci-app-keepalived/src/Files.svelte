<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Files that Keepalived uses. They are saved at once, not with the uci changes. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Fields,
		FileField,
		Form,
		Section,
		Select,
		TextArea,
		TextField,
		validators,
	} from '@nuci/ui';
	import { keepalivedApi, type FileData } from './api';
	import { token } from './validate';

	let { host }: { host: HostContext } = $props();
	const api = $derived(keepalivedApi(host));
	const canEdit = $derived(host.hasAccess('nuci-app-keepalived', 'write'));
	const LIMIT = 16384;

	let kind = $state('notification');
	let name = $state('');
	let file = $state<FileData | null>(null);
	let text = $state('');
	let error = $state('');
	let busy = $state(false);
	let form = $state<{ reveal(): boolean }>();
	let chooser = $state<{ reset(): void }>();

	const message = (e: unknown) => String((e as Error).message ?? e);
	/** The notification script is the same file every time. */
	const target = $derived(kind === 'notification' ? '' : name);
	const hidden = $derived(kind === 'key' && !!file?.exists);

	function forget() {
		file = null;
		text = '';
		error = '';
	}

	async function open() {
		if (form && !form.reveal()) return;
		forget();
		busy = true;
		try {
			file = await api.fileGet(kind, target);
			text = file.text;
		} catch (e) {
			error = message(e);
		} finally {
			busy = false;
		}
	}

	async function save() {
		if (!file || !canEdit) return;
		error = '';
		busy = true;
		try {
			file = await api.fileSet(kind, target, text, file.revision);
			text = file.text;
			host.notify('success', t('keepalived.file_saved'));
		} catch (e) {
			error = message(e);
		} finally {
			busy = false;
		}
	}

	async function choose([chosen]: File[]) {
		if (!chosen) return;
		error = '';
		try {
			if (chosen.size > LIMIT) throw Error(t('keepalived.file_too_large'));
			text = new TextDecoder('utf-8', { fatal: true }).decode(await chosen.arrayBuffer());
		} catch (e) {
			error = e instanceof TypeError ? t('keepalived.file_not_text') : message(e);
		} finally {
			chooser?.reset();
		}
	}
</script>

<Section title={t('keepalived.files')} description={t('keepalived.files_help')}>
	<Form bind:this={form}>
		<Fields>
			<Select
				label={t('keepalived.file_kind')}
				description={t(`keepalived.file_help_${kind}`)}
				bind:value={kind}
				onchange={forget}
				options={['notification', 'script', 'key', 'alternative'].map((value) => ({
					value,
					label: t(`keepalived.file_${value}`),
				}))}
				testid="keepalived-file-kind"
			/>
			{#if kind !== 'notification'}
				<TextField
					label={t('keepalived.file_name')}
					bind:value={name}
					onchange={forget}
					placeholder={kind === 'alternative'
						? 'custom.conf'
						: kind === 'key'
							? 'id_ed25519'
							: 'check.sh'}
					validate={validators.all(validators.required, (v) =>
						token(v) ? null : 'keepalived.err_file_name',
					)}
					testid="keepalived-file-name"
				/>
			{/if}
		</Fields>
	</Form>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if !file}
		<div>
			<Button
				disabled={!canEdit && kind !== 'notification'}
				{busy}
				onclick={open}
				testid="keepalived-file-load">{t('keepalived.file_load')}</Button
			>
		</div>
	{:else}
		{#if hidden}<Alert>{t('keepalived.file_key_hidden')}</Alert>{/if}
		<TextArea
			label={file.path}
			rows={14}
			wrap={false}
			bind:value={text}
			readonly={!canEdit}
			testid="keepalived-file-text"
		/>
		{#if canEdit}
			<Fields>
				<FileField
					bind:this={chooser}
					label={t('keepalived.file_upload')}
					description={t('keepalived.file_upload_help')}
					onfiles={choose}
					testid="keepalived-file-upload"
				/>
			</Fields>
			<div class="flex flex-wrap gap-2">
				<Button
					kind="primary"
					disabled={text === file.text}
					{busy}
					onclick={save}
					testid="keepalived-file-save">{t('keepalived.file_save')}</Button
				>
				<Button kind="ghost" disabled={busy} onclick={forget}>{t('ui.close')}</Button>
			</div>
		{/if}
	{/if}
</Section>
