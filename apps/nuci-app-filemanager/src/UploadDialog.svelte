<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Upload into the directory that is open. Progress shows in TransferDialog. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Button, FileField, Modal, Select, toasts, Toggle } from '@nuci/ui';
	import type { filemanagerApi, Listing } from './api';
	import type { Transfer } from './transfer.svelte';
	import { join } from './validate';

	interface Props {
		open: boolean;
		api: ReturnType<typeof filemanagerApi>;
		listing: Listing;
		transfer: Transfer;
		onuploaded: () => void;
	}
	let { open = $bindable(), api, listing, transfer, onuploaded }: Props = $props();

	let files = $state<File[]>([]);
	let mode = $state('');
	let replace = $state(false);
	let picker: FileField | undefined = $state();
	const existing = $derived(
		replace ? undefined : files.find((f) => listing.entries.some((e) => e.name === f.name)),
	);

	function close() {
		open = false;
		files = [];
		replace = false;
		picker?.reset();
	}

	async function upload() {
		const directory = listing.path;
		const chosen = files;
		const [allow, permissions] = [replace, mode];
		close();
		try {
			await transfer.run(async () => {
				for (const file of chosen)
					await transfer.send(api, join(directory, file.name), file, allow, permissions);
			});
			if (transfer.cancelled) toasts.info(t('filemanager.cancelled'));
			else toasts.success(t('filemanager.complete'));
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		}
		onuploaded();
	}
</script>

<Modal
	{open}
	onclose={close}
	title={t('filemanager.upload_title')}
	testid="filemanager-upload-dialog"
>
	<div class="flex flex-col gap-3">
		<p>{t('filemanager.upload_help', { path: listing.path })}</p>
		<FileField
			bind:this={picker}
			label={t('filemanager.choose')}
			multiple
			error={existing ? t('filemanager.exists', { name: existing.name }) : null}
			onfiles={(chosen) => (files = chosen)}
			testid="filemanager-files"
		/>
		<Select
			label={t('filemanager.new_mode')}
			bind:value={mode}
			options={['', '600', '644', '755'].map((value) => ({
				value,
				label: t(`filemanager.permissions.${value || 'preserve'}`),
			}))}
			testid="filemanager-mode"
		/>
		<Toggle
			label={t('filemanager.replace')}
			bind:checked={replace}
			testid="filemanager-replace"
		/>
	</div>
	{#snippet actions()}
		<Button kind="ghost" onclick={close}>{t('ui.cancel')}</Button>
		<Button
			kind="primary"
			disabled={!files.length || !!existing}
			onclick={upload}
			testid="filemanager-upload">{t('filemanager.upload')}</Button
		>
	{/snippet}
</Modal>
