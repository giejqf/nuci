<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Loads the page chunk for a route; pages without read access render a notice. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, Loading } from '@nuci/ui';
	import { session } from '../lib/session.svelte';
	import type { PageRoute } from '../router/routes';

	interface Props {
		route: PageRoute;
		params: Record<string, string>;
	}
	let { route, params }: Props = $props();
	const page = $derived(route.load());
</script>

{#if !session.canRead(route.acl)}
	<Alert kind="warning">{t('rpc.error.permission_denied')}</Alert>
{:else}
	{#await page}
		<Loading />
	{:then mod}
		<mod.default {params} />
	{:catch e}
		<Alert kind="error">{t('nav.load_failed')}: {String(e?.message ?? e)}</Alert>
	{/await}
{/if}
