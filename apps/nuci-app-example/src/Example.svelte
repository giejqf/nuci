<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	The page of the app. The host shows its title, so it starts with messages
	and cards. An app for a service would now have a <Section> with
	<ServiceControls>, like apps/nuci-app-xinetd.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Alert, getNuciContext, Loading, Tabs } from '@nuci/ui';
	import { onMount } from 'svelte';
	import Devices from './Devices.svelte';
	import Router from './Router.svelte';
	import Settings from './Settings.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	let error = $state('');
	let tab = $state('settings');

	onMount(() => {
		host.uci.load('nuci_example').catch((e) => (error = String((e as Error).message ?? e)));
	});
</script>

{#if !host.uci.canWrite('nuci_example')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

{#if uci.isLoaded('nuci_example')}
	<Tabs
		bind:active={tab}
		tabs={['settings', 'devices', 'router'].map((id) => ({
			id,
			label: t(`example.tab.${id}`),
		}))}
	>
		{#if tab === 'settings'}<Settings {host} />
		{:else if tab === 'devices'}<Devices {host} />
		{:else}<Router {host} />{/if}
	</Tabs>
{:else if !error}
	<Loading />
{/if}
