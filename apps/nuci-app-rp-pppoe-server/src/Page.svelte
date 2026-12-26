<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → PPPoE server: the service state and one entry per pppoe-server
	process (uci pppoe, sections of type pppoe_server).
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Badge,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { pppoeApi, type PppoeStatus } from './api';
	import { optionsFile, word } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(pppoeApi(host));
	const writable = $derived(host.uci.canWrite('pppoe'));
	const { all, integer, ipv4, required } = validators;

	let status = $state<PppoeStatus | null>(null);
	let error = $state('');
	let busy = $state(false);

	const get = (id: string, option: string) => asString(uci.get('pppoe', id, option));
	const isOn = (id: string) => !['0', 'no', 'off', 'false'].includes(get(id, 'enabled'));
	const servers = $derived(uci.sections('pppoe', 'pppoe_server').map((s) => s['.name']));
	/**
	 * The init script passes both options even when they are unset, and the
	 * daemon then takes the next option for their value and stops.
	 */
	const incomplete = $derived(
		servers.filter(
			(id) =>
				isOn(id) &&
				get(id, 'use_non_uci_config') !== '1' &&
				!(get(id, 'maxsessions') && get(id, 'optionsfile')),
		),
	);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('pppoe').catch((e) => (error = String((e as Error).message ?? e)));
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

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.pppoe.subtitle')}>
	{#if status}
		<ServiceControls
			testid="pppoe"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-rp-pppoe-server', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status && status.instances > 1}
					<Badge>{t('app.pppoe.instances', { count: status.instances })}</Badge>
				{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('pppoe')}
	<Section title={t('app.pppoe.servers')} description={t('app.pppoe.servers.help')}>
		{#if incomplete.length}
			<Alert kind="error" testid="pppoe-incomplete">{t('app.pppoe.incomplete')}</Alert>
		{/if}
		<SectionList
			config="pppoe"
			type="pppoe_server"
			testid="pppoe-servers"
			columns={[
				{ option: 'interface', label: t('app.pppoe.interface') },
				{
					option: 'ac_name',
					label: t('app.pppoe.acName'),
					format: (v) => asString(v) || t('app.pppoe.acName.default'),
				},
				{
					option: 'firstremoteip',
					label: t('app.pppoe.firstremoteip'),
					mono: true,
					format: (v) => asString(v) || '10.67.15.1',
				},
				{ option: 'maxsessions', label: t('app.pppoe.maxsessions') },
				{
					option: 'enabled',
					label: t('app.pppoe.enabled'),
					format: (_, id) => t(isOn(id) ? 'app.pppoe.yes' : 'app.pppoe.no'),
				},
			]}
			defaults={{
				enabled: '1',
				interface: status?.networks.includes('lan') ? 'lan' : (status?.networks[0] ?? ''),
				localip: '10.0.0.1',
				firstremoteip: '10.67.15.1',
				maxsessions: '64',
				optionsfile: '/etc/ppp/pppoe-server-options',
			}}
			addLabel={t('app.pppoe.add')}
			editTitle={t('app.pppoe.edit')}
			empty={t('app.pppoe.empty')}
		>
			{#snippet editor(id)}
				<Fields>
					<Toggle
						label={t('app.pppoe.enabled')}
						uci="pppoe.{id}.enabled"
						default={true}
						testid="pppoe-enabled"
					/>
					<Select
						label={t('app.pppoe.interface')}
						uci="pppoe.{id}.interface"
						options={(status?.networks ?? []).map((n) => ({ value: n, label: n }))}
						validate={required}
						testid="pppoe-iface"
					/>
					<TextField
						label={t('app.pppoe.localip')}
						uci="pppoe.{id}.localip"
						placeholder="10.0.0.1"
						validate={ipv4}
						testid="pppoe-localip"
					/>
					<TextField
						label={t('app.pppoe.firstremoteip')}
						uci="pppoe.{id}.firstremoteip"
						placeholder="10.67.15.1"
						validate={ipv4}
						description={t('app.pppoe.firstremoteip.help')}
						testid="pppoe-remoteip"
					/>
					<TextField
						label={t('app.pppoe.maxsessions')}
						uci="pppoe.{id}.maxsessions"
						validate={all(required, integer(1, 65534))}
						testid="pppoe-maxsessions"
					/>
					<TextField
						label={t('app.pppoe.maxsessionsperpeer')}
						uci="pppoe.{id}.maxsessionsperpeer"
						placeholder="0"
						validate={integer(0, 65534)}
						description={t('app.pppoe.maxsessionsperpeer.help')}
					/>
					<TextField
						label={t('app.pppoe.timeout')}
						uci="pppoe.{id}.timeout"
						placeholder="0"
						validate={integer(0, 2147483647)}
						description={t('app.pppoe.timeout.help')}
					/>
					<TextField
						label={t('app.pppoe.mss')}
						uci="pppoe.{id}.mss"
						placeholder={t('app.pppoe.mss.default')}
						validate={integer(536, 1452)}
						testid="pppoe-mss"
					/>
					<TextField
						label={t('app.pppoe.optionsfile')}
						uci="pppoe.{id}.optionsfile"
						validate={all(required, optionsFile)}
						description={t('app.pppoe.optionsfile.help')}
						testid="pppoe-optionsfile"
					/>
					<TextField
						label={t('app.pppoe.acName')}
						uci="pppoe.{id}.ac_name"
						placeholder={t('app.pppoe.acName.default')}
						validate={word}
						testid="pppoe-ac"
					/>
					<TextField
						label={t('app.pppoe.offset')}
						uci="pppoe.{id}.offset"
						placeholder="0"
						validate={integer(0, 65534)}
					/>
					<Toggle
						label={t('app.pppoe.randomsession')}
						uci="pppoe.{id}.randomsession"
						default={true}
						testid="pppoe-random"
					/>
					<Toggle label={t('app.pppoe.unit')} uci="pppoe.{id}.unit" />
					<Toggle label={t('app.pppoe.sync')} uci="pppoe.{id}.sync" />
					<DynamicList
						label={t('app.pppoe.serviceNames')}
						uci="pppoe.{id}.service_name"
						validate={word}
						description={t('app.pppoe.serviceNames.help')}
						testid="pppoe-services"
					/>
					{#if get(id, 'use_non_uci_config') === '1'}
						<Toggle
							label={t('app.pppoe.nonUci')}
							uci="pppoe.{id}.use_non_uci_config"
							description={t('app.pppoe.nonUci.help')}
						/>
					{/if}
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
{:else if !error}
	<Loading />
{/if}
