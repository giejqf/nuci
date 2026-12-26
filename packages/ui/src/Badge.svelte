<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Short state or tag. Colour repeats what the text says, never replaces it. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		kind?: 'neutral' | 'success' | 'warning' | 'error' | 'info';
		/** For identifiers: addresses, versions, process ids. */
		mono?: boolean;
		testid?: string;
		children: Snippet;
	}
	let { kind = 'neutral', mono = false, testid, children }: Props = $props();

	const KINDS = {
		neutral: 'badge-ghost',
		success: 'badge-success',
		warning: 'badge-warning',
		error: 'badge-error',
		info: 'badge-info',
	};
</script>

<span
	class="badge {KINDS[kind]} h-auto min-h-7 max-w-full py-0.5 wrap-break-word {mono
		? 'font-mono text-xs'
		: ''}"
	data-testid={testid}>{@render children()}</span
>
