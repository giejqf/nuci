<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	State and controls of a procd service, the same on every page: running and
	boot badges, start / stop / restart, start at boot. The buttons keep their
	places in every state, so nothing moves under the pointer. Test ids:
	<testid>-running, -boot, -start, -stop, -restart, -reload, -enable, -disable.
-->
<script lang="ts">
	import { Play, Power, PowerOff, RefreshCw, RotateCw, Square } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import type { Snippet } from 'svelte';
	import Alert from './Alert.svelte';
	import Badge from './Badge.svelte';
	import Button from './Button.svelte';
	import type { ServiceAction } from './types';

	interface Props {
		running: boolean;
		/** Starts at boot; leave out when the service has no such setting. */
		enabled?: boolean;
		installed?: boolean;
		/** The user may control the service (rpcd ACL). */
		canControl?: boolean;
		/** A job is running or the configuration is being applied. */
		busy?: boolean;
		/** Offer "Reload" as well. */
		reload?: boolean;
		/** Refuse to start or restart, e.g. because the settings are invalid. */
		blocked?: boolean;
		/** Exit code of the last job. */
		rc?: number | null;
		onaction: (action: ServiceAction) => void;
		testid: string;
		/** More badges (process id, version). */
		badges?: Snippet;
		/** More buttons. */
		children?: Snippet;
	}
	let {
		running,
		enabled,
		installed = true,
		canControl = true,
		busy = false,
		reload = false,
		blocked = false,
		rc = null,
		onaction,
		testid,
		badges,
		children,
	}: Props = $props();

	const off = $derived(busy || !installed);

	// OpenWrt's init scripts end with 0 even when the service refuses to start:
	// say so when a start asked for here has ended and nothing runs.
	let starting = $state<'asked' | 'working' | null>(null);
	let refused = $state(false);
	function act(action: ServiceAction) {
		starting = action === 'start' || action === 'restart' ? 'asked' : null;
		refused = false;
		onaction(action);
	}
	// Pages poll and pass a new object with the same values: only a change may
	// restart the timer below.
	const up = $derived(running);
	const working = $derived(busy);
	$effect(() => {
		if (working && starting === 'asked') starting = 'working';
		if (up) refused = false;
		if (working || starting !== 'working') return;
		if (up) {
			starting = null;
			return;
		}
		// The state may arrive a moment after the end of the job.
		const timer = setTimeout(() => {
			starting = null;
			refused = true;
		}, 4000);
		return () => clearTimeout(timer);
	});
</script>

{#if !installed}
	<Alert kind="warning" testid="{testid}-missing">{t('ui.service.not_installed')}</Alert>
{/if}
<div class="flex flex-wrap items-center justify-between gap-3">
	<div class="flex min-w-0 flex-wrap items-center gap-2">
		<Badge kind={running ? 'success' : 'neutral'} testid="{testid}-running"
			>{t(running ? 'ui.service.running' : 'ui.service.stopped')}</Badge
		>
		{#if enabled !== undefined}
			<Badge testid="{testid}-boot"
				>{t(enabled ? 'ui.service.boot_on' : 'ui.service.boot_off')}</Badge
			>
		{/if}
		{@render badges?.()}
		{#if busy}
			<span
				class="loading loading-spinner loading-xs"
				role="status"
				aria-label={t('ui.service.working')}
			></span>
		{/if}
	</div>
	{#if canControl}
		<div class="flex flex-wrap gap-2">
			<Button
				icon={Play}
				disabled={off || blocked || running}
				onclick={() => act('start')}
				testid="{testid}-start">{t('ui.service.start')}</Button
			>
			<Button
				icon={Square}
				disabled={off || !running}
				onclick={() => act('stop')}
				testid="{testid}-stop">{t('ui.service.stop')}</Button
			>
			<Button
				icon={RotateCw}
				disabled={off || blocked}
				onclick={() => act('restart')}
				testid="{testid}-restart">{t('ui.service.restart')}</Button
			>
			{#if reload}
				<Button
					icon={RefreshCw}
					disabled={off || blocked || !running}
					onclick={() => act('reload')}
					testid="{testid}-reload">{t('ui.service.reload')}</Button
				>
			{/if}
			{#if enabled !== undefined}
				<Button
					kind="ghost"
					icon={enabled ? PowerOff : Power}
					disabled={off}
					onclick={() => act(enabled ? 'disable' : 'enable')}
					testid="{testid}-{enabled ? 'disable' : 'enable'}"
					>{t(enabled ? 'ui.service.disable' : 'ui.service.enable')}</Button
				>
			{/if}
			{@render children?.()}
		</div>
	{/if}
</div>
{#if rc}
	<Alert kind="error" testid="{testid}-failed">{t('ui.service.failed', { code: rc })}</Alert>
{:else if refused && !running && !busy}
	<Alert kind="error" testid="{testid}-failed">{t('ui.service.not_started')}</Alert>
{/if}
