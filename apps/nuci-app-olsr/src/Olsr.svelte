<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → OLSR: the olsrd and olsrd6 mesh routing daemons (uci olsrd, olsrd6). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		ServiceControls,
		Tabs,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { olsrApi, type DaemonState, type Info, type Status, type Target } from './api';
	import { DAEMONS, hasMisspelledMetric, jsoninfoDefaults, wrongIpVersion } from './config';
	import General from './General.svelte';
	import Lists from './Lists.svelte';
	import Mesh from './Mesh.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(olsrApi(host));

	let status = $state<Status | null>(null);
	let info = $state<Info | null>(null);
	let error = $state('');
	let busy = $state(false);
	let tab = $state('status');
	/** The daemon that was controlled last: the job result belongs to it. */
	let last = $state<Target | null>(null);
	/** Refreshes in a row without an answer: right after a start one is normal. */
	const unanswered = $state({ olsrd: 0, olsrd6: 0 });
	let stopping = $state<Target | null>(null);

	const writable = $derived(host.uci.canWrite('olsrd') && host.uci.canWrite('olsrd6'));
	const loaded = $derived(uci.isLoaded('olsrd') && uci.isLoaded('olsrd6'));

	async function refresh() {
		try {
			status = await api.status();
			info = await api.info();
			unanswered.olsrd = info.v4 ? 0 : unanswered.olsrd + 1;
			unanswered.olsrd6 = info.v6 ? 0 : unanswered.olsrd6 + 1;
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		Promise.all([host.uci.load('olsrd'), host.uci.load('olsrd6')]).catch(
			(e) => (error = String((e as Error).message ?? e)),
		);
		return poll(refresh, 4000);
	});

	async function run(target: Target, action: ServiceAction) {
		busy = true;
		last = target;
		stopping = null;
		try {
			await api.service(target, action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	function setIpVersion(cfg: Target) {
		const id = uci.sections(cfg, 'olsrd')[0]?.['.name'];
		const version = cfg === 'olsrd6' ? '6' : '4';
		if (id) uci.set(cfg, id, 'IpVersion', version);
		else uci.add(cfg, 'olsrd', undefined, { IpVersion: version });
	}

	function removeMisspelledMetric(cfg: Target) {
		const id = uci.sections(cfg, 'olsrd')[0]?.['.name'];
		if (!id) return;
		uci.set(cfg, id, 'FIBMetric', uci.get(cfg, id, 'FibMetric') ?? null);
		uci.set(cfg, id, 'FibMetric', null);
	}

	/** Why a running daemon has no live data. */
	function silent(cfg: Target, d: DaemonState): 'missing' | 'mute' | null {
		if (!d.running) return null;
		if (!d.jsoninfo) return 'missing';
		return unanswered[cfg] > 1 ? 'mute' : null;
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

{#each DAEMONS as { cfg, title, help } (cfg)}
	<Section title={t(title)} description={t(help)}>
		{#if status}
			{@const daemon = cfg === 'olsrd6' ? status.v6 : status.v4}
			<ServiceControls
				testid="olsr-{cfg}"
				running={daemon.running}
				enabled={daemon.enabled}
				installed={daemon.installed}
				canControl={host.hasAccess('nuci-app-olsr', 'write')}
				busy={busy || uci.busy || status.job.running}
				blocked={loaded && hasMisspelledMetric(uci, cfg)}
				rc={last === cfg ? status.job.rc : null}
				onaction={(action) =>
					action === 'stop' ? (stopping = cfg) : void run(cfg, action)}
			>
				{#snippet badges()}
					{#if daemon.pid}<Badge mono>{t('olsr.pid', { pid: daemon.pid })}</Badge>{/if}
				{/snippet}
			</ServiceControls>
			{#if loaded && (daemon.enabled || daemon.running) && wrongIpVersion(uci, cfg)}
				<Alert kind="warning" testid="olsr-{cfg}-ip-version">
					{t(cfg === 'olsrd6' ? 'olsr.version_6' : 'olsr.version_4')}
					{#snippet actions()}
						{#if writable}
							<Button
								size="xs"
								onclick={() => setIpVersion(cfg)}
								testid="olsr-{cfg}-fix-version"
								>{t(cfg === 'olsrd6' ? 'olsr.use_ipv6' : 'olsr.use_ipv4')}</Button
							>
						{/if}
					{/snippet}
				</Alert>
			{/if}
			{#if loaded && hasMisspelledMetric(uci, cfg)}
				<Alert kind="error">
					{t('olsr.misspelled')}
					{#snippet actions()}
						{#if writable}
							<Button size="xs" onclick={() => removeMisspelledMetric(cfg)}
								>{t('olsr.correct')}</Button
							>
						{/if}
					{/snippet}
				</Alert>
			{/if}
			{#if loaded && silent(cfg, daemon) === 'missing'}
				<Alert kind="warning" testid="olsr-{cfg}-no-data">
					{t('olsr.no_jsoninfo')}
					{#snippet actions()}
						{#if writable}
							<Button
								size="xs"
								onclick={() =>
									uci.add(
										cfg,
										'LoadPlugin',
										undefined,
										jsoninfoDefaults(cfg, status?.plugins ?? []),
									)}
								testid="olsr-{cfg}-add-jsoninfo">{t('olsr.add_jsoninfo')}</Button
							>
						{/if}
					{/snippet}
				</Alert>
			{:else if silent(cfg, daemon) === 'mute'}
				<Alert kind="warning" testid="olsr-{cfg}-no-data"
					>{t('olsr.jsoninfo_silent', { port: daemon.port })}</Alert
				>
			{/if}
		{:else if !error}
			<Loading />
		{/if}
	</Section>
{/each}

<Tabs
	bind:active={tab}
	tabs={[
		{ id: 'status', label: t('olsr.tab_status') },
		{ id: 'interfaces', label: t('olsr.interfaces') },
		{ id: 'hna', label: t('olsr.hna') },
		{ id: 'plugins', label: t('olsr.plugins') },
		{ id: 'olsrd', label: t('olsr.tab_v4') },
		{ id: 'olsrd6', label: t('olsr.tab_v6') },
	]}
>
	{#snippet children(active)}
		{#if active === 'status'}
			<Mesh {info} />
		{:else if !loaded}
			{#if !error}<Loading />{/if}
		{:else if active === 'olsrd' || active === 'olsrd6'}
			{#key active}
				<General cfg={active} ipip={status?.has_ipip ?? true} />
			{/key}
		{:else}
			<Lists
				kind={active}
				networks={status?.networks ?? []}
				plugins={status?.plugins ?? []}
				ready={status !== null}
			/>
		{/if}
	{/snippet}
</Tabs>

<Modal
	open={stopping !== null}
	title={t(stopping === 'olsrd6' ? 'olsr.stop_v6' : 'olsr.stop_v4')}
	onclose={() => (stopping = null)}
	testid="olsr-stop-dialog"
>
	<p>{t('olsr.stop_text')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (stopping = null)}>{t('ui.cancel')}</Button>
		<Button
			kind="danger"
			onclick={() => stopping && void run(stopping, 'stop')}
			testid="olsr-stop-confirm">{t('ui.service.stop')}</Button
		>
	{/snippet}
</Modal>
