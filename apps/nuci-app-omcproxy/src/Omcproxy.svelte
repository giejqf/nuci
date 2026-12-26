<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → omcproxy: multicast proxy state and its instances (uci omcproxy). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		asString,
		Badge,
		Fields,
		getNuciContext,
		ListField,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { omcproxyApi, type Action, type Status } from './api';
	import { hasDownlink, networkChoices, SCOPES } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(omcproxyApi(host));

	let status = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');

	const message = (e: unknown) => String((e as Error).message ?? e);
	const networks = $derived(status?.networks ?? []);

	const scopeText = (scope: string) =>
		(SCOPES as readonly string[]).includes(scope) ? t(`omcproxy.scope_${scope}`) : scope;

	/** An interface cannot be both ends of a proxy. */
	function uplinkChanged(id: string, uplink: string) {
		const downlinks = asList(uci.get('omcproxy', id, 'downlink'));
		if (downlinks.includes(uplink))
			uci.set(
				'omcproxy',
				id,
				'downlink',
				downlinks.filter((n) => n !== uplink),
			);
	}

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('omcproxy').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
</script>

{#if !host.uci.canWrite('omcproxy')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('omcproxy.help')}>
	{#if status}
		<ServiceControls
			testid="omcproxy"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-omcproxy', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if status.active_proxies.length}
			<div class="flex flex-wrap items-center gap-2" data-testid="omcproxy-active">
				<span class="text-sm">{t('omcproxy.active_title')}</span>
				{#each new Set(status.active_proxies) as rule (rule)}<Badge mono>{rule}</Badge
					>{/each}
			</div>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('omcproxy')}
	<Section title={t('omcproxy.instances_title')} description={t('omcproxy.instances_help')}>
		<SectionList
			config="omcproxy"
			type="proxy"
			testid="omcproxy-proxies"
			columns={[
				{
					option: 'uplink',
					label: t('omcproxy.uplink'),
				},
				{
					option: 'downlink',
					label: t('omcproxy.downlink'),
					format: (v) => asList(v).join(', ') || '—',
				},
				{
					option: 'scope',
					label: t('omcproxy.scope'),
					format: (v) => scopeText(asString(v) || 'global'),
				},
			]}
			defaults={{
				scope: 'global',
				...(networks.includes('wan') ? { uplink: 'wan' } : {}),
				...(networks.includes('lan') ? { downlink: ['lan'] } : {}),
			}}
			addLabel={t('omcproxy.add')}
			editTitle={t('omcproxy.instance')}
			empty={t('omcproxy.instances_empty')}
			editor={proxy}
		/>
	</Section>
{/if}

{#snippet proxy(id: string)}
	{@const uplink = asString(uci.get('omcproxy', id, 'uplink'))}
	{@const downlinks = asList(uci.get('omcproxy', id, 'downlink'))}
	<Fields>
		<Select
			label={t('omcproxy.uplink')}
			uci="omcproxy.{id}.uplink"
			options={networkChoices(networks, [uplink])}
			placeholder={t('omcproxy.choose')}
			description={t('omcproxy.uplink_help')}
			onchange={(v) => uplinkChanged(id, v)}
			testid="omcproxy-uplink"
		/>
		<Select
			label={t('omcproxy.scope')}
			uci="omcproxy.{id}.scope"
			options={SCOPES.map((s) => ({ value: s, label: scopeText(s) }))}
			placeholder={scopeText('global')}
			description={t('omcproxy.scope_help')}
			testid="omcproxy-scope"
		/>
		<ListField
			label={t('omcproxy.downlink')}
			uci="omcproxy.{id}.downlink"
			options={networkChoices(networks, downlinks).filter((o) => o.value !== uplink)}
			description={t('omcproxy.downlink_help')}
			validate={hasDownlink}
			testid="omcproxy-downlink"
		/>
	</Fields>
{/snippet}
