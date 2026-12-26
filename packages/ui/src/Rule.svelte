<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A condition over several fields: the dialog cannot be confirmed while `error` is set. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import Alert from './Alert.svelte';
	import { getFormContext, uid } from './form.svelte';

	let { error, testid }: { error: string | null; testid?: string } = $props();
	const form = getFormContext();
	const id = uid('rule');
	$effect(() => {
		form?.report(id, error);
		return () => form?.report(id, null);
	});
</script>

{#if error && form?.revealed}<Alert kind="error" {testid}>{t(error)}</Alert>{/if}
