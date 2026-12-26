<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → PageKite: tunnel client state, the kite and what it publishes (uci pagekitec). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Badge,
		Fields,
		Form,
		getNuciContext,
		Loading,
		poll,
		Section,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { pagekitecApi, type RuntimeState, type Status } from './api';
	import { kitename, kitesecret, missing, wsPort } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(pagekitecApi(host));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);

	const loaded = $derived(uci.isLoaded('pagekitec'));
	const id = $derived(uci.sections('pagekitec', 'pagekitec')[0]?.['.name'] ?? 'pagekitec');
	const at = $derived(`pagekitec.${id}`);
	// The client runs on the applied settings, not on what is being edited.
	const lacking = $derived(
		loaded ? missing((key) => asString(uci.getBase('pagekitec', id, key))) : null,
	);

	const STATE_KIND: Record<RuntimeState, 'success' | 'info' | 'warning' | 'error'> = {
		startup: 'info',
		connecting: 'info',
		updating_dns: 'info',
		flying: 'success',
		problems: 'warning',
		rejected: 'error',
		no_network: 'warning',
	};

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci
			.load('pagekitec')
			.catch((e: unknown) => (loadError = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

{#if !host.uci.canWrite('pagekitec')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if loadError || error}<Alert kind="error">{loadError || error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('pagekitec.help')} testid="pagekitec-service">
	{#if st}
		<ServiceControls
			testid="pagekitec"
			running={st.running}
			enabled={st.enabled}
			installed={st.installed}
			canControl={host.hasAccess('nuci-app-pagekitec', 'write')}
			busy={busy || uci.busy || st.job.running}
			blocked={lacking !== null}
			rc={st.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if st?.runtime}
					<Badge kind={STATE_KIND[st.runtime.state]} testid="pagekitec-runtime"
						>{t(`pagekitec.state.${st.runtime.state}`)}</Badge
					>
				{/if}
			{/snippet}
		</ServiceControls>
		{#if st.installed && lacking}
			<Alert kind="warning" testid="pagekitec-incomplete">{t(`pagekitec.${lacking}`)}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded}
	<Form class="flex flex-col gap-5">
		<Section title={t('pagekitec.kite')}>
			<Fields>
				<TextField
					uci="{at}.kitename"
					label={t('pagekitec.kitename')}
					description={t('pagekitec.kitename_help')}
					placeholder="router.pagekite.me"
					validate={kitename}
					testid="pagekitec-kitename"
				/>
				<TextField
					uci="{at}.kitesecret"
					label={t('pagekitec.kitesecret')}
					description={t('pagekitec.kitesecret_help')}
					type="password"
					autocomplete="new-password"
					validate={kitesecret}
					testid="pagekitec-kitesecret"
				/>
				<Toggle
					uci="{at}.static"
					label={t('pagekitec.static')}
					description={t('pagekitec.static_help')}
					testid="pagekitec-static"
				/>
			</Fields>
		</Section>
		<Section title={t('pagekitec.published')} description={t('pagekitec.published_help')}>
			<Fields>
				<Toggle
					uci="{at}.simple_http"
					label={t('pagekitec.simple_http')}
					description={t('pagekitec.simple_http_help')}
					testid="pagekitec-simple-http"
				/>
				<Toggle
					uci="{at}.simple_ssh"
					label={t('pagekitec.simple_ssh')}
					description={t('pagekitec.simple_ssh_help')}
					testid="pagekitec-simple-ssh"
				/>
				<TextField
					uci="{at}.simple_ws"
					label={t('pagekitec.simple_ws')}
					description={t('pagekitec.simple_ws_help')}
					placeholder="8083"
					validate={wsPort}
					testid="pagekitec-simple-ws"
				/>
			</Fields>
		</Section>
	</Form>
{/if}
