<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Form fields side by side where there is room (two columns from 36rem of
	the card or dialog, not of the screen). Labels, controls and hints of one
	row share their lines, so a wrapped label does not push its control down.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		/** Three columns from 56rem, for short values such as numbers. */
		columns?: 2 | 3;
		children: Snippet;
	}
	let { columns = 2, children }: Props = $props();
</script>

<div class="nuci-fields">
	<div data-columns={columns}>{@render children()}</div>
</div>
