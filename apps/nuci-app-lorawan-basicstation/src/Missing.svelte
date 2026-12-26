<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Shown in place of the fields of a section that the configuration lacks. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, Button, getNuciContext } from '@nuci/ui';

	let { type }: { type: string } = $props();
	const { uci, canWrite } = getNuciContext();
</script>

<Alert kind="warning">
	{t('bst.missing')}
	{#snippet actions()}
		{#if canWrite?.('basicstation') ?? true}
			<Button
				size="xs"
				onclick={() => uci.add('basicstation', type, type)}
				testid="bst-create-{type}">{t('bst.create')}</Button
			>
		{/if}
	{/snippet}
</Alert>
