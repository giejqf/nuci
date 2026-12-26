<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Mounts a nuci-app page into its own element (see @nuci/app-sdk). -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert } from '@nuci/ui';
	import type { AppRoute } from '../apps/host.svelte';
	import { appHost, pageTitle } from '../apps/host.svelte';

	interface Props {
		route: AppRoute;
	}
	let { route }: Props = $props();
	let error = $state('');

	function mountApp(node: HTMLElement) {
		let unmount: (() => void) | void;
		let gone = false;
		Promise.resolve(route.page.mount(node, appHost.context()))
			.then((u) => {
				if (gone) u?.();
				else unmount = u;
			})
			.catch((e) => (error = String(e?.message ?? e)));
		return () => {
			gone = true;
			unmount?.();
		};
	}
</script>

<section class="mx-auto flex w-full max-w-6xl flex-col gap-5" aria-labelledby="app-title">
	<h1 id="app-title" class="text-2xl font-medium tracking-tight wrap-anywhere sm:text-3xl">
		{pageTitle(route.page)}
	</h1>
	{#if error}<Alert kind="error">{t('nav.load_failed')}: {error}</Alert>{/if}
	{#key route.page.path}
		<div class="flex min-w-0 flex-col gap-5" data-app={route.app.id} {@attach mountApp}></div>
	{/key}
</section>
