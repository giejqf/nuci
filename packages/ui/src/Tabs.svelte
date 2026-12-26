<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	WAI-ARIA tabs; arrow keys move between tabs. In a <Form> every tab has its own
	panel that stays mounted, so an invalid field on another tab still blocks the
	form and is shown when the form reveals its errors. There, the content must go
	by the snippet's argument, {#snippet children(tab)}, not by the bound `active`.
	Elsewhere one panel stays mounted and only the argument changes, so content
	outside of {#if tab === …} keeps its state.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { getFormContext, uid } from './form.svelte';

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
	const form = getFormContext();
	let buttons: HTMLButtonElement[] = $state([]);
	const panelId = (id: string) => (form ? `${base}-${id}-panel` : `${base}-panel`);

	/** Show the panel that holds the field the form wants to focus. */
	function reveals(panel: HTMLElement, id: string) {
		const show = () => (active = id);
		panel.addEventListener('nuci-reveal', show);
		return { destroy: () => panel.removeEventListener('nuci-reveal', show) };
	}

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

<div class="flex min-w-0 flex-col gap-5">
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
				aria-controls={form || active === tab.id ? panelId(tab.id) : undefined}
				tabindex={active === tab.id ? 0 : -1}
				onclick={() => (active = tab.id)}
				onkeydown={(e) => key(e, i)}
			>
				{tab.label}
			</button>
		{/each}
	</div>
	{#if form}
		{#each tabs as tab (tab.id)}
			<div
				role="tabpanel"
				id={panelId(tab.id)}
				aria-labelledby="{base}-{tab.id}"
				class="flex min-w-0 flex-col gap-5"
				hidden={tab.id !== active}
				use:reveals={tab.id}
			>
				{@render children(tab.id)}
			</div>
		{/each}
	{:else}
		<div
			role="tabpanel"
			id={panelId(active)}
			aria-labelledby="{base}-{active}"
			class="flex min-w-0 flex-col gap-5"
		>
			{@render children(active)}
		</div>
	{/if}
</div>
