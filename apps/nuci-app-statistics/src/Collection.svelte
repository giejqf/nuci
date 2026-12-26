<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- collectd's global options and the rrdtool storage plugin (uci collectd). -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DynamicList,
		Fields,
		formatBytes,
		getNuciContext,
		Loading,
		Section,
		Stat,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import type { Status } from './api';
	import { isOn, RRDTOOL, setPlugin } from './plugins';
	import { dataDir } from './validate';

	let { st }: { st: Status | null } = $props();
	const ctx = getNuciContext();
	const uci = ctx.uci;
	const writable = $derived(ctx.canWrite?.('collectd') ?? true);
	const storing = $derived(isOn(uci, RRDTOOL));
	const seconds = validators.integer(1, 31622400);
</script>

{#if !uci.isLoaded('collectd')}
	<Loading />
{:else}
	<Section title={t('statistics.collection')} description={t('statistics.collection_help')}>
		{#if !uci.getSection('collectd', 'globals')}
			<Alert kind="warning">
				{t('statistics.no_config')}
				{#snippet actions()}
					{#if writable}
						<Button
							onclick={() => uci.add('collectd', 'globals', 'globals', {})}
							testid="stat-create-config">{t('statistics.create_config')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{:else}
			<Fields>
				<TextField
					label={t('statistics.interval')}
					uci="collectd.globals.Interval"
					placeholder="30"
					validate={seconds}
					description={t('statistics.interval_help')}
					testid="stat-interval"
				/>
				<TextField
					label={t('statistics.hostname')}
					uci="collectd.globals.Hostname"
					placeholder={st?.hostname ?? ''}
					validate={validators.hostname}
					description={t('statistics.hostname_help')}
					testid="stat-hostname"
				/>
			</Fields>
		{/if}
	</Section>

	<Section title={t('statistics.storage')} description={t('statistics.storage_help')}>
		{#if st && !st.installed.includes('rrdtool')}
			<Alert kind="warning" testid="stat-no-rrdtool-module">
				{t('statistics.missing_module', { pkg: 'collectd-mod-rrdtool' })}
			</Alert>
		{:else}
			<Toggle
				label={t('statistics.store')}
				checked={storing}
				readonly={!writable || uci.busy}
				description={t('statistics.store_help')}
				testid="stat-plugin-rrdtool-enable"
				onchange={(on) => setPlugin(uci, RRDTOOL, on)}
			/>
			{#if storing}
				<Fields>
					<TextField
						label={t('statistics.datadir')}
						uci="collectd.rrdtool.DataDir"
						placeholder="/tmp/rrd"
						validate={dataDir}
						description={t('statistics.datadir_help')}
						testid="stat-datadir"
					/>
					<TextField
						label={t('statistics.rows')}
						uci="collectd.rrdtool.RRARows"
						placeholder="1200"
						validate={validators.integer(10, 100000)}
						description={t('statistics.rows_help')}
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
					<DynamicList
						label={t('statistics.timespans')}
						uci="collectd.rrdtool.RRATimespan"
						validate={seconds}
						placeholder="3600"
						description={t('statistics.timespans_help')}
					/>
				</Fields>
			{/if}
		{/if}
		{#if st?.datadir}
			<dl class="max-w-2xl">
				<Stat
					label={t('statistics.datadir_now')}
					value={st.datadir}
					testid="stat-datadir-now"
				/>
				<Stat
					label={t('statistics.stored')}
					value={t('statistics.stored_value', {
						files: st.files,
						size: formatBytes(st.bytes),
					})}
					testid="stat-stored"
				/>
			</dl>
		{/if}
	</Section>
{/if}
