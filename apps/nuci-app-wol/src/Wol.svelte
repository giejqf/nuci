<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Wake on LAN: wake a known host or any MAC address right away
	(nuci.wol wake), and saved devices from the etherwake config (staged in
	the host; "wake on boot" is etherwake's own init script).
-->
<script lang="ts">
	import { Power } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Fields,
		getNuciContext,
		Loading,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		toasts,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		macValidator,
		normalizeMac,
		passwordValidator,
		savedMac,
		savedPassword,
		wolApi,
		type Iface,
		type KnownHost,
		type WakeArgs,
	} from './api';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(wolApi(host));

	let ifaces = $state<Iface[]>([]);
	let program = $state<string | null | undefined>(undefined);
	let hosts = $state<KnownHost[]>([]);
	let error = $state('');
	let chosen = $state('');
	let mac = $state('');
	let iface = $state('');
	/** Unset: as in the settings. */
	let broadcast = $state<boolean | null>(null);
	let password = $state('');
	let busy = $state(false);

	const isOn = (v: unknown) => ['1', 'on', 'true', 'yes', 'enabled'].includes(String(v));
	const message = (e: unknown) => String((e as Error)?.message ?? e);

	const canWake = $derived(host.hasAccess('nuci-app-wol', 'write'));
	const loaded = $derived(uci.isLoaded('etherwake'));
	const setupIface = $derived(
		loaded ? String(uci.get('etherwake', 'setup', 'interface') ?? '') : '',
	);
	const setupBroadcast = $derived(loaded && isOn(uci.get('etherwake', 'setup', 'broadcast')));
	// etherwake's own default is eth0; on OpenWrt the LAN is usually a bridge.
	const autoIface = $derived(
		(ifaces.find((i) => i.name === 'br-lan') ?? ifaces.find((i) => i.bridge) ?? ifaces[0])
			?.name ?? '',
	);
	const defaultIface = $derived(setupIface || autoIface);
	const ifaceOptions = $derived(
		ifaces.map((i) => ({
			value: i.name,
			label: i.master ? t('wol.port_of', { name: i.name, bridge: i.master }) : i.name,
		})),
	);
	const hostOptions = $derived(
		hosts.map((h) => ({
			value: h.macaddr,
			label: [h.hostname, h.ipv4[0] ?? h.ipv6[0], h.macaddr].filter(Boolean).join(' · '),
		})),
	);
	const valid = $derived(
		!!normalizeMac(mac) && !passwordValidator(password) && !!(iface || defaultIface),
	);

	onMount(() => {
		host.uci.load('etherwake').catch((e: unknown) => (error = message(e)));
		api.interfaces()
			.then((r) => {
				ifaces = r.interfaces;
				program = r.program;
			})
			.catch((e: unknown) => (error = message(e)));
		// Suggestions only: a MAC address can still be typed.
		api.hosts()
			.then((r) => (hosts = r.hosts))
			.catch(() => {});
	});

	async function wake(args: WakeArgs, name?: string) {
		busy = true;
		try {
			const r = await api.wake(args);
			toasts.success(t('wol.sent', { name: name || r.mac, interface: r.interface }));
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	const wakeTyped = () =>
		wake({
			mac: normalizeMac(mac)!,
			interface: iface || defaultIface,
			broadcast: broadcast ?? setupBroadcast,
			...(password ? { password } : {}),
		});

	const saved = (s: string, option: string) => String(uci.get('etherwake', s, option) ?? '');
	const wakeSaved = (s: string) =>
		wake(
			{
				mac: normalizeMac(saved(s, 'mac'))!,
				interface: defaultIface,
				broadcast: setupBroadcast,
				...(saved(s, 'password') ? { password: saved(s, 'password') } : {}),
			},
			saved(s, 'name'),
		);
</script>

{#if !canWake}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if program === null}<Alert kind="warning" testid="wol-missing">{t('wol.no_program')}</Alert>{/if}

{#if program === undefined || !loaded}
	{#if !error}<Loading />{/if}
{:else}
	<Section title={t('wol.wake_title')} description={t('wol.help')}>
		<Fields>
			<Select
				label={t('wol.known_host')}
				options={hostOptions}
				bind:value={chosen}
				placeholder={t('wol.pick_host')}
				onchange={(v) => {
					if (v) mac = v;
				}}
				testid="wol-host"
			/>
			<TextField
				label={t('wol.mac')}
				bind:value={mac}
				validate={validators.all(validators.required, macValidator)}
				placeholder="aa:bb:cc:dd:ee:ff"
				testid="wol-mac"
			/>
			<Select
				label={t('wol.interface')}
				options={ifaceOptions}
				bind:value={iface}
				placeholder={defaultIface}
				description={t('wol.interface_help')}
				testid="wol-interface"
			/>
			<TextField
				label={t('wol.password')}
				bind:value={password}
				validate={passwordValidator}
				description={t('wol.password_help')}
				testid="wol-password"
			/>
			<Toggle
				label={t('wol.broadcast')}
				checked={broadcast ?? setupBroadcast}
				onchange={(on) => (broadcast = on)}
				description={t('wol.broadcast_help')}
				testid="wol-broadcast"
			/>
		</Fields>
		{#if canWake}
			<div>
				<Button
					kind="primary"
					icon={Power}
					disabled={busy || !valid || !program}
					onclick={wakeTyped}
					testid="wol-wake">{t('wol.wake')}</Button
				>
			</div>
		{/if}
	</Section>

	<Section title={t('wol.saved')} description={t('wol.saved_help')}>
		<SectionList
			config="etherwake"
			type="target"
			testid="wol-targets"
			addLabel={t('wol.add')}
			editTitle={t('wol.device')}
			empty={t('wol.no_saved')}
			defaults={{ wakeonboot: 'off' }}
			columns={[
				{ option: 'name', label: t('wol.name') },
				{ option: 'mac', label: t('wol.mac'), mono: true },
				{
					option: 'wakeonboot',
					label: t('wol.on_boot_short'),
					format: (v) => t(isOn(v) ? 'wol.yes' : 'wol.no'),
				},
			]}
			editor={target}
		>
			{#snippet rowActions(s)}
				{#if canWake}
					<Button
						kind="ghost"
						size="xs"
						icon={Power}
						disabled={busy || !program || !normalizeMac(saved(s, 'mac'))}
						label={t('wol.wake_named', { name: saved(s, 'name') || saved(s, 'mac') })}
						onclick={() => wakeSaved(s)}
						testid="wol-target-wake"
					/>
				{/if}
			{/snippet}
		</SectionList>
	</Section>

	<Section title={t('wol.settings')}>
		<Fields>
			<Select
				label={t('wol.default_interface')}
				uci="etherwake.setup.interface"
				options={[{ value: '', label: t('wol.auto') }, ...ifaceOptions]}
				description={t('wol.default_interface_help', { name: autoIface || '—' })}
				testid="wol-setup-interface"
			/>
			<Toggle
				label={t('wol.broadcast')}
				uci="etherwake.setup.broadcast"
				on="on"
				off="off"
				description={t('wol.broadcast_setup_help')}
			/>
		</Fields>
	</Section>
{/if}

{#snippet target(s: string)}
	{@const at = `etherwake.${s}`}
	<Fields>
		<TextField
			label={t('wol.name')}
			uci="{at}.name"
			validate={validators.required}
			testid="wol-target-name"
		/>
		<TextField
			label={t('wol.mac')}
			uci="{at}.mac"
			validate={validators.all(validators.required, savedMac)}
			placeholder="aa:bb:cc:dd:ee:ff"
			testid="wol-target-mac"
		/>
		<TextField
			label={t('wol.password')}
			uci="{at}.password"
			validate={savedPassword}
			placeholder="aabbccddeeff"
			description={t('wol.password_saved_help')}
			testid="wol-target-password"
		/>
		<Toggle
			label={t('wol.on_boot')}
			uci="{at}.wakeonboot"
			on="on"
			off="off"
			description={t('wol.on_boot_help')}
		/>
	</Fields>
{/snippet}
