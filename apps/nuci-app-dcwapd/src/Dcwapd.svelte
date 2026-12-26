<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → DCWAPD: dual-channel Wi-Fi daemon, its channels and packet filters (uci dcwapd). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Button,
		DynamicList,
		Fields,
		getNuciContext,
		ListField,
		Loading,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Stat,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { Network } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { dcwapdApi, type Action, type Radio, type Status } from './api';
	import { prepareBridge } from './prepare';
	import { check, protocols, words } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(dcwapdApi(host));

	let status = $state<Status | null>(null);
	let radios = $state<Record<string, Radio>>({});
	let busy = $state(false);
	let error = $state('');

	const message = (e: unknown) => String((e as Error).message ?? e);
	const number = (v: number) => new Intl.NumberFormat(host.locale).format(v);
	const names = (type: string) => uci.sections('dcwapd', type).map((s) => s['.name']);
	const locked = $derived(!host.uci.canWrite('dcwapd') || uci.busy);
	const canPrepare = $derived(host.uci.canWrite('network') && uci.isLoaded('network'));

	const tabs = $derived([
		{ id: 'general', label: t('dcwapd.general') },
		{ id: 'channels', label: t('dcwapd.channels') },
		{ id: 'filters', label: t('dcwapd.filters') },
		{ id: 'kernel', label: t('dcwapd.kernel') },
	]);

	/** Why the daemon cannot start; the router refuses in the same cases. */
	const blockers = $derived.by(() => {
		if (!status) return [];
		const out: string[] = [];
		if (!status.kernel_available) out.push(t('dcwapd.kernel_missing'));
		if (!status.config_valid) out.push(t('dcwapd.invalid_config'));
		else if (!status.configured) out.push(t('dcwapd.not_enabled'));
		if (status.missing_bridges.length)
			out.push(t('dcwapd.missing', { names: status.missing_bridges.join(', ') }));
		if (status.unexpected_files.length)
			out.push(t('dcwapd.unexpected', { names: status.unexpected_files.join(', ') }));
		return out;
	});

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		const fail = (e: unknown) => (error = message(e));
		host.uci.load('dcwapd').catch(fail);
		// Bridges are prepared in the network and wireless configuration.
		if (host.uci.canWrite('network')) {
			host.uci.load('network').catch(fail);
			api.wifi()
				.then(async (found) => {
					radios = found;
					if (
						host.uci.canWrite('wireless') &&
						Object.values(found).some((r) => r.interfaces?.length)
					)
						await host.uci.load('wireless');
				})
				.catch(() => {});
		}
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

	/** Stage the bridge of a data channel; the host's apply protocol writes it. */
	function prepare(channel: string) {
		const problem = prepareBridge(
			uci,
			asString(uci.get('dcwapd', channel, 'bridge')),
			words(uci.get('dcwapd', channel, 'interfaces')),
			radios,
			(config) => host.uci.canWrite(config),
		);
		if (problem) toasts.error(t(problem));
		else toasts.success(t('dcwapd.prepared'));
	}

	// The daemon reads lists as one string of names separated by spaces.
	const list = (section: string, option: string) => words(uci.get('dcwapd', section, option));
	const setList = (section: string, option: string, values: string[]) =>
		uci.set('dcwapd', section, option, values.join(' '));

	/** Entries that name a deleted one would make the configuration invalid. */
	function forget(type: string, option: string, name: string) {
		for (const section of names(type)) {
			const refs = list(section, option);
			if (refs.includes(name))
				setList(
					section,
					option,
					refs.filter((r) => r !== name),
				);
		}
	}

	const choices = (type: string, stored: string[]) =>
		[...new Set([...names(type), ...stored])].map((name) => ({ value: name, label: name }));
	const any = (v: unknown) => (v === '*' ? t('dcwapd.any') : asString(v as string) || '—');
	const nameField = $derived({
		label: t('dcwapd.name'),
		description: t('dcwapd.name_help'),
		validate: check('name'),
	});
</script>

{#if !host.uci.canWrite('dcwapd')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('dcwapd.help')}>
	{#if status}
		<ServiceControls
			testid="dcw"
			running={status.running}
			enabled={status.boot}
			canControl={host.hasAccess('nuci-app-dcwapd', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={blockers.length > 0}
			rc={status.job.rc}
			onaction={(action) => run(action as Action)}
		/>
		{#each blockers as reason (reason)}<Alert kind="warning">{reason}</Alert>{/each}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('dcwapd')}
	<Tabs {tabs}>
		{#snippet children(tab)}
			{#if tab === 'general'}
				<Section title={t('dcwapd.general')}>
					<Fields>
						<TextField
							label={t('dcwapd.tmpdir')}
							uci="dcwapd.general.tmpdir"
							validate={validators.all(validators.required, check('tmpdir'))}
							description={t('dcwapd.tmpdir_help')}
							testid="dcw-general-tmpdir"
						/>
						<Toggle
							label={t('dcwapd.enabled')}
							uci="dcwapd.general.enabled"
							testid="dcw-general-enabled"
						/>
					</Fields>
				</Section>
			{:else if tab === 'channels'}
				<Section
					title={t('dcwapd.channel_sets')}
					description={t('dcwapd.channel_sets_help')}
				>
					<SectionList
						config="dcwapd"
						type="channel-set"
						testid="dcw-sets"
						named={nameField}
						columns={[
							{ option: '.name', label: t('dcwapd.name') },
							{ option: 'ssid', label: t('dcwapd.ssid') },
							{ option: 'bridge', label: t('dcwapd.bridge'), mono: true },
							{ option: 'data_channels', label: t('dcwapd.data_channels') },
							{
								option: 'enabled',
								label: t('dcwapd.enabled'),
								format: (v) => t(asString(v) === '1' ? 'dcwapd.yes' : 'dcwapd.no'),
							},
						]}
						defaults={{
							enabled: '1',
							bridge: 'br-lan',
							data_channels: names('datachannel')[0] ?? '',
						}}
						addLabel={t('dcwapd.add_channel_set')}
						editTitle={t('dcwapd.channel_set')}
						empty={t('dcwapd.no_channel_sets')}
						editor={channelSet}
					/>
				</Section>
				<Section
					title={t('dcwapd.data_channels')}
					description={t('dcwapd.data_channels_help')}
				>
					<SectionList
						config="dcwapd"
						type="datachannel"
						testid="dcw-channels"
						named={nameField}
						columns={[
							{ option: '.name', label: t('dcwapd.name') },
							{ option: 'ssid', label: t('dcwapd.ssid') },
							{ option: 'bridge', label: t('dcwapd.bridge'), mono: true },
							{
								option: 'interfaces',
								label: t('dcwapd.interfaces'),
								mono: true,
								format: (v) => words(v).join(', ') || '—',
							},
						]}
						defaults={{ bridge: 'br-dc0' }}
						rowActions={canPrepare ? prepareAction : undefined}
						onremove={(name) => forget('channel-set', 'data_channels', name)}
						addLabel={t('dcwapd.add_data_channel')}
						editTitle={t('dcwapd.data_channel')}
						empty={t('dcwapd.no_data_channels')}
						editor={dataChannel}
					/>
				</Section>
			{:else if tab === 'filters'}
				<Section title={t('dcwapd.filters')} description={t('dcwapd.filters_help')}>
					<SectionList
						config="dcwapd"
						type="filter"
						testid="dcw-filters"
						named={nameField}
						columns={[
							{ option: '.name', label: t('dcwapd.name') },
							{ option: 'protocol', label: t('dcwapd.protocol'), format: any },
							{
								option: 'source_ip',
								label: t('dcwapd.source_ip'),
								format: any,
							},
							{
								option: 'source_port',
								label: t('dcwapd.source_port'),
								format: any,
							},
							{
								option: 'dest_port',
								label: t('dcwapd.dest_port'),
								format: any,
							},
							{
								option: 'packet_size',
								label: t('dcwapd.packet_size'),
								format: any,
							},
						]}
						defaults={{
							packet_size: '*',
							source_ip: '*',
							source_port: '*',
							protocol: 'tcp',
							dest_port: '*',
						}}
						onremove={(name) => forget('filter-set', 'filters', name)}
						addLabel={t('dcwapd.add_filter')}
						editTitle={t('dcwapd.filter')}
						empty={t('dcwapd.no_filters')}
						editor={packetFilter}
					/>
				</Section>
				<Section title={t('dcwapd.filter_sets')} description={t('dcwapd.filter_sets_help')}>
					<SectionList
						config="dcwapd"
						type="filter-set"
						testid="dcw-filter-sets"
						named={nameField}
						columns={[
							{ option: '.name', label: t('dcwapd.name') },
							{
								option: 'mac',
								label: t('dcwapd.clients'),
								format: (v) => (v === '*' ? t('dcwapd.all_clients') : asString(v)),
							},
							{
								option: 'filters',
								label: t('dcwapd.filters'),
								format: (v) => words(v).join(', ') || '—',
							},
						]}
						defaults={{ filters: names('filter')[0] ?? '' }}
						canRemove={(name) =>
							name === 'TFP_Default' ? t('dcwapd.default_required') : null}
						addLabel={t('dcwapd.add_filter_set')}
						editTitle={t('dcwapd.filter_set')}
						empty={t('dcwapd.no_filter_sets')}
						editor={filterSet}
					/>
				</Section>
			{:else}
				<Section title={t('dcwapd.kernel')} description={t('dcwapd.kernel_help')}>
					{#if status?.kernel_available}
						<dl>
							<Stat
								label={t('dcwapd.profiles')}
								value={number(status.kernel.filters)}
								testid="dcw-filter-count"
							/>
							<Stat
								label={t('dcwapd.remaps')}
								value={number(status.kernel.remaps)}
								testid="dcw-remap-count"
							/>
						</dl>
						<Output
							text={status.kernel.output}
							label={t('dcwapd.kernel')}
							testid="dcw-kernel"
						/>
						{#if status.kernel.truncated}
							<Alert>{t('dcwapd.truncated')}</Alert>
						{/if}
					{:else if status}
						<Alert kind="warning">{t('dcwapd.kernel_missing')}</Alert>
					{:else}
						<Loading />
					{/if}
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet prepareAction(id: string)}
	<Button
		kind="ghost"
		size="xs"
		icon={Network}
		label={t('dcwapd.prepare', { name: id })}
		disabled={uci.busy}
		onclick={() => prepare(id)}
		testid="dcw-{id}-prepare"
	/>
{/snippet}

{#snippet channelSet(id: string)}
	<Fields>
		<TextField
			label={t('dcwapd.ssid')}
			uci="dcwapd.{id}.ssid"
			validate={validators.all(validators.required, check('ssid'))}
			description={t('dcwapd.primary_ssid_help')}
			testid="dcw-ssid"
		/>
		<TextField
			label={t('dcwapd.bridge')}
			uci="dcwapd.{id}.bridge"
			validate={validators.all(validators.required, check('bridge'))}
			placeholder="br-lan"
			testid="dcw-bridge"
		/>
		<ListField
			label={t('dcwapd.data_channels')}
			values={list(id, 'data_channels')}
			options={choices('datachannel', list(id, 'data_channels'))}
			readonly={locked}
			validate={(v) => (v.length ? null : 'dcwapd.err_data_channels')}
			onchange={(v) => setList(id, 'data_channels', v)}
			testid="dcw-data-channels"
		/>
		<Toggle label={t('dcwapd.enabled')} uci="dcwapd.{id}.enabled" testid="dcw-enabled" />
	</Fields>
{/snippet}

{#snippet dataChannel(id: string)}
	<Fields>
		<TextField
			label={t('dcwapd.ssid')}
			uci="dcwapd.{id}.ssid"
			validate={validators.all(validators.required, check('ssid'))}
			description={t('dcwapd.data_ssid_help')}
			testid="dcw-ssid"
		/>
		<TextField
			label={t('dcwapd.bridge')}
			uci="dcwapd.{id}.bridge"
			validate={validators.all(validators.required, check('bridge'))}
			description={t('dcwapd.data_bridge_help')}
			placeholder="br-dc0"
			testid="dcw-bridge"
		/>
		<DynamicList
			label={t('dcwapd.interfaces')}
			bind:values={() => list(id, 'interfaces'), (v) => setList(id, 'interfaces', v)}
			validate={check('interfaces')}
			readonly={locked}
			placeholder="phy1-ap0"
			description={status?.interfaces.length
				? t('dcwapd.interfaces_found', { names: status.interfaces.join(', ') })
				: undefined}
			testid="dcw-interfaces"
		/>
	</Fields>
{/snippet}

{#snippet packetFilter(id: string)}
	<Fields>
		<Select
			label={t('dcwapd.protocol')}
			uci="dcwapd.{id}.protocol"
			options={protocols.map((value) => ({
				value,
				label: value === '*' ? t('dcwapd.any') : value,
			}))}
			testid="dcw-protocol"
		/>
		<TextField
			label={t('dcwapd.source_ip')}
			uci="dcwapd.{id}.source_ip"
			validate={validators.all(validators.required, check('source_ip'))}
			description={t('dcwapd.source_ip_help')}
			testid="dcw-source-ip"
		/>
		<TextField
			label={t('dcwapd.source_port')}
			uci="dcwapd.{id}.source_port"
			validate={validators.all(validators.required, check('source_port'))}
			description={t('dcwapd.port_help')}
			testid="dcw-source-port"
		/>
		<TextField
			label={t('dcwapd.dest_port')}
			uci="dcwapd.{id}.dest_port"
			validate={validators.all(validators.required, check('dest_port'))}
			description={t('dcwapd.port_help')}
			testid="dcw-dest-port"
		/>
		<TextField
			label={t('dcwapd.packet_size')}
			uci="dcwapd.{id}.packet_size"
			validate={validators.all(validators.required, check('packet_size'))}
			description={t('dcwapd.packet_size_help')}
			testid="dcw-packet-size"
		/>
	</Fields>
{/snippet}

{#snippet filterSet(id: string)}
	<Fields>
		<TextField
			label={t('dcwapd.mac')}
			uci="dcwapd.{id}.mac"
			validate={validators.all(validators.required, check('mac'))}
			placeholder="00:11:22:33:44:55"
			description={t('dcwapd.mac_help')}
			testid="dcw-mac"
		/>
		<ListField
			label={t('dcwapd.filters')}
			values={list(id, 'filters')}
			options={choices('filter', list(id, 'filters'))}
			readonly={locked}
			validate={(v) => (v.length && v.length <= 10 ? null : 'dcwapd.err_filters')}
			onchange={(v) => setList(id, 'filters', v)}
			testid="dcw-set-filters"
		/>
	</Fields>
{/snippet}
