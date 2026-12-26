<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Interfaces: logical interfaces with live status. -->
<script lang="ts">
	import { Eye, Pencil, Play, Plus, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { type InterfaceStatus } from '@nuci/rpc';
	import {
		Alert,
		Badge,
		Button,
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
		Stat,
		TextField,
		toasts,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { setZone, zoneOf, zones } from '../../lib/firewall';
	import { addresses } from '../../lib/interfaces';
	import { rpc, uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import { router } from '../../router/router.svelte';
	import { availableProtos, proto } from './proto-registry';

	let status = $state<Record<string, InterfaceStatus>>({});
	let error = $state('');
	let adding = $state(false);
	let addForm = $state<{ reveal(): boolean }>();
	let newName = $state('');
	let newProto = $state('static');
	let newDevice = $state('');
	let newZone = $state('');
	let confirmDelete = $state<string | null>(null);
	let confirmAct = $state<{ name: string; what: 'up' | 'down' } | null>(null);
	let devStatus = $state<Record<string, unknown>>({});
	let handlers = $state<Record<string, unknown> | null>(null);
	// Protocol handlers installed since netifd started: usable after a restart.
	let pending = $state<string[]>([]);
	let netifdStarted = $state<number | null>(null);
	let confirmRestart = $state(false);
	let restarting = $state(false);

	const writable = $derived(session.canWriteUci('network'));
	const canRestart = $derived(session.acl.canCall('nuci.network', 'restart'));
	const ifaces = $derived(
		uci.sections('network', 'interface').filter((s) => s['.name'] !== 'loopback'),
	);
	const devices = $derived(
		[
			...uci
				.sections('network', 'device')
				.map((d) => String(d.name ?? ''))
				.filter(Boolean),
			...Object.keys(devStatus).filter((d) => d !== 'lo'),
		]
			.filter((d, i, a) => a.indexOf(d) === i)
			.sort(),
	);
	const nameRule = validators.all(validators.required, (v) =>
		!/^[A-Za-z0-9_]{1,15}$/.test(v)
			? 'network.iface_name_invalid'
			: uci.getSection('network', v)
				? 'network.iface_exists'
				: null,
	);

	async function refresh() {
		try {
			const [dump, devs] = await Promise.all([
				rpc.network.interfaces(),
				rpc.network.devices(),
			]);
			status = Object.fromEntries(dump.map((i) => [i.interface, i]));
			devStatus = devs;
			error = '';
		} catch (e) {
			error = errorText(e);
		}
	}

	onMount(() => {
		uci.load('network', 'firewall', 'dhcp').catch((e) => (error = errorText(e)));
		void loadProtocols();
		return poll(refresh, 5000);
	});

	async function loadProtocols() {
		const [h, p] = await Promise.all([
			rpc.network.protoHandlers().catch(() => null),
			rpc.nuci.network.protocols().catch(() => null),
		]);
		if (h) handlers = h;
		pending = p?.pending ?? [];
		netifdStarted = p?.started ?? null;
	}

	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

	// All interfaces go down and up: wait until netifd runs again (a new start
	// time), retrying while the router is unreachable, then reload the handlers.
	async function restartNetwork() {
		confirmRestart = false;
		restarting = true;
		const before = netifdStarted;
		try {
			await rpc.nuci.network.restart();
			const until = Date.now() + 120_000;
			while (Date.now() < until) {
				await sleep(2000);
				const p = await rpc.nuci.network.protocols().catch(() => null);
				if (p && !p.job.running && p.started !== null && p.started !== before) break;
			}
			await loadProtocols();
			await refresh();
			toasts.success(t('network.service_restarted'));
		} catch (e) {
			toasts.error(errorText(e));
		} finally {
			restarting = false;
		}
	}

	async function act(name: string, what: 'up' | 'down') {
		confirmAct = null;
		try {
			await rpc.network[what](name);
			toasts.success(t(what === 'up' ? 'network.restarted' : 'network.stopped', { name }));
			setTimeout(refresh, 1500);
		} catch (e) {
			toasts.error(errorText(e));
		}
	}

	function startAdding() {
		newName = newDevice = newZone = '';
		newProto = 'static';
		adding = true;
	}

	function create() {
		if (!addForm?.reveal()) return;
		uci.add('network', 'interface', newName, {
			proto: newProto,
			...(newDevice && !proto(newProto)?.noDevice ? { device: newDevice } : {}),
		});
		if (newZone) setZone(uci, newName, newZone);
		adding = false;
		router.navigate(`network/interfaces/${newName}`);
	}

	function remove(name: string) {
		uci.remove('network', name);
		setZone(uci, name, null);
		for (const d of uci.sections('dhcp', 'dhcp'))
			if (d.interface === name) uci.remove('dhcp', d['.name']);
		confirmDelete = null;
	}

	/** Not running and not trying to: "Start" instead of "Restart". */
	const isStopped = (s: InterfaceStatus) => !s.up && !s.pending;
	const problems = (s?: InterfaceStatus) =>
		(s?.errors ?? [])
			.map((e) => e.code[0] + e.code.slice(1).toLowerCase().replaceAll('_', ' '))
			.join(', ');
</script>

<Page
	title={t('network.interfaces')}
	description={t('network.interfaces_help')}
	readonly={!writable}
>
	{#snippet actions()}
		{#if writable}
			<Button icon={Plus} onclick={startAdding} testid="iface-add"
				>{t('network.add_iface')}</Button
			>
		{/if}
	{/snippet}
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if restarting}
		<Alert testid="iface-restarting">{t('network.service_restarting')}</Alert>
	{:else if pending.length}
		<Alert testid="iface-proto-pending">
			{t('network.proto_pending', { protos: pending.join(', ') })}
			{#snippet actions()}
				{#if canRestart}
					<Button
						icon={RotateCw}
						onclick={() => (confirmRestart = true)}
						testid="iface-restart-network">{t('network.restart_service')}</Button
					>
				{/if}
			{/snippet}
		</Alert>
	{/if}
	{#if !uci.isLoaded('network')}
		{#if !error}<Loading />{/if}
	{:else}
		<div class="grid gap-4 lg:grid-cols-2" data-testid="iface-list">
			{#each ifaces as i (i['.name'])}
				{@const name = i['.name']}
				{@const st = status[name]}
				{@const zone = uci.isLoaded('firewall') ? zoneOf(uci, name) : null}
				<Section title={name.toUpperCase()} testid="iface-{name}">
					{#snippet actions()}
						<Badge kind={st?.up ? 'success' : st ? 'error' : 'neutral'}
							>{st?.up
								? t('overview.up')
								: st
									? t('overview.down')
									: t('network.not_applied')}</Badge
						>
						{#if zone}<Badge>{t('network.zone', { zone })}</Badge>{/if}
					{/snippet}
					<dl>
						<Stat label={t('network.protocol')}
							>{t(proto(String(i.proto ?? 'none'))?.label ?? String(i.proto))}</Stat
						>
						<Stat
							label={t('network.device')}
							value={st?.l3_device ?? String(i.device ?? '—')}
						/>
						<Stat label={t('network.addresses')} testid="iface-{name}-addrs">
							{#each addresses(st) as address (address)}<div>
									{address}
								</div>{:else}—{/each}
						</Stat>
						{#if st?.up}<Stat
								label={t('overview.uptime')}
								value={formatDuration(st.uptime)}
							/>{/if}
						{#if problems(st)}<Stat
								label={t('network.problem')}
								value={problems(st)}
							/>{/if}
					</dl>
					<div class="mt-auto flex flex-wrap items-center gap-2">
						<Button
							icon={writable ? Pencil : Eye}
							href="#/network/interfaces/{name}"
							testid="iface-{name}-edit"
							>{t(writable ? 'ui.edit' : 'network.show_settings')}</Button
						>
						{#if writable && st}
							{#if isStopped(st)}
								<Button
									kind="ghost"
									icon={Play}
									label={t('startup.action_for', {
										action: t('ui.service.start'),
										name,
									})}
									onclick={() => act(name, 'up')}
								/>
							{:else}
								<Button
									kind="ghost"
									icon={RotateCw}
									label={t('startup.action_for', {
										action: t('network.restart'),
										name,
									})}
									onclick={() => (confirmAct = { name, what: 'up' })}
								/>
								<Button
									kind="ghost"
									icon={Square}
									label={t('startup.action_for', {
										action: t('network.stop'),
										name,
									})}
									onclick={() => (confirmAct = { name, what: 'down' })}
								/>
							{/if}
						{/if}
						{#if writable}
							<Button
								kind="ghost-danger"
								icon={Trash2}
								label={t('ui.delete_entry', { name })}
								onclick={() => (confirmDelete = name)}
							/>
						{/if}
					</div>
				</Section>
			{/each}
		</div>
	{/if}
</Page>

<Modal bind:open={adding} title={t('network.add_iface')} testid="iface-add-modal">
	{#if adding}
		<Form bind:this={addForm} onsubmit={create}>
			<Fields>
				<TextField
					label={t('network.iface_name')}
					bind:value={newName}
					validate={nameRule}
					testid="new-iface-name"
				/>
				<Select
					label={t('network.protocol')}
					bind:value={newProto}
					options={availableProtos(handlers).map((p) => ({
						value: p.id,
						label: t(p.label),
					}))}
					testid="new-iface-proto"
				/>
				{#if !proto(newProto)?.noDevice}<Select
						label={t('network.device')}
						bind:value={newDevice}
						options={[
							{ value: '', label: t('network.no_device') },
							...devices.map((d) => ({ value: d, label: d })),
						]}
					/>{/if}
				<Select
					label={t('network.firewall_zone')}
					bind:value={newZone}
					options={[
						{ value: '', label: t('network.no_zone') },
						...zones(uci).map((z) => ({ value: z.name, label: z.name })),
					]}
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (adding = false)}>{t('ui.cancel')}</Button>
		<Button kind="primary" onclick={create} testid="new-iface-create"
			>{t('network.create')}</Button
		>
	{/snippet}
</Modal>

<Modal
	open={confirmDelete !== null}
	title={t('network.delete_iface')}
	onclose={() => (confirmDelete = null)}
>
	<p>{t('network.delete_iface_confirm', { name: confirmDelete ?? '' })}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirmDelete = null)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={() => confirmDelete && remove(confirmDelete)}
			>{t('ui.delete')}</Button
		>
	{/snippet}
</Modal>

<Modal
	open={confirmAct !== null}
	title={t(confirmAct?.what === 'down' ? 'network.stop_iface' : 'network.restart_iface')}
	onclose={() => (confirmAct = null)}
	testid="iface-act-confirm"
>
	<p>
		{t(confirmAct?.what === 'down' ? 'network.stop_confirm' : 'network.restart_confirm', {
			name: confirmAct?.name ?? '',
		})}
	</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirmAct = null)}>{t('ui.cancel')}</Button>
		<Button
			kind="danger"
			onclick={() => confirmAct && act(confirmAct.name, confirmAct.what)}
			testid="iface-act-go"
			>{t(confirmAct?.what === 'down' ? 'network.stop' : 'network.restart')}</Button
		>
	{/snippet}
</Modal>

<Modal
	bind:open={confirmRestart}
	title={t('network.restart_service')}
	testid="iface-restart-confirm"
>
	<p>{t('network.restart_service_confirm')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirmRestart = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={restartNetwork} testid="iface-restart-go"
			>{t('network.restart_service')}</Button
		>
	{/snippet}
</Modal>
