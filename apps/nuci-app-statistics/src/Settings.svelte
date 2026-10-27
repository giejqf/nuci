<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	collectd's own uci config (/etc/config/collectd, rendered into collectd.conf
	by its init script): the global options, the rrdtool storage plugin and the
	plugins this page knows. Edits are staged in the host; an apply restarts
	collectd (its reload trigger).
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { DynamicList, getNuciContext, Section, TextField, Toggle, validators } from '@nuci/ui';
	import type { Status } from './api';
	import { PLUGINS, RRDTOOL, type PluginDef } from './plugins';

	let { host, st }: { host: HostContext; st: Status | null } = $props();
	const uci = getNuciContext().uci;

	const loaded = $derived(uci.isLoaded('collectd'));
	const canWrite = $derived(host.uci.canWrite('collectd'));
	const hasGlobals = $derived(loaded && !!uci.getSection('collectd', 'globals'));
	const installed = (p: PluginDef) => st == null || st.installed.includes(p.name);

	const isOn = (v: unknown) => ['1', 'on', 'true', 'yes', 'enabled'].includes(String(v ?? ''));
	const enabled = (name: string) => loaded && isOn(uci.get('collectd', name, 'enable'));

	// A plugin is a uci section named after it; turning it on creates it if needed.
	function setPlugin(p: PluginDef, on: boolean) {
		if (!uci.getSection('collectd', p.name)) {
			if (on) uci.add('collectd', 'plugin', p.name, { enable: '1', ...p.defaults });
			return;
		}
		uci.set('collectd', p.name, 'enable', on ? '1' : '0');
		if (on)
			for (const [option, value] of Object.entries(p.defaults ?? {}))
				if (uci.get('collectd', p.name, option) === undefined)
					uci.set('collectd', p.name, option, value);
	}

	function createGlobals() {
		uci.add('collectd', 'globals', 'globals', {});
	}

	const DEVICE = /^[A-Za-z0-9_.:@+-]{1,64}$/;
	const deviceName = (v: string) =>
		v === '' || DEVICE.test(v) ? null : 'statistics.name_invalid';
	// Quotes, backslashes and control characters would end up unescaped in collectd.conf.
	const PATH = /^\/[^"\\]*$/;
	const hasControl = (v: string) =>
		[...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
	const absPath = (v: string) =>
		v === '' || (PATH.test(v) && !hasControl(v)) ? null : 'statistics.path_invalid';
	const hostOrIp = (v: string) =>
		v === '' ||
		(/^[A-Za-z0-9.:_-]{1,253}$/.test(v) &&
			(validators.ipaddr(v) === null || validators.hostname(v) === null))
			? null
			: 'statistics.host_invalid';
	const seconds = validators.integer(1, 31622400);
	const small = validators.integer(1, 255);
</script>

{#if loaded && !hasGlobals && canWrite}
	<Section title={t('statistics.settings')}>
		<p class="text-sm">{t('statistics.no_config')}</p>
		<div>
			<button
				type="button"
				class="btn btn-sm btn-primary"
				onclick={createGlobals}
				data-testid="stat-create-config">{t('statistics.create_config')}</button
			>
		</div>
	</Section>
{:else if hasGlobals}
	<Section title={t('statistics.collection')} description={t('statistics.collection_help')}>
		<TextField
			label={t('statistics.hostname')}
			uci="collectd.globals.Hostname"
			placeholder={st?.hostname ?? ''}
			validate={validators.hostname}
			description={t('statistics.hostname_help')}
			testid="stat-hostname"
		/>
		<TextField
			label={t('statistics.interval')}
			uci="collectd.globals.Interval"
			placeholder="30"
			validate={seconds}
			description={t('statistics.interval_help')}
			testid="stat-interval"
		/>
	</Section>

	<Section title={t('statistics.storage')} description={t('statistics.storage_help')}>
		{#if st && !st.installed.includes('rrdtool')}
			<p class="text-sm" data-testid="stat-no-rrdtool-module">
				{t('statistics.missing_module', { pkg: 'collectd-mod-rrdtool' })}
			</p>
		{:else}
			<Toggle
				label={t('statistics.store')}
				checked={enabled('rrdtool')}
				readonly={!canWrite}
				description={t('statistics.store_help')}
				testid="stat-plugin-rrdtool-enable"
				onchange={(on) => setPlugin(RRDTOOL, on)}
			/>
			{#if enabled('rrdtool')}
				<TextField
					label={t('statistics.datadir')}
					uci="collectd.rrdtool.DataDir"
					placeholder="/tmp/rrd"
					validate={validators.all(validators.required, absPath)}
					description={t('statistics.datadir_help')}
					testid="stat-datadir"
				/>
				<TextField
					label={t('statistics.step')}
					uci="collectd.rrdtool.StepSize"
					validate={seconds}
					description={t('statistics.step_help')}
					testid="stat-step"
				/>
				<TextField
					label={t('statistics.heartbeat')}
					uci="collectd.rrdtool.HeartBeat"
					validate={seconds}
					description={t('statistics.heartbeat_help')}
					testid="stat-heartbeat"
				/>
				<TextField
					label={t('statistics.rows')}
					uci="collectd.rrdtool.RRARows"
					placeholder="1200"
					validate={validators.integer(10, 100000)}
					description={t('statistics.rows_help')}
				/>
				<DynamicList
					label={t('statistics.timespans')}
					uci="collectd.rrdtool.RRATimespan"
					validate={seconds}
					placeholder="3600"
					description={t('statistics.timespans_help')}
				/>
			{/if}
		{/if}
	</Section>

	<Section title={t('statistics.plugins')} description={t('statistics.plugins_help')}>
		<div class="flex flex-col gap-4">
			{#each PLUGINS as p (p.name)}
				{@const on = enabled(p.name) && installed(p)}
				<div
					class="border-base-300 rounded-box flex flex-col gap-3 border p-3"
					data-testid="stat-plugin-{p.name}"
				>
					<Toggle
						label={t(`statistics.plugin.${p.name}`)}
						checked={on}
						readonly={!canWrite || !installed(p)}
						description={installed(p)
							? t(`statistics.plugin.${p.name}.help`)
							: t('statistics.missing_module', { pkg: `collectd-mod-${p.name}` })}
						testid="stat-plugin-{p.name}-enable"
						onchange={(v) => setPlugin(p, v)}
					/>
					{#if on}
						{#if p.name === 'cpu'}
							<Toggle
								label={t('statistics.cpu.per_core')}
								uci="collectd.cpu.ReportByCpu"
								default={true}
								description={t('statistics.cpu.per_core_help')}
							/>
						{:else if p.name === 'interface'}
							<DynamicList
								label={t('statistics.interfaces')}
								uci="collectd.interface.Interface"
								validate={deviceName}
								placeholder="br-lan"
								description={t('statistics.interfaces_help')}
								testid="stat-interface-list"
							/>
							<Toggle
								label={t('statistics.exclude')}
								uci="collectd.interface.IgnoreSelected"
								description={t('statistics.exclude_help')}
							/>
						{:else if p.name === 'df'}
							<DynamicList
								label={t('statistics.mountpoints')}
								uci="collectd.df.MountPoint"
								validate={absPath}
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
							<Toggle
								label={t('statistics.exclude')}
								uci="collectd.df.IgnoreSelected"
								description={t('statistics.exclude_help')}
							/>
						{:else if p.name === 'ping'}
							<DynamicList
								label={t('statistics.ping_hosts')}
								uci="collectd.ping.Host"
								validate={hostOrIp}
								placeholder="1.1.1.1"
								description={t('statistics.ping_hosts_help')}
								testid="stat-ping-hosts"
							/>
							<TextField
								label={t('statistics.ping_ttl')}
								uci="collectd.ping.TTL"
								placeholder="255"
								validate={small}
							/>
							<TextField
								label={t('statistics.ping_interval')}
								uci="collectd.ping.Interval"
								validate={seconds}
								description={t('statistics.ping_interval_help')}
							/>
							<TextField
								label={t('statistics.ping_missed')}
								uci="collectd.ping.MaxMissed"
								placeholder="-1"
								validate={validators.integer(-1, 1000)}
								description={t('statistics.ping_missed_help')}
							/>
						{:else if p.name === 'thermal'}
							<DynamicList
								label={t('statistics.thermal_devices')}
								uci="collectd.thermal.Device"
								validate={deviceName}
								placeholder="thermal_zone0"
								description={t('statistics.thermal_devices_help')}
							/>
							<Toggle
								label={t('statistics.exclude')}
								uci="collectd.thermal.IgnoreSelected"
								description={t('statistics.exclude_help')}
							/>
						{/if}
					{/if}
				</div>
			{/each}
		</div>
	</Section>
{/if}
