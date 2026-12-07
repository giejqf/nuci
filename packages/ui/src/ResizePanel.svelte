<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	let {
		height = $bindable(400),
		min = 160,
		max = 1200,
		label,
		children,
	}: { height?: number; min?: number; max?: number; label: string; children: Snippet } = $props();
	let panel: HTMLDivElement | undefined = $state();
	function resized() {
		if (panel)
			height = Math.round(Math.max(min, Math.min(max, panel.getBoundingClientRect().height)));
	}
</script>

<div
	role="region"
	aria-label={label}
	bind:this={panel}
	class="resize-y overflow-auto border border-base-300 rounded-box"
	style:height={`${height}px`}
	style:min-height={`${min}px`}
	style:max-height={`${max}px`}
	onpointerup={resized}
>
	{@render children()}
</div>
<label class="flex gap-2 items-center my-2"
	><span>{label}</span><input
		class="range range-xs w-48"
		type="range"
		{min}
		{max}
		step="10"
		bind:value={height}
	/><output>{height}</output></label
>
