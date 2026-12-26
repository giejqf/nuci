<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Progress of the running transfer or copy. Short ones finish before it opens. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Button, formatBytes, Meter, Modal } from '@nuci/ui';
	import type { Transfer } from './transfer.svelte';

	let { transfer }: { transfer: Transfer } = $props();
	let open = $state(false);

	$effect(() => {
		if (!transfer.running) {
			open = false;
			return;
		}
		const timer = setTimeout(() => (open = true), 400);
		return () => clearTimeout(timer);
	});
</script>

<Modal {open} locked title={t('filemanager.transfer')} testid="filemanager-transfer">
	<p class="mb-2 font-medium">{transfer.name}</p>
	<dl>
		<Meter
			label={t('filemanager.progress_label')}
			value={transfer.size ? transfer.done / transfer.size : null}
			text={transfer.size
				? t('filemanager.progress', {
						done: formatBytes(transfer.done),
						size: formatBytes(transfer.size),
					})
				: t('filemanager.working')}
			testid="filemanager-progress"
		/>
	</dl>
	{#snippet actions()}
		<Button kind="ghost" onclick={transfer.cancel}>{t('ui.cancel')}</Button>
	{/snippet}
</Modal>
