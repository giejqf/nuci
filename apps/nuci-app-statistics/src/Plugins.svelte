<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What collectd measures: one uci section per plugin (uci collectd). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		Section,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import type { Status } from './api';
	import { isOn, PLUGINS, setPlugin, type PluginDef } from './plugins';
	import { absolutePath, deviceName, hostOrAddress } from './validate';

	let { host, st }: { host: HostContext; st: Status | null } = $props();
	const uci = getNuciContext().uci;
	const writable = $derived(host.uci.canWrite('collectd'));
	const installed = (p: PluginDef) => !st || st.installed.includes(p.name);
	const active = $derived(PLUGINS.filter((p) => installed(p) && isOn(uci, p)).map((p) => p.name));
</script>

{#snippet exclude(plugin: string)}
	<Toggle
		label={t('statistics.exclude')}
		uci="collectd.{plugin}.IgnoreSelected"
		description={t('statistics.exclude_help')}
	/>
{/snippet}

{#if !uci.isLoaded('collectd')}
	<Loading />
{:else}
	<Section title={t('statistics.plugins')} description={t('statistics.plugins_help')}>
		<Fields>
			{#each PLUGINS as p (p.name)}
				<Toggle
					label={t(`statistics.plugin.${p.name}`)}
					checked={installed(p) && isOn(uci, p)}
					readonly={!writable || uci.busy || !installed(p)}
					description={installed(p)
						? t(`statistics.plugin.${p.name}.help`)
						: t('statistics.missing_module', { pkg: `collectd-mod-${p.name}` })}
					testid="stat-plugin-{p.name}-enable"
					onchange={(on) => setPlugin(uci, p, on)}
				/>
			{/each}
		</Fields>
	</Section>

	{#if active.includes('cpu')}
		<Section title={t('statistics.plugin.cpu')} testid="stat-plugin-cpu">
			<Toggle
				label={t('statistics.cpu.per_core')}
				uci="collectd.cpu.ReportByCpu"
				default={true}
				description={t('statistics.cpu.per_core_help')}
			/>
		</Section>
	{/if}
	{#if active.includes('interface')}
		<Section title={t('statistics.plugin.interface')} testid="stat-plugin-interface">
			<Fields>
				<DynamicList
					label={t('statistics.interfaces')}
					uci="collectd.interface.Interface"
					validate={deviceName}
					placeholder="br-lan"
					description={t('statistics.interfaces_help')}
					testid="stat-interface-list"
				/>
			</Fields>
			{@render exclude('interface')}
		</Section>
	{/if}
	{#if active.includes('df')}
		<Section title={t('statistics.plugin.df')} testid="stat-plugin-df">
			<Fields>
				<DynamicList
					label={t('statistics.mountpoints')}
					uci="collectd.df.MountPoint"
					validate={absolutePath}
					placeholder="/overlay"
					description={t('statistics.mountpoints_help')}
					testid="stat-mountpoint-list"
				/>
				<DynamicList
					label={t('statistics.fstypes')}
					uci="collectd.df.FSType"
					validate={deviceName}
					placeholder="tmpfs"
				/>
			</Fields>
			{@render exclude('df')}
		</Section>
	{/if}
	{#if active.includes('ping')}
		<Section title={t('statistics.plugin.ping')} testid="stat-plugin-ping">
			<Fields>
				<DynamicList
					label={t('statistics.ping_hosts')}
					uci="collectd.ping.Host"
					validate={hostOrAddress}
					placeholder="192.0.2.1"
					description={t('statistics.ping_hosts_help')}
					testid="stat-ping-hosts"
				/>
			</Fields>
			<Fields columns={3}>
				<TextField
					label={t('statistics.ping_interval')}
					uci="collectd.ping.Interval"
					validate={validators.integer(1, 31622400)}
					description={t('statistics.ping_interval_help')}
				/>
				<TextField
					label={t('statistics.ping_missed')}
					uci="collectd.ping.MaxMissed"
					placeholder="-1"
					validate={validators.integer(-1, 1000)}
					description={t('statistics.ping_missed_help')}
				/>
				<TextField
					label={t('statistics.ping_ttl')}
					uci="collectd.ping.TTL"
					placeholder="255"
					validate={validators.integer(1, 255)}
				/>
			</Fields>
		</Section>
	{/if}
	{#if active.includes('thermal')}
		<Section title={t('statistics.plugin.thermal')} testid="stat-plugin-thermal">
			<Fields>
				<DynamicList
					label={t('statistics.thermal_devices')}
					uci="collectd.thermal.Device"
					validate={deviceName}
					placeholder="thermal_zone0"
					description={t('statistics.thermal_devices_help')}
				/>
			</Fields>
			{@render exclude('thermal')}
		</Section>
	{/if}
{/if}
