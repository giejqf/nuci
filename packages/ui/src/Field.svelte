<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Layout shared by form fields: label, control, description, error. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '@nuci/i18n';

	interface Props {
		id: string;
		label: string;
		description?: string;
		error?: string | null;
		/** Take the full width of a <Fields> grid. */
		wide?: boolean;
		/** Label beside a small control, for toolbars above a table or graph. */
		inline?: boolean;
		children: Snippet;
	}
	let {
		id,
		label,
		description,
		error = null,
		wide = false,
		inline = false,
		children,
	}: Props = $props();
</script>

{#if inline}
	<div class="flex min-w-0 items-center gap-2 text-sm">
		<label class="shrink-0" for={id}>{label}</label>
		{@render children()}
	</div>
{:else}
	<div class="fieldset" class:nuci-wide={wide}>
		<label class="fieldset-legend" for={id}>{label}</label>
		<div class="nuci-control">
			{@render children()}
			{#if error}
				<p class="label text-error whitespace-normal" id="{id}-error" role="alert">
					{t(error)}
				</p>
			{:else if description}
				<p class="label whitespace-normal" id="{id}-desc">{description}</p>
			{/if}
		</div>
	</div>
{/if}
