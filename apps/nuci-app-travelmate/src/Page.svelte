<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Travelmate: connection state, Wi-Fi uplinks, settings and log (uci travelmate). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		Form,
		formatPercent,
		getNuciContext,
		ListField,
		Loading,
		LogView,
		Modal,
		poll,
		Section,
		Select,
		ServiceControls,
		Stat,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type LogLine,
		type ServiceAction,
	} from '@nuci/ui';
	import { Pencil, Plus, Radar, Trash2 } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { travelmateApi, type ScanResult, type TravelmateStatus } from './api';
	import * as x from './travelmate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(travelmateApi(host));
	const { all, required, integer } = validators;

	let status = $state<TravelmateStatus | null>(null);
	let log = $state<LogLine[]>([]);
	let tab = $state('uplinks');
	let busy = $state(false);
	let error = $state('');

	let uplink = $state<{ id: string | null; value: x.Uplink } | null>(null);
	let uplinkForm = $state<{ reveal(): boolean }>();
	let setup = $state<{ name: string; zone: string; metric: string } | null>(null);
	let setupForm = $state<{ reveal(): boolean }>();
	let scan = $state<{ radio: string; busy: boolean; results: ScanResult[] } | null>(null);

	const message = (e: unknown) => String((e as Error).message ?? e);
	const writable = $derived(host.uci.canWrite('travelmate'));
	/** An uplink is a Wi-Fi entry as well, and its interface lives in the network settings. */
	const canWifi = $derived(writable && uci.isLoaded('wireless'));
	const canSetup = $derived(canWifi && uci.isLoaded('network') && uci.isLoaded('firewall'));

	const runtime = $derived(
		status?.running && status.runtime ? x.parseRuntime(status.runtime) : null,
	);
	const radios = $derived(uci.sections('wireless', 'wifi-device').map((s) => s['.name']));
	const uplinks = $derived(
		uci.sections('travelmate', 'uplink').map((s) => {
			const id = s['.name'];
			const value = x.readUplink(uci, id);
			return { id, ...value, station: x.stationOf(uci, value) };
		}),
	);
	const interfaces = $derived(
		uci
			.sections('network', 'interface')
			.filter((s) => s.proto === 'dhcp' && !s.device)
			.map((s) => s['.name']),
	);
	const zones = $derived(uci.sections('firewall', 'zone').map((s) => asString(s.name as string)));

	const tabs = $derived([
		{ id: 'uplinks', label: t('app.travelmate.uplinks') },
		{ id: 'settings', label: t('app.travelmate.settings') },
		{ id: 'log', label: t('app.travelmate.log') },
	]);
	const STATES = {
		connected: 'success',
		portal: 'warning',
		offline: 'warning',
		searching: 'info',
		error: 'error',
		idle: 'neutral',
	} as const;

	const radioText = (radio: string) => {
		const band = asString(uci.get('wireless', radio, 'band'));
		return band ? `${radio} (${t(`wireless.bands.${band}`)})` : radio;
	};
	const encryptionText = (value: string) =>
		[...x.ENCRYPTIONS, 'unsupported'].includes(value) ? t(`wireless.enc.${value}`) : value;
	const isActive = (u: { device: string; ssid: string }) =>
		runtime?.state !== 'idle' && runtime?.device === u.device && runtime.ssid === u.ssid;

	async function refresh() {
		try {
			status = await api.status();
			if (tab === 'log') log = x.parseLog(await api.log());
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('travelmate').catch((e) => (error = message(e)));
		for (const config of ['wireless', 'network', 'firewall'])
			if (host.uci.canWrite(config)) host.uci.load(config).catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (tab === 'log') void refresh();
	});

	async function run(action: ServiceAction) {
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

	function saveUplink() {
		if (!uplink || !uplinkForm?.reveal()) return;
		x.saveUplink(uci, uplink.id, uplink.value);
		uplink = null;
	}

	function openSetup() {
		setup = {
			name: 'trm_wwan',
			zone: zones.includes('wan') ? 'wan' : (zones[0] ?? ''),
			metric: '100',
		};
	}

	function saveSetup() {
		if (!setup || !setupForm?.reveal()) return;
		x.stageInterface(uci, setup.name, setup.zone, setup.metric);
		toasts.info(t('app.travelmate.setup_staged'));
		setup = null;
	}

	async function runScan(radio: string) {
		scan = { radio, busy: true, results: [] };
		let results: ScanResult[] = [];
		try {
			results = (await api.scan(radio)).sort(
				(a, b) => (b.signal ?? -999) - (a.signal ?? -999),
			);
		} catch (e) {
			toasts.error(message(e));
		}
		// Closed, or started again for another radio meanwhile.
		if (scan?.radio === radio) scan = { radio, busy: false, results };
	}

	function choose(r: ScanResult) {
		if (!scan) return;
		uplink = {
			id: null,
			value: {
				...x.newUplink(scan.radio),
				ssid: r.ssid ?? '',
				encryption: x.scannedEncryption(r),
			},
		};
		scan = null;
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.travelmate.help')}>
	{#if status}
		<ServiceControls
			testid="travelmate"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-travelmate', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.enabled || !status.active || !status.iface}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if !status.iface}
			<Alert testid="travelmate-no-iface">
				{t('app.travelmate.no_interface')}
				{#snippet actions()}
					{#if canSetup}
						<Button size="xs" onclick={openSetup} testid="travelmate-setup-open"
							>{t('app.travelmate.setup')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{:else if !status.active}
			<Alert>{t('app.travelmate.inactive')}</Alert>
		{:else if !status.enabled}
			<Alert>{t('app.travelmate.no_boot')}</Alert>
		{/if}
		{#if runtime}
			<dl data-testid="travelmate-runtime">
				<Stat label={t('app.travelmate.state')}>
					<Badge kind={STATES[runtime.state]}
						>{t(`app.travelmate.state_${runtime.state}`)}</Badge
					>
				</Stat>
				{#if runtime.ssid}
					<Stat label={t('wireless.ssid')} value={runtime.ssid} />
					<Stat label={t('app.travelmate.radio')} value={radioText(runtime.device)} />
				{/if}
				{#if runtime.quality !== null}
					<Stat
						label={t('app.travelmate.quality')}
						value={formatPercent(runtime.quality / 100)}
					/>
				{/if}
				{#if runtime.mac}<Stat label={t('app.travelmate.mac')} value={runtime.mac} />{/if}
				{#if runtime.subnet}
					<Stat label={t('app.travelmate.subnet')} value={runtime.subnet} />
				{/if}
				<Stat label={t('app.travelmate.version')} value={runtime.version} />
			</dl>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('travelmate')}
	<Tabs {tabs} bind:active={tab}>
		{#snippet children(current)}
			{#if current === 'uplinks'}
				<Section
					title={t('app.travelmate.uplinks')}
					description={t('app.travelmate.uplinks_help')}
				>
					{#if writable && !canWifi && !host.uci.canWrite('wireless')}
						<Alert>{t('app.travelmate.need_wifi')}</Alert>
					{/if}
					<DataTable
						testid="travelmate-uplinks"
						rows={uplinks}
						rowKey={(u) => u.id}
						empty={t('app.travelmate.no_uplinks')}
						columns={[
							{ key: 'ssid', label: t('wireless.ssid') },
							{ key: 'device', label: t('app.travelmate.radio') },
							...(canWifi
								? [{ key: 'encryption', label: t('wireless.encryption') }]
								: []),
							{ key: 'status', label: t('app.travelmate.state') },
							...(canWifi
								? [{ key: 'actions', label: '', align: 'right' as const }]
								: []),
						]}
					>
						{#snippet cell(u, column)}
							{#if column.key === 'ssid'}{u.ssid || t('wireless.hidden_ssid')}
							{:else if column.key === 'device'}{radioText(u.device)}
							{:else if column.key === 'encryption'}
								{u.station ? encryptionText(u.encryption) : '—'}
							{:else if column.key === 'status'}
								{#if !u.enabled}<Badge>{t('app.travelmate.off')}</Badge>
								{:else if canWifi && !u.station}
									<Badge kind="warning">{t('app.travelmate.incomplete')}</Badge>
								{:else if isActive(u)}
									<Badge kind="success">{t('app.travelmate.in_use')}</Badge>
								{:else}<Badge>{t('app.travelmate.ready')}</Badge>{/if}
							{:else}
								<Button
									kind="ghost"
									size="xs"
									icon={Pencil}
									label={t('ui.edit_entry', { name: u.ssid })}
									onclick={() =>
										(uplink = { id: u.id, value: x.readUplink(uci, u.id) })}
								/>
								<Button
									kind="ghost-danger"
									size="xs"
									icon={Trash2}
									label={t('ui.delete_entry', { name: u.ssid })}
									onclick={() => x.removeUplink(uci, u.id)}
								/>
							{/if}
						{/snippet}
					</DataTable>
					{#if canWifi && radios.length}
						<div class="flex flex-wrap gap-2">
							<Button
								icon={Plus}
								onclick={() =>
									(uplink = { id: null, value: x.newUplink(radios[0]!) })}
								testid="travelmate-uplink-add"
								>{t('app.travelmate.add_uplink')}</Button
							>
							<Button
								kind="ghost"
								icon={Radar}
								onclick={() => runScan(radios[0]!)}
								testid="travelmate-scan">{t('wireless.scan')}</Button
							>
						</div>
					{:else if canWifi}
						<Alert>{t('app.travelmate.no_radios')}</Alert>
					{/if}
				</Section>
			{:else if current === 'settings'}
				{@const at = `travelmate.${x.GLOBAL}`}
				<Section title={t('app.travelmate.connection')}>
					<Fields>
						<Toggle
							label={t('app.travelmate.enabled')}
							uci="{at}.trm_enabled"
							testid="travelmate-enabled"
						/>
						{#if uci.isLoaded('network')}
							<Select
								label={t('app.travelmate.interface')}
								uci="{at}.trm_iface"
								options={interfaces.map((value) => ({ value, label: value }))}
								placeholder={t('app.travelmate.not_set')}
								description={t('app.travelmate.interface_help')}
								testid="travelmate-iface"
							/>
						{:else}
							<TextField
								label={t('app.travelmate.interface')}
								uci="{at}.trm_iface"
								validate={x.interfaceName}
								description={t('app.travelmate.interface_help')}
								testid="travelmate-iface"
							/>
						{/if}
						{#if radios.length}
							<ListField
								label={t('app.travelmate.radios')}
								values={asString(uci.get('travelmate', x.GLOBAL, 'trm_radio'))
									.split(/\s+/)
									.filter(Boolean)}
								options={radios.map((value) => ({
									value,
									label: radioText(value),
								}))}
								readonly={!writable || uci.busy}
								description={t('app.travelmate.radios_help')}
								onchange={(v) =>
									uci.set(
										'travelmate',
										x.GLOBAL,
										'trm_radio',
										v.join(' ') || null,
									)}
							/>
						{/if}
						<Toggle
							label={t('app.travelmate.proactive')}
							uci="{at}.trm_proactive"
							description={t('app.travelmate.proactive_help')}
						/>
						<Toggle
							label={t('app.travelmate.randomize')}
							uci="{at}.trm_randomize"
							description={t('app.travelmate.randomize_help')}
						/>
					</Fields>
					{#if canSetup}
						<div>
							<Button icon={Plus} onclick={openSetup}
								>{t('app.travelmate.setup')}</Button
							>
						</div>
					{/if}
				</Section>
				<Section title={t('app.travelmate.checks')}>
					<Fields>
						<Toggle
							label={t('app.travelmate.captive')}
							uci="{at}.trm_captive"
							default={true}
							description={t('app.travelmate.captive_help')}
						/>
						<Toggle
							label={t('app.travelmate.netcheck')}
							uci="{at}.trm_netcheck"
							description={t('app.travelmate.netcheck_help')}
						/>
						<TextField
							label={t('app.travelmate.captive_url')}
							uci="{at}.trm_captiveurl"
							validate={x.httpUrl}
							placeholder="http://detectportal.firefox.com"
							testid="travelmate-captive-url"
						/>
						<TextField
							label={t('app.travelmate.min_quality')}
							uci="{at}.trm_minquality"
							validate={integer(1, 100)}
							placeholder="35"
							testid="travelmate-minquality"
						/>
						<TextField
							label={t('app.travelmate.max_retry')}
							uci="{at}.trm_maxretry"
							validate={integer(0, 100)}
							placeholder="3"
							description={t('app.travelmate.max_retry_help')}
						/>
						<TextField
							label={t('app.travelmate.max_wait')}
							uci="{at}.trm_maxwait"
							validate={integer(20, 600)}
							placeholder="30"
						/>
						<TextField
							label={t('app.travelmate.timeout')}
							uci="{at}.trm_timeout"
							validate={integer(20, 3600)}
							placeholder="60"
						/>
						<Toggle label={t('app.travelmate.debug')} uci="{at}.trm_debug" />
					</Fields>
				</Section>
				<Section
					title={t('app.travelmate.open_networks')}
					description={t('app.travelmate.open_networks_help')}
				>
					<Fields>
						<Toggle
							label={t('app.travelmate.autoadd')}
							uci="{at}.trm_autoadd"
							testid="travelmate-autoadd"
						/>
						<TextField
							label={t('app.travelmate.max_autoadd')}
							uci="{at}.trm_maxautoadd"
							validate={integer(0, 100)}
							placeholder="5"
							description={t('app.travelmate.max_autoadd_help')}
						/>
						<DynamicList
							label={t('app.travelmate.ssid_filter')}
							uci="{at}.trm_ssidfilter"
							validate={x.ssidPattern}
							placeholder="Printer*"
							description={t('app.travelmate.ssid_filter_help')}
						/>
						<Toggle
							label={t('app.travelmate.eviltwin')}
							uci="{at}.trm_eviltwin"
							description={t('app.travelmate.eviltwin_help')}
						/>
					</Fields>
				</Section>
			{:else}
				<Section title={t('app.travelmate.log')}>
					<LogView lines={log} filename="travelmate.txt" testid="travelmate-log" />
				</Section>
			{/if}
		{/snippet}
	</Tabs>
{/if}

<Modal
	bind:open={() => uplink !== null, (open) => (uplink = open ? uplink : null)}
	title={t(uplink?.id ? 'app.travelmate.uplink' : 'app.travelmate.add_uplink')}
	testid="travelmate-uplink-editor"
>
	{#if uplink}
		{@const id = uplink.id}
		<Form bind:this={uplinkForm} onsubmit={saveUplink}>
			<Fields>
				<TextField
					label={t('wireless.ssid')}
					bind:value={uplink.value.ssid}
					validate={all(required, x.ssid, () =>
						uplink && x.isDuplicate(uci, id, uplink.value)
							? 'app.travelmate.err_duplicate'
							: null,
					)}
					testid="travelmate-uplink-ssid"
				/>
				<Select
					label={t('app.travelmate.radio')}
					bind:value={uplink.value.device}
					options={radios.map((value) => ({ value, label: radioText(value) }))}
					testid="travelmate-uplink-radio"
				/>
				<Select
					label={t('wireless.encryption')}
					bind:value={uplink.value.encryption}
					options={x.ENCRYPTIONS.map((value) => ({
						value,
						label: encryptionText(value),
					}))}
					testid="travelmate-uplink-encryption"
				/>
				{#if x.needsKey(uplink.value.encryption)}
					<TextField
						label={t('wireless.key')}
						bind:value={uplink.value.key}
						type="password"
						validate={all(required, x.wifiKey)}
						testid="travelmate-uplink-key"
					/>
				{/if}
				<TextField
					label={t('app.travelmate.bssid')}
					bind:value={uplink.value.bssid}
					validate={x.macaddr}
					placeholder="00:11:22:33:44:55"
					description={t('app.travelmate.bssid_help')}
				/>
				<TextField
					label={t('app.travelmate.own_mac')}
					bind:value={uplink.value.macaddr}
					validate={x.macaddr}
					placeholder="00:11:22:33:44:55"
					description={t('app.travelmate.own_mac_help')}
				/>
				<Select
					label={t('app.travelmate.script')}
					bind:value={uplink.value.script}
					options={[
						{ value: '', label: t('app.travelmate.no_script') },
						...(status?.scripts ?? []).map((value) => ({
							value,
							label: value.slice(value.lastIndexOf('/') + 1),
						})),
					]}
					description={t('app.travelmate.script_help')}
				/>
				{#if uplink.value.script}
					<TextField
						label={t('app.travelmate.script_args')}
						bind:value={uplink.value.script_args}
						description={t('app.travelmate.script_args_help')}
					/>
				{/if}
				<TextField
					label={t('app.travelmate.revive')}
					bind:value={uplink.value.revive}
					validate={integer(0, 1440)}
					placeholder="0"
					description={t('app.travelmate.revive_help')}
				/>
				<Toggle
					label={t('app.travelmate.uplink_enabled')}
					bind:checked={uplink.value.enabled}
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (uplink = null)}>{t('ui.cancel')}</Button>
		<Button kind="primary" onclick={saveUplink} testid="travelmate-uplink-done"
			>{t('ui.done')}</Button
		>
	{/snippet}
</Modal>

<Modal
	bind:open={() => setup !== null, (open) => (setup = open ? setup : null)}
	title={t('app.travelmate.setup')}
	testid="travelmate-setup"
>
	{#if setup}
		<p class="mb-3 text-sm">{t('app.travelmate.setup_help')}</p>
		<Form bind:this={setupForm} onsubmit={saveSetup}>
			<Fields>
				<TextField
					label={t('app.travelmate.setup_name')}
					bind:value={setup.name}
					validate={all(required, x.interfaceName)}
					testid="travelmate-setup-name"
				/>
				<Select
					label={t('app.travelmate.setup_zone')}
					bind:value={setup.zone}
					options={zones.map((value) => ({ value, label: value }))}
					testid="travelmate-setup-zone"
				/>
				<TextField
					label={t('app.travelmate.setup_metric')}
					bind:value={setup.metric}
					validate={integer(0, 65535)}
					description={t('app.travelmate.setup_metric_help')}
					testid="travelmate-setup-metric"
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (setup = null)}>{t('ui.cancel')}</Button>
		<Button kind="primary" onclick={saveSetup} testid="travelmate-setup-done"
			>{t('ui.done')}</Button
		>
	{/snippet}
</Modal>

<Modal
	bind:open={() => scan !== null, (open) => (scan = open ? scan : null)}
	title={t('app.travelmate.scan_title')}
	testid="travelmate-scan-dialog"
>
	{#if scan}
		{#if radios.length > 1}
			<Select
				label={t('app.travelmate.radio')}
				value={scan.radio}
				options={radios.map((value) => ({ value, label: radioText(value) }))}
				onchange={runScan}
			/>
		{/if}
		{#if scan.busy}<Loading />
		{:else}
			<DataTable
				rows={scan.results}
				rowKey={(r) => r.bssid}
				empty={t('wireless.scan_empty')}
				columns={[
					{ key: 'ssid', label: t('wireless.ssid') },
					{ key: 'channel', label: t('wireless.channel') },
					{ key: 'signal', label: t('app.travelmate.signal') },
					{ key: 'encryption', label: t('wireless.encryption') },
					{ key: 'actions', label: '', align: 'right' },
				]}
			>
				{#snippet cell(r, column)}
					{@const encryption = x.scannedEncryption(r)}
					{#if column.key === 'ssid'}{r.ssid || t('wireless.hidden_ssid')}
					{:else if column.key === 'signal'}{r.signal == null ? '—' : `${r.signal} dBm`}
					{:else if column.key === 'encryption'}{encryptionText(encryption)}
					{:else if column.key === 'actions'}
						{#if r.ssid && encryption !== 'unsupported'}
							<Button
								size="xs"
								onclick={() => choose(r)}
								testid="travelmate-scan-{r.ssid}">{t('ui.add')}</Button
							>
						{/if}
					{:else}{r.channel ?? '—'}{/if}
				{/snippet}
			</DataTable>
		{/if}
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (scan = null)}>{t('ui.close')}</Button>
		<Button icon={Radar} disabled={scan?.busy} onclick={() => scan && runScan(scan.radio)}
			>{t('wireless.rescan')}</Button
		>
	{/snippet}
</Modal>
