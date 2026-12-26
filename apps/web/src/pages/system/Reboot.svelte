<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- System → Reboot -->
<script lang="ts">
	import { Power } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { Alert, Button, errorText, Modal, Page, Section, toasts } from '@nuci/ui';
	import { rpc, uci, waitForRestart } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import RestartStatus from './RestartStatus.svelte';

	let confirm = $state(false);
	let phase = $state<'idle' | 'going-down' | 'down' | 'up' | 'timeout'>('idle');
	const canReboot = $derived(session.acl.canCall('system', 'reboot'));

	async function reboot() {
		confirm = false;
		try {
			await rpc.system.reboot();
		} catch (e) {
			toasts.error(errorText(e));
			return;
		}
		const back = await waitForRestart((p) => (phase = p));
		if (back) location.reload();
		else phase = 'timeout';
	}
</script>

<Page title={t('reboot.title')} description={t('reboot.description')} readonly={!canReboot}>
	<Section>
		{#if phase === 'idle'}
			{#if uci.totalChanges > 0}
				<Alert kind="warning">{t('reboot.unsaved', { count: uci.totalChanges })}</Alert>
			{/if}
			<div>
				<Button
					kind="primary"
					icon={Power}
					disabled={!canReboot}
					onclick={() => (confirm = true)}
					testid="reboot">{t('reboot.button')}</Button
				>
			</div>
		{:else}
			<RestartStatus {phase} testid="reboot-status" />
		{/if}
	</Section>
</Page>

<Modal bind:open={confirm} title={t('reboot.title')}>
	<p>{t('reboot.confirm')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirm = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={reboot} testid="reboot-confirm">{t('reboot.button')}</Button>
	{/snippet}
</Modal>
