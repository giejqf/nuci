<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- WAI-ARIA tabs; arrow keys move between tabs. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { uid } from './form.svelte';

	interface Tab {
		id: string;
		label: string;
	}
	interface Props {
		tabs: Tab[];
		active?: string;
		children: Snippet<[string]>;
	}
	let { tabs, active = $bindable(tabs[0]?.id ?? ''), children }: Props = $props();
	const base = uid('tabs');
	let buttons: HTMLButtonElement[] = $state([]);

	function key(e: KeyboardEvent, i: number) {
		const n = tabs.length;
		const j =
			e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : -1;
		if (j < 0) return;
		e.preventDefault();
		active = tabs[j]!.id;
		buttons[j]?.focus();
	}
</script>

<div
	role="tablist"
	class="tabs tabs-border max-sm:grid {tabs.length === 3
		? 'max-sm:grid-cols-3'
		: 'max-sm:grid-cols-2'}"
>
	{#each tabs as tab, i (tab.id)}
		<button
			bind:this={buttons[i]}
			type="button"
			role="tab"
			id="{base}-{tab.id}"
			class="tab max-sm:h-auto max-sm:min-h-10 max-sm:px-1 max-sm:text-xs max-sm:wrap-anywhere {active ===
			tab.id
				? 'tab-active'
				: 'text-base-content/70'}"
			aria-selected={active === tab.id}
			aria-controls="{base}-panel"
			tabindex={active === tab.id ? 0 : -1}
			onclick={() => (active = tab.id)}
			onkeydown={(e) => key(e, i)}
		>
			{tab.label}
		</button>
	{/each}
</div>
<div role="tabpanel" id="{base}-panel" aria-labelledby="{base}-{active}" class="min-w-0">
	{@render children(active)}
</div>
