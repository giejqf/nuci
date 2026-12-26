<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → LibreSpeed: speed tests of the router's own connection. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Alert, Loading, poll, Tabs, toasts } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { librespeedApi, type Config, type Entry, type Links, type Status } from './api';
	import History from './History.svelte';
	import Settings from './Settings.svelte';
	import Test from './Test.svelte';

	let { host }: { host: HostContext } = $props();
	const api = $derived(librespeedApi(host));

	let status = $state<Status | null>(null);
	let result = $state<Entry>({});
	let config = $state<Config | null>(null);
	let links = $state<Links>({});
	let error = $state('');
	let active = $state('test');

	const text = (e: unknown) => String((e as Error).message ?? e);

	async function refresh() {
		try {
			// The configuration too: an apply draws the next runs again.
			const [latest, current] = await Promise.all([api.status(), api.config()]);
			if (!status || latest.last_finished !== status.last_finished)
				[result, links] = await Promise.all([api.result(), api.links()]);
			status = latest;
			config = current;
			error = '';
		} catch (e) {
			error = text(e);
		}
	}

	onMount(() => {
		host.uci.load('librespeed').catch((e) => (error = text(e)));
		return poll(refresh, 2000);
	});

	async function run(action: () => Promise<{ error?: string }>) {
		try {
			const reply = await action();
			if (reply.error) throw new Error(reply.error);
			await refresh();
		} catch (e) {
			toasts.error(t('lspeed.action_failed', { message: text(e) }));
		}
	}
</script>

{#if !host.uci.canWrite('librespeed')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

{#if status && config}
	<Tabs
		bind:active
		tabs={['test', 'history', 'settings'].map((id) => ({ id, label: t(`lspeed.tab_${id}`) }))}
	>
		{#snippet children(tab)}
			{#if !status || !config}
				<Loading />
			{:else if tab === 'test'}
				<Test
					{status}
					{config}
					{links}
					{result}
					canRun={host.hasAccess('nuci-app-librespeed', 'write')}
					onstart={(iface) => run(() => api.start(iface))}
					onstop={() => run(api.stop)}
				/>
			{:else if tab === 'history'}
				<History {api} finished={status.last_finished} />
			{:else}
				<Settings {links} />
			{/if}
		{/snippet}
	</Tabs>
{:else if !error}
	<Loading />
{/if}
