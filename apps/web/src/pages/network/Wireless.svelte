<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Wireless: radios, wireless networks, scan + join, associated stations. -->
<script lang="ts">
	import { Eye, Pencil, Plus, Radar, Settings2, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { type ScanResult, type WifiStation, type WirelessRadio } from '@nuci/rpc';
	import {
		Alert,
		asString,
		Badge,
		Button,
		DataTable,
		errorText,
		Fields,
		Form,
		formatDuration,
		Loading,
		Modal,
		Page,
		poll,
		Section,
		Select,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { setZone, zoneOf, zones } from '../../lib/firewall';
	import { rpc, uci } from '../../lib/services';
	import { fixed } from '../../lib/number';
	import { session } from '../../lib/session.svelte';
	import { remember } from '../../lib/undo';
	import {
		CHANNELS,
		countryError,
		encryptionLabel,
		HTMODES,
		keyError,
		needsKey,
		ssidError,
	} from '../../lib/wifi';
	import { wifiEncryptions } from '../system/setup';

	let status = $state<Record<string, WirelessRadio>>({});
	let stations = $state<WifiStation[]>([]);
	let error = $state('');
	let radioEdit = $state<string | null>(null);
	let ifaceEdit = $state<{ name: string; isNew: boolean } | null>(null);
	/** Puts back an entry's options when its dialog is cancelled. */
	let undo = () => {};
	let scanRadio = $state<string | null>(null);
	let scanning = $state(false);
	let results = $state<ScanResult[]>([]);
	let join = $state<{ radio: string; ssid: string; bssid: string; encryption: string } | null>(
		null,
	);
	let joinKey = $state('');
	let joinNet = $state('wwan');
	let joinZone = $state('wan');
	let radioForm = $state<{ reveal(): boolean }>();
	let ifaceForm = $state<{ reveal(): boolean }>();
	let joinForm = $state<{ reveal(): boolean }>();

	const writable = $derived(session.canWriteUci('wireless'));
	const radios = $derived(uci.sections('wireless', 'wifi-device'));
	const ifacesOf = (radio: string) =>
		uci.sections('wireless', 'wifi-iface').filter((i) => i.device === radio);
	const networks = $derived(
		uci
			.sections('network', 'interface')
			.map((i) => i['.name'])
			.filter((n) => n !== 'loopback'),
	);
	/** The offered values, and the stored one if it is something else. */
	const encryptionOptions = (stored: unknown) => {
		const offered = ['none', 'psk2', 'psk-mixed', 'sae', 'sae-mixed', 'owe'];
		if (stored && !offered.includes(String(stored))) offered.push(String(stored));
		return offered.map((e) => ({ value: e, label: encryptionLabel(e) }));
	};
	const modeOptions = (stored: unknown) => {
		const offered = ['ap', 'sta'];
		if (stored && !offered.includes(String(stored))) offered.push(String(stored));
		return offered.map((m) => ({ value: m, label: t(`wireless.modes.${m}`) }));
	};
	/** Meshes have an ID instead of an SSID. */
	const nameOf = (i: Record<string, unknown>) => String(i.ssid ?? i.mesh_id ?? '—');

	async function refresh() {
		try {
			const [st, sta] = await Promise.all([
				rpc.network.wireless(),
				rpc.nuci.wifi.stations().catch(() => []),
			]);
			status = st;
			stations = sta;
		} catch (e) {
			error = errorText(e);
		}
	}

	onMount(() => {
		uci.load('wireless', 'network', 'firewall').catch((e) => (error = errorText(e)));
		return poll(refresh, 5000);
	});

	function addIface(radio: string) {
		const name = uci.add(
			'wireless',
			'wifi-iface',
			undefined,
			{
				device: radio,
				mode: 'ap',
				ssid: 'OpenWrt',
				network: 'lan',
				encryption: wifiEncryptions(uci.get('wireless', radio, 'band'))[0]!,
			},
			{ draft: true },
		);
		ifaceEdit = { name, isNew: true };
	}

	function closeIface(cancel: boolean) {
		if (!cancel && ifaceForm && !ifaceForm.reveal()) return;
		if (ifaceEdit?.isNew) {
			if (cancel) uci.remove('wireless', ifaceEdit.name);
			else uci.confirmDraft('wireless', ifaceEdit.name);
		} else if (cancel) undo();
		ifaceEdit = null;
	}

	function editIface(name: string) {
		undo = remember(uci, 'wireless', name);
		ifaceEdit = { name, isNew: false };
	}

	function editRadio(name: string) {
		undo = remember(uci, 'wireless', name);
		radioEdit = name;
	}

	function closeRadio(cancel: boolean) {
		if (!cancel && radioForm && !radioForm.reveal()) return;
		if (cancel) undo();
		radioEdit = null;
	}

	/** Channel and width of the old band mean nothing (or something else) in the new one. */
	function changeBand(radio: string, band: string) {
		const channel = String(uci.get('wireless', radio, 'channel') ?? 'auto');
		if (!CHANNELS[band]?.includes(Number(channel)))
			uci.set('wireless', radio, 'channel', 'auto');
		if (!HTMODES[band]?.includes(String(uci.get('wireless', radio, 'htmode') ?? '')))
			uci.set('wireless', radio, 'htmode', HTMODES[band]?.[0] ?? null);
	}

	// Leaving the page with the add dialog open discards the draft.
	$effect(() => () => {
		if (ifaceEdit?.isNew) uci.remove('wireless', ifaceEdit.name);
	});

	async function scan(radio: string) {
		scanRadio = radio;
		scanning = true;
		results = [];
		try {
			results = (await rpc.nuci.wifi.scan(radio)).sort(
				(a, b) => (b.signal ?? -999) - (a.signal ?? -999),
			);
		} catch (e) {
			toasts.error(errorText(e));
		} finally {
			scanning = false;
		}
	}

	function encOf(r: ScanResult): string {
		const e = r.encryption;
		if (!e?.enabled) return 'none';
		const auth = e.authentication ?? [];
		if (auth.includes('sae')) return auth.includes('psk') ? 'sae-mixed' : 'sae';
		if (auth.includes('owe')) return 'owe';
		if (auth.includes('psk')) return (e.wpa ?? []).includes(2) ? 'psk2' : 'psk';
		return 'unsupported';
	}

	function startJoin(r: ScanResult) {
		join = { radio: scanRadio!, ssid: r.ssid ?? '', bssid: r.bssid, encryption: encOf(r) };
		joinKey = '';
		scanRadio = null;
	}

	function doJoin() {
		if (!join || !joinForm?.reveal()) return;
		if (!uci.getSection('network', joinNet))
			uci.add('network', 'interface', joinNet, { proto: 'dhcp' });
		if (joinZone && zoneOf(uci, joinNet) !== joinZone) setZone(uci, joinNet, joinZone);
		uci.add('wireless', 'wifi-iface', undefined, {
			device: join.radio,
			mode: 'sta',
			network: joinNet,
			ssid: join.ssid,
			encryption: join.encryption,
			...(needsKey(join.encryption) ? { key: joinKey } : {}),
		});
		toasts.info(t('wireless.join_staged', { ssid: join.ssid }));
		join = null;
	}

	const radioStatus = (r: string) => status[r];
	const ifaceUp = (r: string, s: string) =>
		radioStatus(r)?.interfaces?.find((i) => i.section === s);
	const signal = (dbm?: number) => (dbm == null ? '—' : `${dbm} dBm`);
</script>

<Page title={t('wireless.title')} description={t('wireless.description')} readonly={!writable}>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if !uci.isLoaded('wireless')}
		{#if !error}<Loading />{/if}
	{:else if !radios.length}
		<Section
			><p class="text-base-content/70 text-sm" data-testid="no-radios">
				{t('overview.no_wireless')}
			</p></Section
		>
	{/if}
	{#each radios as r (r['.name'])}
		{@const radio = r['.name']}
		{@const st = radioStatus(radio)}
		<Section
			title={radio}
			description={t('wireless.summary', {
				band: r.band ? t(`wireless.bands.${String(r.band)}`) : '—',
				channel: String(r.channel ?? 'auto'),
				htmode: String(r.htmode ?? '—'),
				country: String(r.country ?? '—'),
			})}
			testid="radio-{radio}"
		>
			{#snippet actions()}
				<Badge kind={st?.up ? 'success' : 'neutral'}
					>{st?.up ? t('overview.up') : t('overview.down')}</Badge
				>
			{/snippet}
			<Toggle
				label={t('wireless.radio_enabled')}
				uci="wireless.{radio}.disabled"
				on="0"
				off="1"
				default={true}
				testid="radio-{radio}-enabled"
			/>
			<DataTable
				testid="radio-{radio}-ifaces"
				rows={ifacesOf(radio)}
				rowKey={(i) => i['.name']}
				empty={t('wireless.no_networks')}
				columns={[
					{ key: 'ssid', label: t('wireless.ssid') },
					{ key: 'mode', label: t('wireless.mode') },
					{ key: 'network', label: t('network.network') },
					{ key: 'encryption', label: t('wireless.encryption') },
					{ key: 'status', label: t('overview.col.status') },
					{ key: 'actions', label: '', align: 'right' },
				]}
			>
				{#snippet cell(i, c)}
					{@const name = nameOf(i)}
					{#if c.key === 'ssid'}<span class="font-medium">{name}</span>
					{:else if c.key === 'mode'}{t(`wireless.modes.${String(i.mode ?? 'ap')}`)}
					{:else if c.key === 'network'}{asString(i.network as string | string[]) || '—'}
					{:else if c.key === 'encryption'}{encryptionLabel(i.encryption)}
					{:else if c.key === 'status'}
						{@const up = ifaceUp(radio, i['.name'])}
						{#if i.disabled === '1'}<Badge>{t('wireless.disabled')}</Badge>
						{:else if up?.ifname}<Badge kind="success" mono>{up.ifname}</Badge>
						{:else}<Badge>{t('network.not_applied')}</Badge>{/if}
					{:else}
						<div class="flex justify-end gap-1">
							<Button
								kind="ghost"
								size="xs"
								icon={writable ? Pencil : Eye}
								label={t(writable ? 'ui.edit_entry' : 'ui.view_entry', { name })}
								onclick={() => editIface(i['.name'])}
							/>
							{#if writable}
								<Button
									kind="ghost-danger"
									size="xs"
									icon={Trash2}
									label={t('ui.delete_entry', { name })}
									onclick={() => uci.remove('wireless', i['.name'])}
								/>
							{/if}
						</div>
					{/if}
				{/snippet}
			</DataTable>
			<div class="flex flex-wrap gap-2">
				{#if writable}
					<Button icon={Plus} onclick={() => addIface(radio)} testid="radio-{radio}-add"
						>{t('wireless.add_network')}</Button
					>
				{/if}
				<Button
					kind="ghost"
					icon={Radar}
					onclick={() => scan(radio)}
					disabled={!session.acl.canCall('nuci.wifi', 'scan')}
					testid="radio-{radio}-scan">{t('wireless.scan')}</Button
				>
				<Button
					kind="ghost"
					icon={writable ? Settings2 : Eye}
					onclick={() => editRadio(radio)}
					testid="radio-{radio}-configure">{t('wireless.configure')}</Button
				>
			</div>
		</Section>
	{/each}

	{#if radios.length}
		<Section title={t('wireless.stations')}>
			<DataTable
				testid="stations"
				rows={stations}
				rowKey={(s) => `${s.device}-${s.mac}`}
				empty={t('wireless.no_stations')}
				columns={[
					{ key: 'hostname', label: t('overview.col.hostname'), sortable: true },
					{ key: 'mac', label: t('network.macaddr') },
					{ key: 'ssid', label: t('wireless.ssid') },
					{
						key: 'signal',
						label: t('realtime.signal_level'),
						align: 'right',
						sortable: true,
					},
					{ key: 'rate', label: t('realtime.bitrate'), align: 'right' },
					{ key: 'connected_time', label: t('wireless.connected'), align: 'right' },
				]}
			>
				{#snippet cell(s, c)}
					{#if c.key === 'hostname'}{s.hostname ?? (s.ipv4[0] || '—')}
					{:else if c.key === 'mac'}<span class="font-mono text-xs">{s.mac}</span>
					{:else if c.key === 'signal'}{signal(s.signal)}
					{:else if c.key === 'rate'}{s.rx_rate
							? `${fixed(s.rx_rate / 1000, 1)} / ${fixed((s.tx_rate ?? 0) / 1000, 1)} Mbit/s`
							: '—'}
					{:else if c.key === 'connected_time'}{formatDuration(s.connected_time)}
					{:else}{s.ssid ?? s.device}{/if}
				{/snippet}
			</DataTable>
		</Section>
	{/if}
</Page>

<Modal
	open={radioEdit !== null}
	title={t('wireless.configure_radio', { radio: radioEdit ?? '' })}
	onclose={() => closeRadio(true)}
	testid="radio-editor"
>
	{#if radioEdit}
		{@const radio = radioEdit}
		{@const band = String(uci.get('wireless', radio, 'band') ?? '2g')}
		<Form bind:this={radioForm}>
			<Fields>
				<Select
					label={t('wireless.band')}
					uci="wireless.{radio}.band"
					options={['2g', '5g', '6g'].map((b) => ({
						value: b,
						label: t(`wireless.bands.${b}`),
					}))}
					onchange={(b) => changeBand(radio, b)}
				/>
				<Select
					label={t('wireless.channel')}
					uci="wireless.{radio}.channel"
					options={[
						{ value: 'auto', label: t('wireless.auto') },
						...(CHANNELS[band] ?? []).map((c) => ({
							value: String(c),
							label: String(c),
						})),
					]}
					testid="radio-channel"
				/>
				<Select
					label={t('wireless.htmode')}
					uci="wireless.{radio}.htmode"
					options={(HTMODES[band] ?? []).map((h) => ({ value: h, label: h }))}
					placeholder={t('proto.default')}
				/>
				<TextField
					label={t('wireless.country')}
					uci="wireless.{radio}.country"
					validate={(v) => (v === '' ? null : countryError(v))}
					description={t('wireless.country_help')}
					placeholder="US"
				/>
				<TextField
					label={t('wireless.txpower')}
					uci="wireless.{radio}.txpower"
					validate={validators.integer(0, 40)}
					placeholder={t('wireless.auto')}
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => closeRadio(true)}
			>{t(writable ? 'ui.cancel' : 'ui.close')}</Button
		>
		{#if writable}
			<Button kind="primary" onclick={() => closeRadio(false)} testid="radio-editor-done"
				>{t('ui.done')}</Button
			>
		{/if}
	{/snippet}
</Modal>

<Modal
	open={ifaceEdit !== null}
	title={t('wireless.network')}
	onclose={() => closeIface(true)}
	testid="iface-editor"
>
	{#if ifaceEdit}
		{@const s = ifaceEdit.name}
		{@const enc = uci.get('wireless', s, 'encryption')}
		{@const mode = uci.get('wireless', s, 'mode')}
		<Form bind:this={ifaceForm}>
			<Fields>
				<Select
					label={t('wireless.mode')}
					uci="wireless.{s}.mode"
					options={modeOptions(mode)}
					testid="wifi-mode"
				/>
				{#if mode === 'mesh'}
					<TextField
						label={t('wireless.mesh_id')}
						uci="wireless.{s}.mesh_id"
						validate={ssidError}
					/>
				{:else}
					<TextField
						label={t('wireless.ssid')}
						uci="wireless.{s}.ssid"
						validate={ssidError}
						testid="wifi-ssid"
					/>
				{/if}
				<Select
					label={t('network.network')}
					uci="wireless.{s}.network"
					options={[
						{ value: '', label: t('wireless.no_network') },
						...networks.map((n) => ({ value: n, label: n })),
					]}
					testid="wifi-network"
				/>
				<Select
					label={t('wireless.encryption')}
					uci="wireless.{s}.encryption"
					options={encryptionOptions(enc)}
					testid="wifi-encryption"
				/>
				{#if needsKey(enc)}
					<TextField
						label={t('wireless.key')}
						uci="wireless.{s}.key"
						type="password"
						autocomplete="new-password"
						validate={keyError}
						testid="wifi-key"
					/>
				{/if}
				{#if (mode ?? 'ap') === 'ap'}
					<Toggle
						label={t('wireless.hidden')}
						uci="wireless.{s}.hidden"
						default={false}
					/>
				{/if}
				<Toggle
					label={t('wireless.iface_enabled')}
					uci="wireless.{s}.disabled"
					on="0"
					off="1"
					default={true}
					testid="wifi-enabled"
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => closeIface(true)}
			>{t(writable ? 'ui.cancel' : 'ui.close')}</Button
		>
		{#if writable}
			<Button kind="primary" onclick={() => closeIface(false)} testid="iface-editor-done"
				>{t('ui.done')}</Button
			>
		{/if}
	{/snippet}
</Modal>

<Modal
	open={scanRadio !== null}
	title={t('wireless.scan_title', { radio: scanRadio ?? '' })}
	onclose={() => (scanRadio = null)}
	testid="scan-modal"
>
	{#if scanning}
		<Loading label={t('wireless.scanning')} />
	{:else}
		<DataTable
			testid="scan-results"
			rows={results}
			rowKey={(r) => r.bssid}
			empty={t('wireless.scan_empty')}
			columns={[
				{ key: 'ssid', label: t('wireless.ssid') },
				{ key: 'channel', label: t('wireless.channel') },
				{ key: 'signal', label: t('realtime.signal_level') },
				{ key: 'encryption', label: t('wireless.encryption') },
				...(writable ? [{ key: 'join', label: '', align: 'right' as const }] : []),
			]}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'ssid'}
					<div>
						<div class="font-medium">{r.ssid || t('wireless.hidden_ssid')}</div>
						<div class="text-base-content/70 font-mono text-xs">{r.bssid}</div>
					</div>
				{:else if c.key === 'channel'}{r.channel ?? '—'}
				{:else if c.key === 'signal'}{signal(r.signal)}
				{:else if c.key === 'encryption'}{encryptionLabel(encOf(r))}
				{:else if r.ssid && encOf(r) !== 'unsupported'}
					<Button
						size="xs"
						label={t('wireless.join_ssid', { ssid: r.ssid })}
						onclick={() => startJoin(r)}>{t('wireless.join')}</Button
					>
				{/if}
			{/snippet}
		</DataTable>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (scanRadio = null)}>{t('ui.close')}</Button>
		<Button disabled={scanning} onclick={() => scanRadio && scan(scanRadio)}
			>{t('wireless.rescan')}</Button
		>
	{/snippet}
</Modal>

<Modal
	open={join !== null}
	title={t('wireless.join_title', { ssid: join?.ssid ?? '' })}
	onclose={() => (join = null)}
	testid="join-modal"
>
	{#if join}
		<Form bind:this={joinForm} onsubmit={doJoin}>
			<Fields>
				{#if needsKey(join.encryption)}
					<TextField
						label={t('wireless.key')}
						type="password"
						autocomplete="off"
						bind:value={joinKey}
						validate={keyError}
						testid="join-key"
					/>
				{/if}
				<TextField
					label={t('wireless.join_network')}
					bind:value={joinNet}
					validate={(v) =>
						/^[A-Za-z0-9_]{1,15}$/.test(v) ? null : 'network.iface_name_invalid'}
					description={t('wireless.join_network_help')}
				/>
				<Select
					label={t('network.firewall_zone')}
					bind:value={joinZone}
					options={[
						{ value: '', label: t('network.no_zone') },
						...zones(uci).map((z) => ({ value: z.name, label: z.name })),
					]}
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (join = null)}>{t('ui.cancel')}</Button>
		<Button kind="primary" onclick={doJoin} testid="join-submit">{t('wireless.join')}</Button>
	{/snippet}
</Modal>
