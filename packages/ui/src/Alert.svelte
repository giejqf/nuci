<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Message in the page flow. Errors are announced at once, the rest politely. -->
<script lang="ts">
	import { CircleAlert, CircleCheck, Info, TriangleAlert } from '@lucide/svelte';
	import type { Snippet } from 'svelte';

	interface Props {
		kind?: 'info' | 'success' | 'warning' | 'error';
		testid?: string;
		/** Buttons at the end of the message. */
		actions?: Snippet;
		children: Snippet;
	}
	let { kind = 'info', testid, actions, children }: Props = $props();

	const KINDS = {
		info: { look: 'alert-info', icon: Info },
		success: { look: 'alert-success', icon: CircleCheck },
		warning: { look: 'alert-warning', icon: TriangleAlert },
		error: { look: 'alert-error', icon: CircleAlert },
	};
	const Icon = $derived(KINDS[kind].icon);
</script>

<div
	role={kind === 'error' ? 'alert' : 'status'}
	class="alert alert-soft {KINDS[kind]
		.look} flex flex-wrap items-start gap-x-3 gap-y-2 text-left text-sm"
	data-testid={testid}
>
	<Icon size={18} class="mt-px shrink-0 {actions ? 'sm:self-center' : ''}" aria-hidden="true" />
	<div class="min-w-0 flex-1 basis-32 self-center wrap-anywhere">{@render children()}</div>
	{#if actions}<div class="flex flex-wrap gap-2 self-center max-sm:basis-full max-sm:pl-7.5">
			{@render actions()}
		</div>{/if}
</div>
