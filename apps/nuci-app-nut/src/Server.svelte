<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DynamicList,
		Fields,
		getNuciContext,
		ListField,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { Plus } from '@lucide/svelte';
	import type { Services, Status } from './api';
	import Service from './Service.svelte';
	import {
		driverKind,
		path,
		plainWord,
		quote,
		seconds,
		text,
		unquote,
		upsName,
		usbId,
	} from './validate';

	let { status, services }: { status: Status; services: Services } = $props();
	const { uci, canWrite } = getNuciContext();
	const { all, integer, ipaddr, port, required } = validators;

	const writable = $derived(canWrite?.('nut_server') ?? true);
	const drivers = $derived(uci.sections('nut_server', 'driver'));
	const get = (section: string, option: string) =>
		String(uci.get('nut_server', section, option) ?? '');
	const kind = (id: string) => driverKind(get(id, 'driver') || 'usbhid-ups');
	const modes = [
		{ value: '', label: t('nut.default') },
		{ value: 'yes', label: t('nut.sync_yes') },
		{ value: 'no', label: t('nut.sync_no') },
		{ value: 'auto', label: t('nut.sync_auto') },
	];
	const role = (v: unknown) =>
		v === 'master' || v === 'slave' ? t(`nut.role_${v}`) : String(v ?? '') || '—';
	const words = (v: unknown) =>
		Array.isArray(v)
			? v.map(String)
			: String(v ?? '')
					.split(/\s+/)
					.filter(Boolean);
	const commands = (v: unknown) => words(v).join(', ') || '—';
	const actions = (v: unknown) =>
		words(v)
			.map((a) => (['set', 'fsd'].includes(a) ? t(`nut.action_${a}`) : a))
			.join(', ') || '—';
</script>

<Service
	target="server"
	{status}
	{services}
	running={status.server.running}
	enabled={status.server.enabled}
	blocked={!drivers.length}
	description={t('nut.server_help')}
/>

{#if !status.drivers.length}
	<Alert kind="warning">{t('nut.no_driver_packages')}</Alert>
{/if}

<Section title={t('nut.drivers')} description={t('nut.drivers_help')}>
	<SectionList
		config="nut_server"
		type="driver"
		testid="nut-driver"
		named={{ label: t('nut.ups_name'), placeholder: 'ups', validate: upsName }}
		columns={[
			{ option: '.name', label: t('nut.ups_name') },
			{ option: 'driver', label: t('nut.driver') },
			{ option: 'port', label: t('nut.device'), mono: true },
			{
				option: 'desc',
				label: t('nut.desc'),
				format: (v) => unquote(String(v ?? '')) || '—',
			},
		]}
		defaults={{ driver: status.drivers[0] ?? 'usbhid-ups', port: 'auto' }}
		addLabel={t('nut.add_driver')}
		editTitle={t('nut.ups')}
		empty={t('nut.no_drivers')}
		editor={driver}
	/>
</Section>

<Section title={t('nut.users')} description={t('nut.users_help')}>
	<SectionList
		config="nut_server"
		type="user"
		testid="nut-user"
		columns={[
			{ option: 'username', label: t('nut.username') },
			{ option: 'upsmon', label: t('nut.role'), format: role },
			{ option: 'actions', label: t('nut.actions'), format: actions },
			{ option: 'instcmd', label: t('nut.instcmd'), format: commands },
		]}
		defaults={{ upsmon: 'master' }}
		addLabel={t('nut.add_user')}
		editTitle={t('nut.user')}
		empty={t('nut.no_users')}
		editor={user}
	/>
</Section>

<Section title={t('nut.listen')} description={t('nut.listen_help')}>
	<SectionList
		config="nut_server"
		type="listen_address"
		testid="nut-listen"
		columns={[
			{ option: 'address', label: t('nut.address'), mono: true },
			{ option: 'port', label: t('nut.port'), mono: true, format: (v) => String(v ?? 3493) },
		]}
		addLabel={t('nut.add_listen')}
		editTitle={t('nut.listen_entry')}
		empty={t('nut.no_listen')}
		editor={listen}
	/>
</Section>

<Section title={t('nut.server_settings')}>
	{#if uci.getSection('nut_server', 'upsd')}
		<Fields>
			<TextField
				label={t('nut.maxage')}
				description={t('nut.maxage_help')}
				uci="nut_server.upsd.maxage"
				validate={seconds}
				placeholder="15"
			/>
			<TextField
				label={t('nut.maxconn')}
				uci="nut_server.upsd.maxconn"
				validate={integer(1, 65535)}
			/>
			<TextField
				label={t('nut.runas')}
				uci="nut_server.upsd.runas"
				validate={plainWord}
				placeholder="nut"
			/>
			<TextField
				label={t('nut.statepath')}
				uci="nut_server.upsd.statepath"
				validate={path}
				placeholder="/var/run/nut"
			/>
			{#if status.ssl.upsd || get('upsd', 'certfile')}
				<TextField
					label={t('nut.certfile')}
					description={t('nut.certfile_help')}
					uci="nut_server.upsd.certfile"
					validate={path}
					placeholder="/etc/nut/upsd.pem"
				/>
			{/if}
		</Fields>
	{:else}
		{@render defaults('upsd')}
	{/if}
</Section>

<Section title={t('nut.driver_settings')}>
	{#if uci.getSection('nut_server', 'driver_global')}
		<Fields>
			<TextField
				label={t('nut.pollinterval')}
				uci="nut_server.driver_global.pollinterval"
				validate={seconds}
				placeholder="2"
			/>
			<TextField
				label={t('nut.maxstartdelay')}
				uci="nut_server.driver_global.maxstartdelay"
				validate={seconds}
				placeholder="75"
			/>
			<TextField
				label={t('nut.maxretry')}
				uci="nut_server.driver_global.maxretry"
				validate={integer(0, 1000)}
				placeholder="1"
			/>
			<TextField
				label={t('nut.retrydelay')}
				uci="nut_server.driver_global.retrydelay"
				validate={seconds}
				placeholder="5"
			/>
			<Select
				label={t('nut.synchronous')}
				uci="nut_server.driver_global.synchronous"
				options={modes}
			/>
		</Fields>
	{:else}
		{@render defaults('driver_global')}
	{/if}
</Section>

{#snippet defaults(name: string)}
	<p>{t('nut.defaults')}</p>
	{#if writable}
		<div>
			<Button
				icon={Plus}
				onclick={() => uci.add('nut_server', name, name)}
				testid="nut-{name}-create">{t('nut.create')}</Button
			>
		</div>
	{/if}
{/snippet}

{#snippet phrase(id: string, option: string)}
	<TextField
		label={t(`nut.${option}`)}
		value={unquote(get(id, option))}
		validate={text}
		readonly={!writable}
		onchange={(v) => !text(v) && uci.set('nut_server', id, option, quote(v))}
		testid="nut-driver-{option}"
	/>
{/snippet}

{#snippet driver(id: string)}
	{@const at = `nut_server.${id}`}
	<Fields>
		<Select
			label={t('nut.driver')}
			description={t('nut.driver_help')}
			uci="{at}.driver"
			options={status.drivers.map((value) => ({ value, label: value }))}
			placeholder="usbhid-ups"
			testid="nut-driver-type"
		/>
		<TextField
			label={t('nut.device')}
			description={t('nut.device_help')}
			uci="{at}.port"
			validate={all(required, plainWord)}
			placeholder="auto"
			testid="nut-driver-port"
		/>
		{@render phrase(id, 'desc')}
		{#if kind(id).usb}
			<TextField
				label={t('nut.vendorid')}
				description={t('nut.usb_help')}
				uci="{at}.vendorid"
				validate={usbId}
				placeholder="051d"
			/>
			<TextField
				label={t('nut.productid')}
				uci="{at}.productid"
				validate={usbId}
				placeholder="0002"
			/>
			{@render phrase(id, 'vendor')}
			{@render phrase(id, 'product')}
			{@render phrase(id, 'serial')}
			<TextField label={t('nut.bus')} uci="{at}.bus" validate={plainWord} placeholder="001" />
			<TextField
				label={t('nut.pollfreq')}
				uci="{at}.pollfreq"
				validate={seconds}
				placeholder="30"
			/>
			<TextField label={t('nut.maxreport')} uci="{at}.maxreport" validate={integer(0, 1)} />
			<TextField
				label={t('nut.interruptsize')}
				uci="{at}.interruptsize"
				validate={integer(0, 4096)}
			/>
			<Toggle label={t('nut.interruptonly')} uci="{at}.interruptonly" />
		{/if}
		{#if kind(id).snmp}
			<TextField
				label={t('nut.community')}
				uci="{at}.community"
				validate={plainWord}
				placeholder="public"
				testid="nut-driver-community"
			/>
			<Select
				label={t('nut.snmp_version')}
				uci="{at}.snmp_version"
				options={['v1', 'v2c', 'v3'].map((value) => ({ value, label: value }))}
				default="v1"
			/>
			<TextField
				label={t('nut.snmp_retries')}
				uci="{at}.snmp_retries"
				validate={integer(0, 100)}
				placeholder="5"
			/>
			<TextField
				label={t('nut.snmp_timeout')}
				uci="{at}.snmp_timeout"
				validate={seconds}
				placeholder="1"
			/>
			<Toggle label={t('nut.notransferoids')} uci="{at}.notransferoids" />
		{/if}
		{@render phrase(id, 'mfr')}
		{@render phrase(id, 'model')}
		<TextField
			label={t('nut.offdelay')}
			description={t('nut.offdelay_help')}
			uci="{at}.offdelay"
			validate={seconds}
			placeholder="20"
		/>
		<TextField
			label={t('nut.ondelay')}
			description={t('nut.ondelay_help')}
			uci="{at}.ondelay"
			validate={seconds}
			placeholder="30"
		/>
		<TextField
			label={t('nut.sdorder')}
			description={t('nut.sdorder_help')}
			uci="{at}.sdorder"
			validate={(v) => (v === '-1' ? null : integer(0, 100)(v))}
			placeholder="0"
		/>
		<TextField label={t('nut.sdtime')} uci="{at}.sdtime" validate={seconds} />
		<TextField
			label={t('nut.maxstartdelay')}
			uci="{at}.maxstartdelay"
			validate={seconds}
			placeholder="45"
		/>
		<Select label={t('nut.synchronous')} uci="{at}.synchronous" options={modes} />
		<Toggle
			label={t('nut.ignorelb')}
			description={t('nut.ignorelb_help')}
			uci="{at}.ignorelb"
		/>
		<Toggle label={t('nut.nolock')} description={t('nut.nolock_help')} uci="{at}.nolock" />
		{#if !kind(id).snmp}
			<Toggle
				label={t('nut.usb_serial')}
				description={t('nut.usb_serial_help')}
				uci="{at}.enable_usb_serial"
			/>
		{/if}
	</Fields>
{/snippet}

{#snippet user(id: string)}
	{@const at = `nut_server.${id}`}
	<Fields>
		<TextField
			label={t('nut.username')}
			uci="{at}.username"
			validate={all(required, plainWord)}
			autocomplete="off"
			testid="nut-user-name"
		/>
		<TextField
			label={t('nut.password')}
			uci="{at}.password"
			type="password"
			validate={all(required, plainWord)}
			autocomplete="new-password"
			testid="nut-user-password"
		/>
		<Select
			label={t('nut.role')}
			description={t('nut.role_help')}
			uci="{at}.upsmon"
			options={[
				{ value: '', label: t('nut.role_none') },
				{ value: 'master', label: t('nut.role_master') },
				{ value: 'slave', label: t('nut.role_slave') },
			]}
			testid="nut-user-role"
		/>
		<ListField
			label={t('nut.actions')}
			uci="{at}.actions"
			options={[
				{ value: 'set', label: t('nut.action_set') },
				{ value: 'fsd', label: t('nut.action_fsd') },
			]}
			testid="nut-user-actions"
		/>
		<DynamicList
			label={t('nut.instcmd')}
			description={t('nut.instcmd_help')}
			uci="{at}.instcmd"
			validate={plainWord}
			placeholder="test.battery.start"
			testid="nut-user-instcmd"
		/>
	</Fields>
{/snippet}

{#snippet listen(id: string)}
	{@const at = `nut_server.${id}`}
	<Fields>
		<TextField
			label={t('nut.address')}
			description={t('nut.address_help')}
			uci="{at}.address"
			validate={all(required, ipaddr)}
			placeholder="192.168.1.1"
			testid="nut-listen-addr"
		/>
		<TextField
			label={t('nut.port')}
			uci="{at}.port"
			validate={port}
			placeholder="3493"
			testid="nut-listen-port"
		/>
	</Fields>
{/snippet}
