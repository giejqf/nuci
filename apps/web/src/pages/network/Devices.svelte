<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Devices: bridges, 802.1q VLANs and device options; physical status. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { type DeviceStatus } from '@nuci/rpc';
	import {
		Alert,
		asList,
		Badge,
		DataTable,
		errorText,
		Fields,
		formatBytes,
		ListField,
		Loading,
		Page,
		poll,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { rpc, uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import { mac } from '../../lib/validate';
	import BridgeVlanPorts from './BridgeVlanPorts.svelte';
	import { parsePort } from './bridge-vlan';

	let status = $state<Record<string, DeviceStatus>>({});
	let loaded = $state(false);
	let error = $state('');

	// Radios join bridges through their wireless network, not as a port.
	const live = $derived(
		Object.entries(status)
			.filter(([n]) => n !== 'lo' && !/^(phy|wlan)/.test(n))
			.map(([name, d]) => ({ name, bridge: d.type === 'bridge' })),
	);
	const configured = $derived(
		uci
			.sections('network', 'device')
			.filter((d) => d.name)
			.map((d) => ({ name: String(d.name), bridge: d.type === 'bridge' })),
	);
	/** Devices another one can be built on: not itself, and no bridge inside a bridge. */
	const devicesFor = (own: unknown, bridges: boolean) =>
		[...configured, ...live]
			.filter((d) => d.name !== own && (bridges || !d.bridge))
			.map((d) => d.name)
			.filter((n, i, all) => all.indexOf(n) === i)
			.sort()
			.map((n) => ({ value: n, label: n }));
	const rows = $derived(
		Object.entries(status)
			.filter(([n]) => n !== 'lo')
			.map(([name, d]) => ({
				name,
				type: typeLabel(d.devtype ?? d.type),
				up: d.up,
				carrier: d.carrier,
				mac: String(d.macaddr ?? ''),
				mtu: Number(d.mtu ?? 0),
				speed: String(d.speed ?? ''),
				rx: Number(d.statistics?.rx_bytes ?? 0),
				tx: Number(d.statistics?.tx_bytes ?? 0),
			})),
	);
	const bridges = $derived(
		uci
			.sections('network', 'device')
			.filter((d) => d.type === 'bridge' && d.name)
			.map((d) => ({ name: String(d.name), ports: asList(d.ports as string | string[]) })),
	);
	const portsOf = (bridge: unknown) => bridges.find((b) => b.name === bridge)?.ports ?? [];
	const describePorts = (v: unknown) =>
		asList(v as string | string[])
			.map(parsePort)
			.map(
				(p) =>
					`${p.port} (${t(p.mode === 't' ? 'network.port_tagged' : 'network.port_untagged').toLowerCase()}${p.pvid ? ', PVID' : ''})`,
			)
			.join(', ') || '—';
	/** Types as in the configuration and as netifd reports them. */
	function typeLabel(type: unknown): string {
		if (!type || type === 'ethernet') return t('network.ethernet');
		if (type === 'bridge') return t('network.bridge');
		if (type === '8021q' || type === 'vlan') return t('network.vlan');
		return type === 'macvlan' ? 'MACVLAN' : String(type);
	}
	const nameRule = (section: string) => (v: string) =>
		!/^[A-Za-z0-9_.-]{1,15}$/.test(v)
			? 'network.device_name_invalid'
			: uci.sections('network', 'device').some((d) => d.name === v && d['.name'] !== section)
				? 'validate.name_taken'
				: null;

	onMount(() => {
		uci.load('network').catch((e) => (error = errorText(e)));
		const load = () =>
			rpc.network
				.devices()
				.then((d) => {
					status = d;
					loaded = true;
				})
				.catch((e) => (error = errorText(e)));
		return poll(load, 5000);
	});
</script>

<Page
	title={t('network.devices')}
	description={t('network.devices_help')}
	readonly={!session.canWriteUci('network')}
>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if uci.isLoaded('network')}
		<Section title={t('network.device_config')}>
			<SectionList
				config="network"
				type="device"
				testid="devices"
				addLabel={t('network.add_device')}
				editTitle={t('network.device_config')}
				defaults={{ type: 'bridge' }}
				columns={[
					{ option: 'name', label: t('network.device_name') },
					{
						option: 'type',
						label: t('network.device_type'),
						format: typeLabel,
					},
					{
						option: 'ports',
						mono: true,
						label: t('network.ports'),
						format: (v, s) =>
							[
								asList(v ?? uci.get('network', s, 'ifname')).join(', '),
								uci.get('network', s, 'vid') &&
									`VLAN ${uci.get('network', s, 'vid')}`,
							]
								.filter(Boolean)
								.join(' · ') || '—',
					},
					{ option: 'mtu', mono: true, label: t('network.mtu') },
				]}
			>
				{#snippet editor(s)}
					{@const kind = String(uci.get('network', s, 'type') ?? '')}
					{@const own = uci.get('network', s, 'name')}
					<Fields>
						<Select
							label={t('network.device_type')}
							uci="network.{s}.type"
							options={['bridge', '8021q', ''].map((v) => ({
								value: v,
								label: typeLabel(v),
							}))}
						/>
						<TextField
							label={t('network.device_name')}
							uci="network.{s}.name"
							validate={validators.all(validators.required, nameRule(s))}
							testid="device-name"
						/>
						{#if kind === 'bridge'}
							<ListField
								label={t('network.ports')}
								uci="network.{s}.ports"
								options={devicesFor(own, false)}
								testid="device-ports"
							/>
							<Toggle
								label={t('network.stp')}
								uci="network.{s}.stp"
								default={false}
							/>
						{:else if /^(8021|macvlan)/.test(kind)}
							<Select
								label={t('network.vlan_base')}
								uci="network.{s}.ifname"
								options={devicesFor(own, true)}
								validate={validators.required}
							/>
							{#if kind.startsWith('8021')}
								<TextField
									label={t('network.vlan_id')}
									uci="network.{s}.vid"
									validate={validators.all(
										validators.required,
										validators.integer(1, 4094),
									)}
								/>
							{/if}
						{/if}
						<TextField
							label={t('network.mtu')}
							uci="network.{s}.mtu"
							validate={validators.integer(576, 9200)}
							placeholder="1500"
						/>
						<TextField
							label={t('network.macaddr')}
							uci="network.{s}.macaddr"
							validate={mac}
							placeholder="aa:bb:cc:dd:ee:ff"
						/>
					</Fields>
				{/snippet}
			</SectionList>
		</Section>

		<Section title={t('network.bridge_vlans')} description={t('network.bridge_vlans_help')}>
			<SectionList
				config="network"
				type="bridge-vlan"
				testid="bridge-vlans"
				addLabel={t('network.add_bridge_vlan')}
				editTitle={t('network.bridge_vlan')}
				defaults={{ device: bridges[0]?.name ?? '' }}
				columns={[
					{ option: 'device', label: t('network.bridge') },
					{ option: 'vlan', mono: true, label: t('network.vlan_id') },
					{
						option: 'ports',
						mono: true,
						label: t('network.ports'),
						format: describePorts,
					},
				]}
			>
				{#snippet editor(s)}
					<Fields>
						<Select
							label={t('network.bridge')}
							uci="network.{s}.device"
							options={bridges.map((b) => ({ value: b.name, label: b.name }))}
							validate={validators.required}
							testid="bvlan-device"
						/>
						<TextField
							label={t('network.vlan_id')}
							uci="network.{s}.vlan"
							validate={validators.all(
								validators.required,
								validators.integer(1, 4094),
							)}
							testid="bvlan-vid"
						/>
						<Toggle
							label={t('network.bridge_vlan_local')}
							uci="network.{s}.local"
							default={true}
							description={t('network.bridge_vlan_local_help')}
						/>
					</Fields>
					<BridgeVlanPorts
						section={s}
						ports={portsOf(uci.get('network', s, 'device'))}
						readonly={!session.canWriteUci('network')}
					/>
				{/snippet}
			</SectionList>
		</Section>
	{:else if !error}
		<Loading />
	{/if}

	<Section title={t('network.device_status')}>
		{#if !loaded}<Loading />{:else}
			<DataTable
				testid="device-status"
				{rows}
				rowKey={(r) => r.name}
				columns={[
					{ key: 'name', label: t('network.device_name'), sortable: true },
					{ key: 'type', label: t('network.device_type') },
					{ key: 'up', label: t('overview.col.status') },
					{ key: 'mac', label: t('network.macaddr') },
					{ key: 'mtu', label: t('network.mtu'), align: 'right' },
					{ key: 'rx', label: t('realtime.rx_total'), align: 'right', sortable: true },
					{ key: 'tx', label: t('realtime.tx_total'), align: 'right', sortable: true },
				]}
			>
				{#snippet cell(r, c)}
					{#if c.key === 'up'}
						<Badge kind={r.up && r.carrier ? 'success' : r.up ? 'warning' : 'neutral'}
							>{r.up
								? r.carrier
									? t('network.link_up')
									: t('network.no_carrier')
								: t('overview.down')}</Badge
						>
					{:else if c.key === 'rx' || c.key === 'tx'}{formatBytes(r[c.key])}
					{:else if c.key === 'mac'}<span class="font-mono text-xs">{r.mac}</span>
					{:else}{r[c.key as 'name' | 'type' | 'mtu']}{/if}
				{/snippet}
			</DataTable>
		{/if}
	</Section>
</Page>
