<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Fields,
		getNuciContext,
		ListField,
		Section,
		SectionList,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { Plus } from '@lucide/svelte';
	import type { Services, Status } from './api';
	import Service from './Service.svelte';
	import { notifyFlags, path, plainWord, remoteHost, seconds, text, upsRef } from './validate';

	let { status, services }: { status: Status; services: Services } = $props();
	const { uci, canWrite } = getNuciContext();
	const { all, integer, port, required } = validators;

	const writable = $derived(canWrite?.('nut_monitor') ?? true);
	const targets = $derived([
		...uci.sections('nut_monitor', 'master'),
		...uci.sections('nut_monitor', 'slave'),
	]);
	const settings = $derived(!!uci.getSection('nut_monitor', 'upsmon'));
	const get = (option: string) => String(uci.get('nut_monitor', 'upsmon', option) ?? '');
	const create = () => uci.add('nut_monitor', 'upsmon', 'upsmon');
</script>

<Service
	target="monitor"
	{status}
	{services}
	running={status.monitor.running}
	enabled={status.monitor.enabled}
	blocked={!settings || !targets.length}
	description={t('nut.monitor_help')}
/>

{#if targets.length && !settings}
	<Alert kind="warning">
		{t('nut.monitor_incomplete')}
		{#snippet actions()}
			{#if writable}
				<Button size="xs" onclick={create} testid="nut-upsmon-create"
					>{t('nut.create')}</Button
				>
			{/if}
		{/snippet}
	</Alert>
{/if}

{#each ['master', 'slave'] as type (type)}
	<Section title={t(`nut.${type}`)} description={t(`nut.${type}_help`)}>
		<SectionList
			config="nut_monitor"
			{type}
			testid="nut-{type}"
			columns={[
				{ option: 'upsname', label: t('nut.ups_name') },
				{
					option: 'hostname',
					label: t('nut.server'),
					mono: true,
					format: (v, id) =>
						`${v ?? 'localhost'}:${uci.get('nut_monitor', id, 'port') ?? 3493}`,
				},
				{
					option: 'powervalue',
					label: t('nut.powervalue'),
					format: (v) => String(v ?? 1),
				},
				{ option: 'username', label: t('nut.username') },
			]}
			defaults={{ hostname: 'localhost', powervalue: '1' }}
			addLabel={t('nut.add_target')}
			editTitle={t('nut.target')}
			empty={t('nut.no_targets')}
			editor={target}
		/>
	</Section>
{/each}

<Section title={t('nut.monitor_settings')}>
	{#if settings}
		<Fields>
			<TextField
				label={t('nut.minsupplies')}
				description={t('nut.minsupplies_help')}
				uci="nut_monitor.upsmon.minsupplies"
				validate={integer(0, 1000)}
				placeholder="1"
			/>
			<TextField
				label={t('nut.pollfreq')}
				uci="nut_monitor.upsmon.pollfreq"
				validate={seconds}
				placeholder="5"
			/>
			<TextField
				label={t('nut.pollfreqalert')}
				uci="nut_monitor.upsmon.pollfreqalert"
				validate={seconds}
				placeholder="5"
			/>
			<TextField
				label={t('nut.hostsync')}
				description={t('nut.hostsync_help')}
				uci="nut_monitor.upsmon.hostsync"
				validate={seconds}
				placeholder="15"
			/>
			<TextField
				label={t('nut.deadtime')}
				description={t('nut.deadtime_help')}
				uci="nut_monitor.upsmon.deadtime"
				validate={seconds}
				placeholder="15"
			/>
			<TextField
				label={t('nut.runas')}
				uci="nut_monitor.upsmon.runas"
				validate={plainWord}
				placeholder="nutmon"
			/>
			<TextField
				label={t('nut.shutdowncmd')}
				description={t('nut.shutdowncmd_help')}
				uci="nut_monitor.upsmon.shutdowncmd"
				validate={text}
				placeholder="/usr/sbin/nutshutdown"
			/>
			<TextField
				label={t('nut.notifycmd')}
				uci="nut_monitor.upsmon.notifycmd"
				validate={text}
				placeholder="/usr/bin/upssched"
			/>
			<ListField
				label={t('nut.defaultnotify')}
				uci="nut_monitor.upsmon.defaultnotify"
				validate={notifyFlags}
				options={['SYSLOG', 'EXEC', 'IGNORE'].map((value) => ({
					value,
					label: t(`nut.notify_${value}`),
				}))}
				testid="nut-notify"
			/>
			{#if status.ssl.upsmon || get('certpath')}
				<TextField
					label={t('nut.certpath')}
					uci="nut_monitor.upsmon.certpath"
					validate={path}
					placeholder="/etc/ssl/certs"
				/>
				<Toggle label={t('nut.certverify')} uci="nut_monitor.upsmon.certverify" />
				<Toggle label={t('nut.forcessl')} uci="nut_monitor.upsmon.forcessl" />
			{/if}
		</Fields>
	{:else}
		<p>{t('nut.defaults')}</p>
		{#if writable && !targets.length}
			<div><Button icon={Plus} onclick={create}>{t('nut.create')}</Button></div>
		{/if}
	{/if}
</Section>

{#snippet target(id: string)}
	{@const at = `nut_monitor.${id}`}
	<Fields>
		<TextField
			label={t('nut.ups_name')}
			uci="{at}.upsname"
			validate={all(required, upsRef)}
			placeholder="ups"
			testid="nut-mon-upsname"
		/>
		<TextField
			label={t('nut.server')}
			description={t('nut.host_help')}
			uci="{at}.hostname"
			validate={all(required, remoteHost)}
			placeholder="localhost"
			testid="nut-mon-host"
		/>
		<TextField
			label={t('nut.port')}
			uci="{at}.port"
			validate={port}
			placeholder="3493"
			testid="nut-mon-port"
		/>
		<TextField
			label={t('nut.powervalue')}
			description={t('nut.powervalue_help')}
			uci="{at}.powervalue"
			validate={integer(0, 1000)}
			placeholder="1"
			testid="nut-mon-power"
		/>
		<TextField
			label={t('nut.username')}
			uci="{at}.username"
			validate={all(required, plainWord)}
			autocomplete="off"
			testid="nut-mon-user"
		/>
		<TextField
			label={t('nut.password')}
			uci="{at}.password"
			type="password"
			validate={all(required, plainWord)}
			autocomplete="new-password"
			testid="nut-mon-pass"
		/>
	</Fields>
{/snippet}
