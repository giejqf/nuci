<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Where a reboot stands: going down, down, up again, or not back in time. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, Loading } from '@nuci/ui';

	interface Props {
		phase: string;
		testid?: string;
	}
	let { phase, testid }: Props = $props();
	const text = $derived(t(`reboot.phase.${phase}`));
</script>

<Alert kind={phase === 'timeout' ? 'warning' : 'info'} {testid}>{text}</Alert>
{#if phase !== 'timeout'}<Loading label={text} />{/if}
