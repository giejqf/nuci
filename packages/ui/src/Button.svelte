<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	The one button. Small by default; inside a dialog's footer it takes the
	full control height (styles.css). `size="xs"` is for actions in table rows.
-->
<script lang="ts">
	import type { LucideProps } from '@lucide/svelte';
	import type { Component, Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	interface Props extends Omit<HTMLButtonAttributes, 'class' | 'style' | 'type' | 'title'> {
		/** primary: the page's main action; danger: destroys something now. */
		kind?: 'default' | 'primary' | 'danger' | 'ghost' | 'ghost-danger';
		size?: 'sm' | 'xs';
		icon?: Component<LucideProps>;
		/** Accessible name; required for buttons that only show an icon. */
		label?: string;
		/** Shows a spinner in place of the icon and disables the button. */
		busy?: boolean;
		type?: 'button' | 'submit';
		/** Render a link that looks like a button. */
		href?: string;
		/** Open the link in a new tab. */
		external?: boolean;
		testid?: string;
		children?: Snippet;
	}
	let {
		kind = 'default',
		size = 'sm',
		icon: Icon,
		label,
		busy = false,
		type = 'button',
		href,
		external = false,
		testid,
		disabled = false,
		onclick,
		children,
		...rest
	}: Props = $props();

	const KINDS = {
		default: '',
		primary: 'btn-primary',
		danger: 'btn-error',
		ghost: 'btn-ghost',
		'ghost-danger': 'btn-ghost enabled:text-error',
	};
	const look = $derived(
		`btn ${size === 'xs' ? 'btn-xs' : 'btn-sm'} ${KINDS[kind]} ${children ? '' : 'btn-square'}`,
	);
</script>

{#snippet content()}
	{#if busy}
		<span class="loading loading-spinner loading-xs" aria-hidden="true"></span>
	{:else if Icon}
		<Icon size={size === 'xs' ? 14 : 16} class="shrink-0" aria-hidden="true" />
	{/if}
	{@render children?.()}
{/snippet}

{#if href !== undefined}
	<a
		class={look}
		{href}
		target={external ? '_blank' : undefined}
		rel={external ? 'noopener noreferrer' : undefined}
		aria-label={label}
		title={children ? undefined : label}
		data-testid={testid}>{@render content()}</a
	>
{:else}
	<button
		{...rest}
		{type}
		class={look}
		disabled={disabled || busy}
		aria-busy={busy || undefined}
		aria-label={label}
		title={children ? undefined : label}
		data-testid={testid}
		{onclick}>{@render content()}</button
	>
{/if}
