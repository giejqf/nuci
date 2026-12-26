<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { GripVertical } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	let {
		width = $bindable(180),
		label,
		children,
	}: { width?: number; label: string; children: Snippet } = $props();
	let start = 0,
		initial = 0;
	function down(e: PointerEvent) {
		start = e.clientX;
		initial = width;
		if (e.currentTarget instanceof HTMLElement) e.currentTarget.setPointerCapture(e.pointerId);
	}
	function move(e: PointerEvent) {
		if (e.buttons === 1)
			width = Math.round(Math.max(80, Math.min(800, initial + e.clientX - start)));
	}
</script>

<th scope="col" style:width={`${width}px`} style:min-width={`${width}px`}>
	<div class="flex justify-between gap-2 items-center">
		{@render children()}<button
			type="button"
			class="btn btn-ghost btn-xs btn-square cursor-col-resize touch-none opacity-60"
			title={label}
			aria-label={label}
			onpointerdown={down}
			onpointermove={move}
			onkeydown={(e) => {
				if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
					e.preventDefault();
					width = Math.max(
						80,
						Math.min(800, width + (e.key === 'ArrowRight' ? 10 : -10)),
					);
				}
			}}><GripVertical size={14} aria-hidden="true" /></button
		>
	</div>
</th>
