<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Table cell of a firewall rule; a rule that is switched off stands out. -->
<script lang="ts">
	import { Badge } from '@nuci/ui';
	import { uci } from '../../lib/services';
	import { enabled } from './options';

	let { option, section, text }: { option: string; section: string; text: string } = $props();
	const value = $derived(uci.get('firewall', section, option));
</script>

{#if option === 'enabled'}
	<Badge kind={value === '0' ? 'neutral' : 'success'}>{enabled(value)}</Badge>
{:else}{text}{/if}
