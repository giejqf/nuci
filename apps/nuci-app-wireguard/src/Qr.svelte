<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- QR code of a text, drawn as one SVG path (dark modules on a light quiet zone). -->
<script lang="ts">
	import { encode } from 'uqr';

	let { text, label }: { text: string; label: string } = $props();

	const qr = $derived(encode(text, { ecc: 'M', border: 2 }));
	const path = $derived(
		qr.data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join(''),
	);
</script>

<!-- Fixed colours: scanners need dark modules on a light ground in both themes. -->
<svg
	viewBox="0 0 {qr.size} {qr.size}"
	class="aspect-square w-64 max-w-full shrink-0 rounded"
	shape-rendering="crispEdges"
	role="img"
	aria-label={label}
	data-testid="wg-qr"
>
	<rect width={qr.size} height={qr.size} fill="#fff" />
	<path d={path} fill="#000" />
</svg>
