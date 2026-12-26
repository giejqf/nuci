<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, ApplyBar, Button, Loading, setNuciContext, Toaster } from '@nuci/ui';
	import { onMount, tick } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { appHost, pageTitle } from '../apps/host.svelte';
	import { browserAddress, configuredAddresses, handoffTarget, handoffUrl } from '../lib/handoff';
	import { probe, rpc, uci } from '../lib/services';
	import { session } from '../lib/session.svelte';
	import { router } from '../router/router.svelte';
	import { DEFAULT_PATH, routes, SETUP_PATH } from '../router/routes';
	import AppPage from './AppPage.svelte';
	import Relogin from './Relogin.svelte';
	import RouteView from './RouteView.svelte';
	import Sidebar from './Sidebar.svelte';
	import Topbar from './Topbar.svelte';

	// Address handoff (ADR-0002 §6): set while an apply moves the browser's address.
	let handoff = $state<{ host: string; url: string; reachable: boolean } | null>(null);

	async function prepare() {
		const host = browserAddress(location.hostname);
		if (!host) return {};
		let liveIface: string | null = null;
		try {
			liveIface =
				(await rpc.network.interfaces()).find((i) =>
					(i['ipv4-address'] ?? []).some((a) => a.address === host),
				)?.interface ?? null;
		} catch {
			return {};
		}
		const target = handoffTarget(host, liveIface, configuredAddresses(uci));
		if (!target) return {};
		const state = {
			host: target,
			url: handoffUrl(target, rpc.client.sid, location),
			reachable: false,
		};
		handoff = state;
		const port = location.port ? `:${location.port}` : '';
		return {
			probe: async () => {
				if (await probe()) return true;
				try {
					const r = await fetch(`${location.protocol}//${target}${port}/nuci/probe`, {
						cache: 'no-store',
						signal: AbortSignal.timeout(2000),
					});
					if (handoff)
						handoff.reachable =
							r.ok && ((await r.json()) as { ok?: boolean }).ok === true;
				} catch {
					if (handoff) handoff.reachable = false;
				}
				return false;
			},
		};
	}

	setNuciContext({
		uci,
		canWrite: (config) => session.canWriteUci(config),
		apply: { probe, timeout: 90, prepare, done: () => (handoff = null) },
	});

	let drawer = $state(false);
	const desktop = new MediaQuery('(min-width: 64rem)'); // lg:drawer-open
	let opener: HTMLButtonElement | undefined;
	function openDrawer(button: HTMLButtonElement) {
		opener = button;
		drawer = true;
	}
	async function closeDrawer() {
		if (!drawer) return;
		drawer = false;
		await tick();
		opener?.focus({ preventScroll: true });
	}
	$effect(() => {
		if (desktop.current) drawer = false;
	});

	// A router without a root password is fresh: open the setup wizard once
	// per browser session (AGENTS.md Phase 14).
	const SETUP_OFFERED = 'nuci.setup.offered';
	async function offerSetup() {
		if (!session.acl.canCall('nuci.system', 'setup_status')) return;
		try {
			if (sessionStorage.getItem(SETUP_OFFERED)) return;
			if ((await rpc.nuci.system.setupStatus()).root_password) return;
			sessionStorage.setItem(SETUP_OFFERED, '1');
		} catch {
			return;
		}
		router.navigate(SETUP_PATH);
	}

	onMount(() => {
		// Pages never see the transport; expose it on <html> for diagnostics and e2e.
		const offTransport = rpc.events.onTransportChange(
			(tr) => (document.documentElement.dataset.transport = tr),
		);
		if (!router.path) router.navigate(DEFAULT_PATH, true);
		void offerSetup();
		void uci.refreshPending().catch(() => {});
		void appHost.load();
		return offTransport;
	});

	const match = $derived(router.match(routes));
	const appRoute = $derived(
		match ? null : appHost.routes.find((r) => r.page.path === router.path),
	);
	const title = $derived(match ? t(match.route.title) : appRoute && pageTitle(appRoute.page));

	$effect(() => {
		document.title = title
			? `${title} · ${session.board?.hostname ?? t('app.name')}`
			: t('app.name');
	});
</script>

<svelte:window
	onkeydown={(event) => {
		if (drawer && event.key === 'Escape') void closeDrawer();
	}}
/>

<div class="drawer lg:drawer-open">
	<input
		type="checkbox"
		class="drawer-toggle"
		tabindex="-1"
		aria-hidden="true"
		checked={drawer}
	/>
	<div class="drawer-content flex min-h-dvh flex-col" inert={drawer}>
		<Topbar {drawer} onopen={openDrawer} />
		<main class="flex-1 p-4 lg:px-8 lg:py-8" id="main">
			{#if match}
				{#key match.route.path}
					<RouteView route={match.route} params={match.params} />
				{/key}
			{:else if appRoute}
				<AppPage route={appRoute} />
			{:else if router.path && appHost.status === 'loading'}
				<Loading />
			{:else if router.path && appHost.status === 'failed'}
				<Alert kind="error" testid="apps-failed">
					{t('nav.apps_failed')}
					{#snippet actions()}
						<Button size="sm" onclick={() => void appHost.load()}
							>{t('ui.retry')}</Button
						>
					{/snippet}
				</Alert>
			{:else if router.path}
				<div class="flex flex-col gap-3">
					<Alert kind="warning" testid="not-found">{t('nav.not_found')}</Alert>
					{#each appHost.errors as error (error)}
						<Alert kind="error">{t('nav.load_failed')}: {error}</Alert>
					{/each}
				</div>
			{/if}
		</main>
		{#if handoff}
			<div class="px-4 pb-4 lg:px-8" aria-live="polite">
				<Alert testid="handoff">
					{handoff.reachable
						? t('handoff.ready', { host: handoff.host })
						: t('handoff.waiting', { host: handoff.host })}
					{#if handoff.reachable}
						<a class="link font-medium" href={handoff.url}>{t('handoff.continue')}</a>
					{/if}
				</Alert>
			</div>
		{/if}
		<!-- The wizard applies from its own review step. -->
		{#if router.path !== SETUP_PATH}<ApplyBar />{/if}
	</div>
	<!-- The default drawer transition delays visibility and prevents immediate keyboard focus. -->
	<div id="nuci-navigation" class="drawer-side z-30" class:transition-opacity={drawer}>
		<button
			type="button"
			class="drawer-overlay lg:hidden"
			aria-label={t('ui.close')}
			tabindex="-1"
			onclick={closeDrawer}
		></button>
		<Sidebar open={drawer} onnavigate={closeDrawer} />
	</div>
</div>
<Relogin />
<Toaster avoidBottom={uci.totalChanges > 0 || uci.busy} />
