<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Upload into the directory that is open. Progress shows in TransferDialog. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Button, FileField, Modal, Select, toasts, Toggle } from '@nuci/ui';
	import type { filebrowserApi, Listing } from './api';
	import type { Transfer } from './transfer.svelte';
	import { join } from './validate';

	interface Props {
		open: boolean;
		api: ReturnType<typeof filebrowserApi>;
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
			if (transfer.cancelled) toasts.info(t('filebrowser.cancelled'));
			else toasts.success(t('filebrowser.complete'));
		} catch (e) {
			toasts.error(String((e as Error)?.message ?? e));
		}
		onuploaded();
	}
</script>

<Modal
	{open}
	onclose={close}
	title={t('filebrowser.upload_title')}
	testid="filebrowser-upload-dialog"
>
	<div class="flex flex-col gap-3">
		<p>{t('filebrowser.upload_help', { path: listing.path })}</p>
		<FileField
			bind:this={picker}
			label={t('filebrowser.choose')}
			multiple
			error={existing ? t('filebrowser.exists', { name: existing.name }) : null}
			onfiles={(chosen) => (files = chosen)}
			testid="filebrowser-files"
		/>
		<Select
			label={t('filebrowser.new_mode')}
			bind:value={mode}
			options={['', '600', '644', '755'].map((value) => ({
				value,
				label: t(`filebrowser.permissions.${value || 'preserve'}`),
			}))}
			testid="filebrowser-mode"
		/>
		<Toggle
			label={t('filebrowser.replace')}
			bind:checked={replace}
			testid="filebrowser-replace"
		/>
	</div>
	{#snippet actions()}
		<Button kind="ghost" onclick={close}>{t('ui.cancel')}</Button>
		<Button
			kind="primary"
			disabled={!files.length || !!existing}
			onclick={upload}
			testid="filebrowser-upload">{t('filebrowser.upload')}</Button
		>
	{/snippet}
</Modal>
