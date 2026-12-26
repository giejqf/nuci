<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';

	interface Props {
		label?: string;
		testid?: string;
	}
	let { label, testid }: Props = $props();
</script>

<div class="flex justify-center p-6" role="status" data-testid={testid}>
	<span class="loading loading-spinner" role="img" aria-label={label ?? t('ui.loading')}></span>
</div>
