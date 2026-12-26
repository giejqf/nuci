<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → WireGuard: tunnels (netifd proto wireguard), their peers
	(wireguard_<iface> sections) and peer configuration export. Every change
	is staged in the host and applied from its apply bar with rollback.
-->
<script lang="ts">
	import { FileText, KeyRound, Pencil, Plus, Trash2 } from '@lucide/svelte';
	import type { HostContext, UciValue } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Button,
		DynamicList,
		Fields,
		Form,
		formatBytes,
		formatDuration,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		SectionList,
		Select,
		Stat,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { wgApi, type TunnelStatus } from './api';
	import { endpoint, KEY_RE, networkOf, peerConfig } from './peer-config';
	import Qr from './Qr.svelte';
	import { freeAddress, freePort, hostError, nameError } from './tunnels';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(wgApi(host));

	let status = $state<Record<string, TunnelStatus>>({});
	let now = $state(Math.floor(Date.now() / 1000));
	let wanAddress = $state('');
	let error = $state('');
	let loadError = $state('');
	/** netifd loads protocol handlers at start: wireguard may be installed but unknown. */
	let handlerMissing = $state(false);

	/** The tunnel dialog; `name` is empty for a new tunnel. Nothing is staged before Done. */
	let dialog = $state<{ name: string } | null>(null);
	let form = $state<{ reveal(): boolean }>();
	let name = $state('');
	let port = $state('');
	let addresses = $state<string[]>([]);
	let mtu = $state('');
	let zone = $state('');
	let allowWan = $state(true);
	let saving = $state(false);

	let deleting = $state<string | null>(null);

	let exporting = $state<{ iface: string; peer: string } | null>(null);
	let exportHost = $state('');
	let exportFull = $state(true);

	const loaded = $derived(uci.isLoaded('network') && uci.isLoaded('firewall'));
	const writable = $derived(host.uci.canWrite('network'));
	const tunnels = $derived(
		loaded ? uci.sections('network', 'interface').filter((s) => s.proto === 'wireguard') : [],
	);
	const zones = $derived(loaded ? uci.sections('firewall', 'zone') : []);

	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const list = (v: unknown) => asList(v as UciValue | undefined);
	const ruleOf = (tunnel: string) =>
		uci.sections('firewall', 'rule').find((r) => r.name === `Allow-WireGuard-${tunnel}`);
	const peersOf = (tunnel: string) => uci.sections('network', `wireguard_${tunnel}`);
	const keyRule = (v: string) => (v === '' || KEY_RE.test(v) ? null : 'wireguard.key_invalid');
	const nameRule = (v: string) => nameError(v, (n) => !!uci.getSection('network', n));
	/** Only peers that connect to the router need a fixed port. */
	const portRule = (v: string) =>
		(allowWan ? validators.required(v) : null) ??
		validators.port(v) ??
		(tunnels.some((s) => s['.name'] !== dialog?.name && s.listen_port === v)
			? 'wireguard.port_used'
			: null);

	async function refresh() {
		try {
			status = await api.status();
			now = Math.floor(Date.now() / 1000);
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('network', 'firewall').catch((e) => (loadError = message(e)));
		host.call<Record<string, unknown>>('network', 'get_proto_handlers')
			.then((h) => (handlerMissing = !('wireguard' in h)))
			.catch((e) => (loadError = message(e)));
		// Only a suggestion for exported configurations: no message without it.
		host.call<{ interface: { interface: string; 'ipv4-address'?: { address: string }[] }[] }>(
			'network.interface',
			'dump',
		)
			.then((d) => {
				const wan = d.interface.find((i) => i.interface === 'wan');
				wanAddress = wan?.['ipv4-address']?.[0]?.address ?? '';
			})
			.catch(() => {});
		return poll(refresh, 5000);
	});

	function openNew() {
		const all = tunnels.map((s) => list(s.addresses)).flat();
		name = '';
		port = freePort(tunnels.map((s) => String(s.listen_port ?? '')));
		addresses = [freeAddress(all)];
		mtu = '';
		zone = zones.some((z) => z.name === 'lan') ? 'lan' : '';
		allowWan = true;
		dialog = { name: '' };
	}

	function openEdit(tunnel: string) {
		const s = uci.getSection('network', tunnel)!;
		name = tunnel;
		port = String(s.listen_port ?? '');
		addresses = [...list(s.addresses)];
		mtu = String(s.mtu ?? '');
		zone = String(zones.find((z) => list(z.network).includes(tunnel))?.name ?? '');
		allowWan = !!ruleOf(tunnel);
		dialog = { name: tunnel };
	}

	async function save() {
		if (!dialog || !form?.reveal()) return;
		saving = true;
		try {
			if (dialog.name) {
				uci.set('network', name, 'listen_port', port || null);
				uci.set('network', name, 'addresses', addresses.length ? [...addresses] : null);
			} else {
				const keys = await api.genkey();
				uci.add('network', 'interface', name, {
					proto: 'wireguard',
					private_key: keys.private_key,
					...(port ? { listen_port: port } : {}),
					...(addresses.length ? { addresses: [...addresses] } : {}),
				});
			}
			uci.set('network', name, 'mtu', mtu || null);
			setZone(name, zone);
			setRule(name, allowWan ? port : '');
			dialog = null;
		} catch (e) {
			toasts.error(message(e));
		} finally {
			saving = false;
		}
	}

	function setZone(tunnel: string, wanted: string) {
		for (const z of zones) {
			const nets = list(z.network);
			if (z.name === wanted && !nets.includes(tunnel))
				uci.set('firewall', z['.name'], 'network', [...nets, tunnel]);
			else if (z.name !== wanted && nets.includes(tunnel)) {
				const rest = nets.filter((n) => n !== tunnel);
				uci.set('firewall', z['.name'], 'network', rest.length ? rest : null);
			}
		}
	}

	/** The rule that lets peers in from the WAN; none without a port. */
	function setRule(tunnel: string, dest: string) {
		const rule = ruleOf(tunnel);
		if (rule && !dest) uci.remove('firewall', rule['.name']);
		else if (rule && rule.dest_port !== dest)
			uci.set('firewall', rule['.name'], 'dest_port', dest);
		else if (!rule && dest)
			uci.add('firewall', 'rule', undefined, {
				name: `Allow-WireGuard-${tunnel}`,
				src: 'wan',
				proto: 'udp',
				dest_port: dest,
				target: 'ACCEPT',
			});
	}

	function removeTunnel(tunnel: string) {
		for (const p of peersOf(tunnel)) uci.remove('network', p['.name']);
		uci.remove('network', tunnel);
		setZone(tunnel, '');
		setRule(tunnel, '');
		deleting = null;
	}

	async function generatePeerKeys(section: string) {
		try {
			const k = await api.genkey();
			uci.set('network', section, 'private_key', k.private_key);
			uci.set('network', section, 'public_key', k.public_key);
		} catch (e) {
			toasts.error(message(e));
		}
	}

	async function generatePsk(section: string) {
		try {
			const k = await api.genpsk();
			uci.set('network', section, 'preshared_key', k.preshared_key);
		} catch (e) {
			toasts.error(message(e));
		}
	}

	const peerName = (section: string) =>
		String(
			uci.get('network', section, 'description') ??
				`${String(uci.get('network', section, 'public_key') ?? section).slice(0, 8)}…`,
		);
	const live = (tunnel: string, section: string) => {
		const key = uci.get('network', section, 'public_key');
		return status[tunnel]?.peers.find((p) => p.public_key === key);
	};

	function handshake(tunnel: string, section: string): string {
		if (uci.get('network', section, 'disabled') === '1') return t('wireguard.peer_off');
		const at = live(tunnel, section)?.latest_handshake;
		return at
			? t('wireguard.ago', { time: formatDuration(Math.max(0, now - at)) })
			: t('wireguard.never');
	}

	function traffic(tunnel: string, section: string): string {
		const p = live(tunnel, section);
		return p ? `${formatBytes(p.rx_bytes)} / ${formatBytes(p.tx_bytes)}` : '—';
	}

	const exportText = $derived.by(() => {
		if (!exporting) return '';
		const peer = uci.getSection('network', exporting.peer);
		const iface = uci.getSection('network', exporting.iface);
		const serverKey = status[exporting.iface]?.public_key ?? '';
		if (!peer || !iface || !peer.private_key || !serverKey || hostError(exportHost)) return '';
		const own = list(iface.addresses);
		return peerConfig({
			privateKey: String(peer.private_key),
			addresses: list(peer.allowed_ips),
			dns: own
				.map((a) => a.split('/')[0] ?? '')
				.filter(Boolean)
				.slice(0, 1),
			serverPublicKey: serverKey,
			presharedKey: peer.preshared_key ? String(peer.preshared_key) : undefined,
			endpoint: endpoint(
				exportHost || wanAddress || 'router.example.net',
				String(iface.listen_port ?? '51820'),
			),
			allowedIps: exportFull ? ['0.0.0.0/0', '::/0'] : own.map(networkOf),
			keepalive: 25,
		});
	});
</script>

{#if loaded && !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}
{#if handlerMissing}
	<Alert kind="warning" testid="wg-no-handler">{t('wireguard.no_handler')}</Alert>
{/if}

<Section title={t('wireguard.tunnels')} description={t('wireguard.help')} testid="wg-tunnels">
	{#snippet actions()}
		{#if loaded && writable}
			<Button icon={Plus} onclick={openNew} testid="wg-add"
				>{t('wireguard.add_tunnel')}</Button
			>
		{/if}
	{/snippet}
	{#if !loaded && !loadError}
		<Loading />
	{:else if loaded && tunnels.length === 0}
		<p class="text-base-content/70 text-sm">{t('wireguard.none')}</p>
	{:else if loaded}
		<p class="text-base-content/70 text-sm">
			{t('wireguard.count', { n: tunnels.length })}
		</p>
	{/if}
</Section>

{#each tunnels as s (s['.name'])}
	{@const tunnel = s['.name']}
	{@const st = status[tunnel]}
	<Section title={tunnel} testid="wg-tunnel-{tunnel}">
		{#snippet actions()}
			{#if writable}
				<Button
					icon={Pencil}
					label={t('wireguard.edit_tunnel', { name: tunnel })}
					onclick={() => openEdit(tunnel)}
					testid="wg-{tunnel}-edit">{t('ui.edit')}</Button
				>
				<Button
					kind="ghost-danger"
					icon={Trash2}
					label={t('wireguard.delete_tunnel', { name: tunnel })}
					onclick={() => (deleting = tunnel)}
					testid="wg-{tunnel}-delete">{t('ui.delete')}</Button
				>
			{/if}
		{/snippet}
		<dl class="max-w-2xl">
			<Stat label={t('wireguard.public_key')} testid="wg-{tunnel}-pubkey">
				{#if st}<span class="font-mono text-xs break-all">{st.public_key}</span>
				{:else}{t('wireguard.not_running')}{/if}
			</Stat>
			<Stat label={t('wireguard.listen_port')} value={s.listen_port as string | undefined} />
			<Stat label={t('wireguard.addresses')} value={list(s.addresses).join(', ') || '—'} />
		</dl>

		<SectionList
			config="network"
			type="wireguard_{tunnel}"
			testid="wg-{tunnel}-peers"
			addLabel={t('wireguard.add_peer')}
			editTitle={t('wireguard.peer')}
			empty={t('wireguard.no_peers')}
			defaults={{ route_allowed_ips: '1', persistent_keepalive: '25' }}
			columns={[
				{
					option: 'description',
					label: t('wireguard.peer'),
					format: (_v, peer) => peerName(peer),
				},
				{
					option: 'allowed_ips',
					label: t('wireguard.allowed_ips'),
					format: (v) => asList(v).join(', ') || '—',
					mono: true,
				},
				{
					option: 'endpoint_host',
					label: t('wireguard.endpoint'),
					format: (_v, peer) => live(tunnel, peer)?.endpoint ?? '—',
					mono: true,
				},
				{
					option: 'public_key',
					label: t('wireguard.handshake'),
					format: (_v, peer) => handshake(tunnel, peer),
				},
				{
					option: 'public_key',
					key: 'traffic',
					label: t('wireguard.traffic'),
					format: (_v, peer) => traffic(tunnel, peer),
				},
			]}
		>
			{#snippet rowActions(peer)}
				{#if uci.get('network', peer, 'private_key')}
					<Button
						kind="ghost"
						size="xs"
						icon={FileText}
						label={t('wireguard.export_of', { name: peerName(peer) })}
						onclick={() => (exporting = { iface: tunnel, peer })}
						testid="wg-export-open"
					/>
				{/if}
			{/snippet}
			{#snippet editor(peer)}
				<Fields>
					<TextField
						label={t('wireguard.description')}
						uci="network.{peer}.description"
						maxlength={64}
						testid="wg-peer-description"
					/>
					<Toggle
						label={t('wireguard.peer_enabled')}
						uci="network.{peer}.disabled"
						on="0"
						off="1"
						default={true}
						testid="wg-peer-enabled"
					/>
					<!-- Keys are long: a wrapped field takes the whole row. -->
					<div>
						<TextField
							label={t('wireguard.peer_public_key')}
							uci="network.{peer}.public_key"
							validate={validators.all(validators.required, keyRule)}
							description={t('wireguard.peer_public_key_help')}
							testid="wg-peer-pubkey"
						/>
					</div>
					<div>
						<TextField
							label={t('wireguard.preshared_key')}
							uci="network.{peer}.preshared_key"
							type="password"
							autocomplete="off"
							validate={keyRule}
							description={t('wireguard.preshared_key_help')}
							testid="wg-peer-psk"
						/>
					</div>
				</Fields>
				{#if writable}
					<div class="my-3 flex flex-wrap gap-2">
						<Button
							icon={KeyRound}
							onclick={() => generatePeerKeys(peer)}
							testid="wg-peer-genkey">{t('wireguard.generate_keys')}</Button
						>
						<Button
							icon={KeyRound}
							onclick={() => generatePsk(peer)}
							testid="wg-peer-genpsk">{t('wireguard.generate_psk')}</Button
						>
					</div>
				{/if}
				<Fields>
					<DynamicList
						label={t('wireguard.allowed_ips')}
						uci="network.{peer}.allowed_ips"
						validate={validators.ipOrCidr}
						placeholder="10.9.0.2/32"
						description={t('wireguard.allowed_ips_help')}
						testid="wg-peer-allowed"
					/>
					<Toggle
						label={t('wireguard.route_allowed_ips')}
						uci="network.{peer}.route_allowed_ips"
						default={false}
						description={t('wireguard.route_allowed_ips_help')}
					/>
					<TextField
						label={t('wireguard.endpoint_host')}
						uci="network.{peer}.endpoint_host"
						validate={hostError}
						description={t('wireguard.endpoint_help')}
						testid="wg-peer-endpoint-host"
					/>
					<TextField
						label={t('wireguard.endpoint_port')}
						uci="network.{peer}.endpoint_port"
						validate={validators.port}
						placeholder="51820"
						testid="wg-peer-endpoint-port"
					/>
					<TextField
						label={t('wireguard.keepalive')}
						uci="network.{peer}.persistent_keepalive"
						validate={validators.integer(0, 65535)}
						description={t('wireguard.keepalive_help')}
						testid="wg-peer-keepalive"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
{/each}

<Modal
	open={dialog !== null}
	title={dialog?.name
		? t('wireguard.edit_tunnel', { name: dialog.name })
		: t('wireguard.add_tunnel')}
	onclose={() => (dialog = null)}
	locked={saving}
	testid="wg-add-modal"
>
	{#if dialog}
		<Form bind:this={form}>
			<Fields>
				{#if !dialog.name}
					<TextField
						label={t('wireguard.name')}
						bind:value={name}
						placeholder="wg0"
						maxlength={15}
						validate={nameRule}
						testid="wg-new-name"
					/>
				{/if}
				<TextField
					label={t('wireguard.listen_port')}
					bind:value={port}
					validate={portRule}
					description={t('wireguard.listen_port_help')}
					testid="wg-new-port"
				/>
				<DynamicList
					label={t('wireguard.addresses')}
					bind:values={addresses}
					validate={validators.ipOrCidr}
					placeholder="fd00:9::1/64"
					description={t('wireguard.tunnel_address_help')}
					testid="wg-new-address"
				/>
				<TextField
					label={t('wireguard.mtu')}
					bind:value={mtu}
					validate={validators.integer(576, 65535)}
					placeholder="1420"
					testid="wg-new-mtu"
				/>
				<Select
					label={t('wireguard.zone')}
					bind:value={zone}
					options={[
						{ value: '', label: t('wireguard.no_zone') },
						...zones
							.map((z) => String(z.name ?? ''))
							.filter(Boolean)
							.map((z) => ({ value: z, label: z })),
					]}
					description={t('wireguard.zone_help')}
					testid="wg-new-zone"
				/>
				<Toggle
					label={t('wireguard.allow_wan')}
					bind:checked={allowWan}
					description={t('wireguard.allow_wan_help')}
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" disabled={saving} onclick={() => (dialog = null)}
			>{t('ui.cancel')}</Button
		>
		<Button kind="primary" busy={saving} onclick={save} testid="wg-new-create"
			>{t(dialog?.name ? 'ui.done' : 'wireguard.create')}</Button
		>
	{/snippet}
</Modal>

<Modal
	open={deleting !== null}
	title={t('wireguard.delete_tunnel', { name: deleting ?? '' })}
	onclose={() => (deleting = null)}
	testid="wg-delete"
>
	<p>{t('wireguard.delete_help')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (deleting = null)}>{t('ui.cancel')}</Button>
		<Button
			kind="danger"
			onclick={() => deleting && removeTunnel(deleting)}
			testid="wg-delete-confirm">{t('ui.delete')}</Button
		>
	{/snippet}
</Modal>

<Modal
	open={exporting !== null}
	title={t('wireguard.export')}
	onclose={() => (exporting = null)}
	testid="wg-export"
>
	<Fields>
		<TextField
			label={t('wireguard.export_endpoint')}
			bind:value={exportHost}
			validate={hostError}
			placeholder={wanAddress || 'vpn.example.net'}
			description={t('wireguard.export_endpoint_help')}
			testid="wg-export-host"
		/>
		<Toggle
			label={t('wireguard.export_full')}
			bind:checked={exportFull}
			description={t('wireguard.export_full_help')}
		/>
	</Fields>
	{#if exportText}
		<div class="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
			<Qr text={exportText} label={t('wireguard.qr_label')} />
			<div class="w-full min-w-0 flex-1">
				<TextArea
					label={t('wireguard.config_text')}
					value={exportText}
					rows={12}
					readonly
					testid="wg-config"
				/>
			</div>
		</div>
	{:else}
		<Alert>{t('wireguard.export_unavailable')}</Alert>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (exporting = null)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
