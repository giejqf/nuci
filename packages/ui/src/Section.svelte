<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { uid } from './form.svelte';

	interface Props {
		title?: string;
		description?: string;
		actions?: Snippet;
		class?: string;
		testid?: string;
		children: Snippet;
	}
	let { title, description, actions, class: klass = '', testid, children }: Props = $props();
	const headingId = uid('section');
</script>

<section
	class="card bg-base-100 border-base-300 min-w-0 border {klass}"
	aria-labelledby={title ? headingId : undefined}
	data-testid={testid}
>
	<div class="card-body gap-3 p-4 sm:p-5">
		{#if title || actions}
			<div class="flex flex-wrap items-center justify-between gap-2">
				{#if title}<h2 id={headingId} class="text-base font-semibold wrap-anywhere">
						{title}
					</h2>{/if}
				{#if actions}<div class="flex flex-wrap gap-2">{@render actions()}</div>{/if}
			</div>
		{/if}
		{#if description}<p
				class="text-base-content/70 grow-0 text-sm wrap-anywhere {title || actions
					? '-mt-2'
					: ''} {actions ? 'max-sm:mt-0' : ''}"
			>
				{description}
			</p>{/if}
		{@render children()}
	</div>
</section>
