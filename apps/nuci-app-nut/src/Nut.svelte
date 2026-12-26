<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Network UPS Tools: UPS drivers and upsd, upsmon, status pages. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Alert, getNuciContext, Loading, poll, Tabs, toasts } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { nutApi, type Action, type Status, type Target } from './api';
	import Monitor from './Monitor.svelte';
	import Overview from './Overview.svelte';
	import Pages from './Pages.svelte';
	import Server from './Server.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(nutApi(host));
	const CONFIGS = ['nut_server', 'nut_monitor', 'nut_cgi'];

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	let active = $state('overview');

	const text = (e: unknown) => String((e as Error).message ?? e);
	const readonly = $derived(!CONFIGS.some((c) => host.uci.canWrite(c)));
	const services = $derived({
		canControl: host.hasAccess('nuci-app-nut', 'write'),
		busy: busy || uci.busy || !!status?.job.running,
		run,
	});

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = text(e);
		}
	}

	onMount(() => {
		host.uci.load(...CONFIGS).catch((e) => (error = text(e)));
		return poll(refresh, 3000);
	});

	async function run(target: Target, action: Action) {
		busy = true;
		try {
			await api.service(target, action);
			await refresh();
		} catch (e) {
			toasts.error(text(e));
		} finally {
			busy = false;
		}
	}
</script>

{#if readonly}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

{#if status && CONFIGS.every((c) => uci.isLoaded(c))}
	<Tabs
		bind:active
		tabs={['overview', 'server', 'monitor', 'pages'].map((id) => ({
			id,
			label: t(`nut.tab_${id}`),
		}))}
	>
		{#snippet children(tab)}
			{#if !status}
				<Loading />
			{:else if tab === 'overview'}
				<Overview {status} />
			{:else if tab === 'server'}
				<Server {status} {services} />
			{:else if tab === 'monitor'}
				<Monitor {status} {services} />
			{:else}
				<Pages {status} {services} />
			{/if}
		{/snippet}
	</Tabs>
{:else if !error}
	<Loading />
{/if}
