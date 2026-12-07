<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import {
		KeyRound,
		Play,
		Plus,
		Power,
		RefreshCw,
		RotateCw,
		Square,
		Trash2,
	} from '@lucide/svelte';
	import { sshtunnelApi, type SshTunnelAction, type SshTunnelStatus } from './api';
	import { validateKeyName, validateServerId } from './sshtunnel';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(sshtunnelApi(host));
	const canWriteUci = $derived(host.uci.canWrite('sshtunnel'));
	const canControl = $derived(host.hasAccess('nuci-app-sshtunnel', 'write'));

	let status = $state<SshTunnelStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let activeTab = $state('tunnels');
	let newServerName = $state('');
	let serverNameError = $state<string | null>(null);
	let newKeyName = $state('id_ed25519');
	let keyNameError = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const servers = $derived(uci.sections('sshtunnel', 'server'));
	const remoteTunnels = $derived(uci.sections('sshtunnel', 'tunnelR'));
	const localTunnels = $derived(uci.sections('sshtunnel', 'tunnelL'));
	const dynamicTunnels = $derived(uci.sections('sshtunnel', 'tunnelD'));
	const vpnTunnels = $derived(uci.sections('sshtunnel', 'tunnelW'));

	const tabs = $derived([
		{ id: 'tunnels', label: t('app.sshtunnel.tabTunnels') },
		{ id: 'servers', label: t('app.sshtunnel.tabServers') },
		{ id: 'keys', label: t('app.sshtunnel.tabKeys') },
		{ id: 'known_hosts', label: t('app.sshtunnel.tabKnownHosts') },
	]);

	function setOpt(sec: string, key: string, val: string) {
		if (!canWriteUci) return;
		const trimmed = val.trim();
		uci.set('sshtunnel', sec, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(sec: string, key: string, checked: boolean) {
		if (!canWriteUci) return;
		uci.set('sshtunnel', sec, key, checked ? '1' : '0');
	}

	function addServer(event: SubmitEvent) {
		event.preventDefault();
		if (!canWriteUci) return;
		const v = validateServerId(newServerName);
		if (v) {
			serverNameError = t('app.sshtunnel.serverIdInvalid');
			return;
		}
		const name = newServerName.trim();
		if (uci.getSection('sshtunnel', name)) {
			serverNameError = t('app.sshtunnel.serverIdDuplicate');
			return;
		}
		serverNameError = null;
		uci.add('sshtunnel', 'server', name);
		uci.set('sshtunnel', name, 'user', 'root');
		uci.set('sshtunnel', name, 'port', '22');
		uci.set('sshtunnel', name, 'StrictHostKeyChecking', 'accept-new');
		newServerName = '';
	}

	function addTunnel(kind: 'tunnelR' | 'tunnelL' | 'tunnelD' | 'tunnelW') {
		if (!canWriteUci) return;
		const id = uci.add('sshtunnel', kind);
		uci.set('sshtunnel', id, 'enabled', '1');
		if (servers[0]) {
			uci.set('sshtunnel', id, 'server', servers[0]['.name']);
		}
		if (kind === 'tunnelR') {
			uci.set('sshtunnel', id, 'remoteaddress', '*');
			uci.set('sshtunnel', id, 'remoteport', '9009');
			uci.set('sshtunnel', id, 'localaddress', '127.0.0.1');
			uci.set('sshtunnel', id, 'localport', '80');
		} else if (kind === 'tunnelL') {
			uci.set('sshtunnel', id, 'localaddress', '127.0.0.1');
			uci.set('sshtunnel', id, 'localport', '8080');
			uci.set('sshtunnel', id, 'remoteaddress', '127.0.0.1');
			uci.set('sshtunnel', id, 'remoteport', '80');
		} else if (kind === 'tunnelD') {
			uci.set('sshtunnel', id, 'localaddress', '127.0.0.1');
			uci.set('sshtunnel', id, 'localport', '1080');
		} else {
			uci.set('sshtunnel', id, 'vpntype', 'point-to-point');
			uci.set('sshtunnel', id, 'localdev', 'any');
			uci.set('sshtunnel', id, 'remotedev', 'any');
		}
	}

	function clearPoll() {
		if (pollTimer !== null) {
			clearTimeout(pollTimer);
			pollTimer = null;
		}
	}

	async function loadStatus(silent = false) {
		if (!silent) refreshing = true;
		try {
			const next = await api.status();
			if (disposed) return;
			status = next;
			error = null;
			if (next.job?.running) {
				clearPoll();
				pollTimer = setTimeout(() => void loadStatus(true), 700);
			}
		} catch (err) {
			if (!disposed) error = err instanceof Error ? err.message : String(err);
		} finally {
			if (!disposed) {
				loading = false;
				refreshing = false;
			}
		}
	}

	async function handleService(action: SshTunnelAction) {
		if (!canControl || busyAction) return;
		busyAction = action;
		error = null;
		notice = null;
		try {
			await api.service(action);
			for (let i = 0; i < 6; i++) {
				await new Promise((r) => setTimeout(r, 700));
				await loadStatus(true);
				if (status?.job?.running) continue;
				if (action === 'start' && status?.running) break;
				if (action === 'stop' && !status?.running) break;
				if (action !== 'start' && action !== 'stop') break;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	async function handleGenerateKey(event: SubmitEvent) {
		event.preventDefault();
		if (!canControl || busyAction) return;
		const v = validateKeyName(newKeyName);
		if (v) {
			keyNameError = t('app.sshtunnel.keyNameInvalid');
			return;
		}
		keyNameError = null;
		busyAction = 'generate_key';
		error = null;
		notice = null;
		try {
			const res = await api.generateKey(newKeyName.trim());
			if (!res.ok) {
				error = res.error || t('app.sshtunnel.keyGenerateFailed');
			} else {
				notice = t('app.sshtunnel.keyGenerated', { name: res.name, path: res.path });
				await loadStatus(true);
			}
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	onMount(async () => {
		try {
			await uci.load('sshtunnel');
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
		await loadStatus();
	});

	onDestroy(() => {
		disposed = true;
		clearPoll();
	});
</script>

<div class="space-y-6">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold">{t('app.sshtunnel.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.sshtunnel.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.sshtunnel.runningCount', {
							count: String(status.instances.filter((i) => i.running).length),
						})}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.sshtunnel.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="sshtunnel-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.sshtunnel.refresh')}
			</button>
		</div>
	</div>

	{#if error}
		<div role="alert" class="alert alert-error text-sm">{error}</div>
	{/if}

	{#if notice}
		<div role="status" class="alert alert-success text-sm">{notice}</div>
	{/if}

	{#if loading && !status}
		<div class="flex items-center gap-3 py-8 text-sm">
			<span class="loading loading-spinner loading-md"></span>
			<span>{t('app.sshtunnel.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">
			{t('app.sshtunnel.notInstalled')}
		</div>
	{:else if status}
		<Section title={t('app.sshtunnel.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running
							? t('app.sshtunnel.statusRunning')
							: t('app.sshtunnel.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled
							? t('app.sshtunnel.bootEnabled')
							: t('app.sshtunnel.bootDisabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						<span class="badge badge-outline font-mono text-xs">
							{inst.name}{inst.pid ? ` (${inst.pid})` : ''}
						</span>
					{/each}
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.sshtunnel.jobRunning')}</span>
					{/if}
				</div>
				{#if canControl}
					<div class="flex flex-wrap gap-2">
						{#if status.running}
							<button
								type="button"
								class="btn btn-sm btn-outline"
								onclick={() => void handleService('restart')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="sshtunnel-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.sshtunnel.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="sshtunnel-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.sshtunnel.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="sshtunnel-start"
							>
								<Play class="h-4 w-4" />
								{t('app.sshtunnel.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="sshtunnel-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled
								? t('app.sshtunnel.disableBoot')
								: t('app.sshtunnel.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm"
						>{t('app.sshtunnel.readOnlyNotice')}</span
					>
				{/if}
			</div>
		</Section>

		<Tabs {tabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'tunnels'}
					<div class="space-y-6">
						<!-- Local Tunnels (-L) -->
						<Section title={t('app.sshtunnel.localTunnels')}>
							<p class="text-base-content/70 mb-3 text-sm">
								{t('app.sshtunnel.localTunnelsHint')}
							</p>
							{#if localTunnels.length === 0}
								<p class="text-base-content/70 mb-3 text-sm">
									{t('app.sshtunnel.noTunnels')}
								</p>
							{:else}
								<div class="space-y-3">
									{#each localTunnels as item (item['.name'])}
										<div class="border-base-300 rounded-box border p-3">
											<div class="grid grid-cols-1 gap-3 md:grid-cols-6">
												<div class="flex items-end">
													<label
														class="inline-flex cursor-pointer items-center gap-2 text-sm"
													>
														<input
															type="checkbox"
															class="checkbox checkbox-sm"
															checked={String(item.enabled ?? '1') !==
																'0'}
															disabled={!canWriteUci}
															onchange={(e) =>
																setFlag(
																	item['.name'],
																	'enabled',
																	e.currentTarget.checked,
																)}
														/>
														<span>{t('app.sshtunnel.enabled')}</span>
													</label>
												</div>
												<div>
													<label
														for={`tl-srv-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.server')}
													</label>
													<select
														id={`tl-srv-${item['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(item.server ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																item['.name'],
																'server',
																e.currentTarget.value,
															)}
														data-testid={`tunnelL-server-${item['.name']}`}
													>
														<option value=""
															>{t(
																'app.sshtunnel.selectServer',
															)}</option
														>
														{#each servers as s (s['.name'])}
															<option value={s['.name']}>
																{s['.name']}{s.hostname
																	? ` (${s.hostname})`
																	: ''}
															</option>
														{/each}
													</select>
												</div>
												<div>
													<label
														for={`tl-la-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.localAddress')}
													</label>
													<input
														id={`tl-la-${item['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(item.localaddress ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																item['.name'],
																'localaddress',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`tl-lp-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.localPort')}
													</label>
													<input
														id={`tl-lp-${item['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(item.localport ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																item['.name'],
																'localport',
																e.currentTarget.value,
															)}
														data-testid="tunnelL-localport"
													/>
												</div>
												<div>
													<label
														for={`tl-ra-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.remoteAddress')}
													</label>
													<input
														id={`tl-ra-${item['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(item.remoteaddress ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																item['.name'],
																'remoteaddress',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div class="flex items-end gap-2">
													<div class="flex-1">
														<label
															for={`tl-rp-${item['.name']}`}
															class="mb-1 block text-xs font-medium"
														>
															{t('app.sshtunnel.remotePort')}
														</label>
														<input
															id={`tl-rp-${item['.name']}`}
															type="text"
															class="input input-sm input-bordered w-full font-mono"
															value={String(item.remoteport ?? '')}
															disabled={!canWriteUci}
															oninput={(e) =>
																setOpt(
																	item['.name'],
																	'remoteport',
																	e.currentTarget.value,
																)}
														/>
													</div>
													{#if canWriteUci}
														<button
															type="button"
															class="btn btn-sm btn-error btn-outline"
															onclick={() =>
																uci.remove(
																	'sshtunnel',
																	item['.name'],
																)}
															aria-label={t('app.sshtunnel.remove')}
														>
															<Trash2 class="h-4 w-4" />
														</button>
													{/if}
												</div>
											</div>
										</div>
									{/each}
								</div>
							{/if}
							{#if canWriteUci}
								<button
									type="button"
									class="btn btn-sm btn-outline mt-3"
									onclick={() => addTunnel('tunnelL')}
									data-testid="sshtunnel-add-local"
								>
									<Plus class="h-4 w-4" />
									{t('app.sshtunnel.addLocal')}
								</button>
							{/if}
						</Section>

						<!-- Remote Tunnels (-R) -->
						<Section title={t('app.sshtunnel.remoteTunnels')}>
							<p class="text-base-content/70 mb-3 text-sm">
								{t('app.sshtunnel.remoteTunnelsHint')}
							</p>
							{#if remoteTunnels.length === 0}
								<p class="text-base-content/70 mb-3 text-sm">
									{t('app.sshtunnel.noTunnels')}
								</p>
							{:else}
								<div class="space-y-3">
									{#each remoteTunnels as item (item['.name'])}
										<div class="border-base-300 rounded-box border p-3">
											<div class="grid grid-cols-1 gap-3 md:grid-cols-6">
												<div class="flex items-end">
													<label
														class="inline-flex cursor-pointer items-center gap-2 text-sm"
													>
														<input
															type="checkbox"
															class="checkbox checkbox-sm"
															checked={String(item.enabled ?? '1') !==
																'0'}
															disabled={!canWriteUci}
															onchange={(e) =>
																setFlag(
																	item['.name'],
																	'enabled',
																	e.currentTarget.checked,
																)}
														/>
														<span>{t('app.sshtunnel.enabled')}</span>
													</label>
												</div>
												<div>
													<label
														for={`tr-srv-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.server')}
													</label>
													<select
														id={`tr-srv-${item['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(item.server ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																item['.name'],
																'server',
																e.currentTarget.value,
															)}
													>
														<option value=""
															>{t(
																'app.sshtunnel.selectServer',
															)}</option
														>
														{#each servers as s (s['.name'])}
															<option value={s['.name']}
																>{s['.name']}</option
															>
														{/each}
													</select>
												</div>
												<div>
													<label
														for={`tr-ra-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.remoteAddress')}
													</label>
													<input
														id={`tr-ra-${item['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(item.remoteaddress ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																item['.name'],
																'remoteaddress',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`tr-rp-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.remotePort')}
													</label>
													<input
														id={`tr-rp-${item['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(item.remoteport ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																item['.name'],
																'remoteport',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`tr-la-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.localAddress')}
													</label>
													<input
														id={`tr-la-${item['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(item.localaddress ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																item['.name'],
																'localaddress',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div class="flex items-end gap-2">
													<div class="flex-1">
														<label
															for={`tr-lp-${item['.name']}`}
															class="mb-1 block text-xs font-medium"
														>
															{t('app.sshtunnel.localPort')}
														</label>
														<input
															id={`tr-lp-${item['.name']}`}
															type="text"
															class="input input-sm input-bordered w-full font-mono"
															value={String(item.localport ?? '')}
															disabled={!canWriteUci}
															oninput={(e) =>
																setOpt(
																	item['.name'],
																	'localport',
																	e.currentTarget.value,
																)}
														/>
													</div>
													{#if canWriteUci}
														<button
															type="button"
															class="btn btn-sm btn-error btn-outline"
															onclick={() =>
																uci.remove(
																	'sshtunnel',
																	item['.name'],
																)}
															aria-label={t('app.sshtunnel.remove')}
														>
															<Trash2 class="h-4 w-4" />
														</button>
													{/if}
												</div>
											</div>
										</div>
									{/each}
								</div>
							{/if}
							{#if canWriteUci}
								<button
									type="button"
									class="btn btn-sm btn-outline mt-3"
									onclick={() => addTunnel('tunnelR')}
								>
									<Plus class="h-4 w-4" />
									{t('app.sshtunnel.addRemote')}
								</button>
							{/if}
						</Section>

						<!-- Dynamic SOCKS Tunnels (-D) -->
						<Section title={t('app.sshtunnel.dynamicTunnels')}>
							<p class="text-base-content/70 mb-3 text-sm">
								{t('app.sshtunnel.dynamicTunnelsHint')}
							</p>
							{#if dynamicTunnels.length === 0}
								<p class="text-base-content/70 mb-3 text-sm">
									{t('app.sshtunnel.noTunnels')}
								</p>
							{:else}
								<div class="space-y-3">
									{#each dynamicTunnels as item (item['.name'])}
										<div class="border-base-300 rounded-box border p-3">
											<div class="grid grid-cols-1 gap-3 md:grid-cols-4">
												<div class="flex items-end">
													<label
														class="inline-flex cursor-pointer items-center gap-2 text-sm"
													>
														<input
															type="checkbox"
															class="checkbox checkbox-sm"
															checked={String(item.enabled ?? '1') !==
																'0'}
															disabled={!canWriteUci}
															onchange={(e) =>
																setFlag(
																	item['.name'],
																	'enabled',
																	e.currentTarget.checked,
																)}
														/>
														<span>{t('app.sshtunnel.enabled')}</span>
													</label>
												</div>
												<div>
													<label
														for={`td-srv-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.server')}
													</label>
													<select
														id={`td-srv-${item['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(item.server ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																item['.name'],
																'server',
																e.currentTarget.value,
															)}
													>
														<option value=""
															>{t(
																'app.sshtunnel.selectServer',
															)}</option
														>
														{#each servers as s (s['.name'])}
															<option value={s['.name']}
																>{s['.name']}</option
															>
														{/each}
													</select>
												</div>
												<div>
													<label
														for={`td-la-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.localAddress')}
													</label>
													<input
														id={`td-la-${item['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(item.localaddress ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																item['.name'],
																'localaddress',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div class="flex items-end gap-2">
													<div class="flex-1">
														<label
															for={`td-lp-${item['.name']}`}
															class="mb-1 block text-xs font-medium"
														>
															{t('app.sshtunnel.localPort')}
														</label>
														<input
															id={`td-lp-${item['.name']}`}
															type="text"
															class="input input-sm input-bordered w-full font-mono"
															value={String(item.localport ?? '')}
															disabled={!canWriteUci}
															oninput={(e) =>
																setOpt(
																	item['.name'],
																	'localport',
																	e.currentTarget.value,
																)}
														/>
													</div>
													{#if canWriteUci}
														<button
															type="button"
															class="btn btn-sm btn-error btn-outline"
															onclick={() =>
																uci.remove(
																	'sshtunnel',
																	item['.name'],
																)}
															aria-label={t('app.sshtunnel.remove')}
														>
															<Trash2 class="h-4 w-4" />
														</button>
													{/if}
												</div>
											</div>
										</div>
									{/each}
								</div>
							{/if}
							{#if canWriteUci}
								<button
									type="button"
									class="btn btn-sm btn-outline mt-3"
									onclick={() => addTunnel('tunnelD')}
								>
									<Plus class="h-4 w-4" />
									{t('app.sshtunnel.addDynamic')}
								</button>
							{/if}
						</Section>

						<!-- VPN Tunnels (-w) -->
						<Section title={t('app.sshtunnel.vpnTunnels')}>
							<p class="text-base-content/70 mb-3 text-sm">
								{t('app.sshtunnel.vpnTunnelsHint')}
							</p>
							{#if vpnTunnels.length === 0}
								<p class="text-base-content/70 mb-3 text-sm">
									{t('app.sshtunnel.noTunnels')}
								</p>
							{:else}
								<div class="space-y-3">
									{#each vpnTunnels as item (item['.name'])}
										<div class="border-base-300 rounded-box border p-3">
											<div class="grid grid-cols-1 gap-3 md:grid-cols-5">
												<div class="flex items-end">
													<label
														class="inline-flex cursor-pointer items-center gap-2 text-sm"
													>
														<input
															type="checkbox"
															class="checkbox checkbox-sm"
															checked={String(item.enabled ?? '1') !==
																'0'}
															disabled={!canWriteUci}
															onchange={(e) =>
																setFlag(
																	item['.name'],
																	'enabled',
																	e.currentTarget.checked,
																)}
														/>
														<span>{t('app.sshtunnel.enabled')}</span>
													</label>
												</div>
												<div>
													<label
														for={`tw-srv-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.server')}
													</label>
													<select
														id={`tw-srv-${item['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(item.server ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																item['.name'],
																'server',
																e.currentTarget.value,
															)}
													>
														<option value=""
															>{t(
																'app.sshtunnel.selectServer',
															)}</option
														>
														{#each servers as s (s['.name'])}
															<option value={s['.name']}
																>{s['.name']}</option
															>
														{/each}
													</select>
												</div>
												<div>
													<label
														for={`tw-type-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.vpnType')}
													</label>
													<select
														id={`tw-type-${item['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(
															item.vpntype ?? 'point-to-point',
														)}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																item['.name'],
																'vpntype',
																e.currentTarget.value,
															)}
													>
														<option value="point-to-point"
															>TUN (point-to-point)</option
														>
														<option value="ethernet"
															>TAP (ethernet)</option
														>
													</select>
												</div>
												<div>
													<label
														for={`tw-ld-${item['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.localDev')}
													</label>
													<input
														id={`tw-ld-${item['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(item.localdev ?? 'any')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																item['.name'],
																'localdev',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div class="flex items-end gap-2">
													<div class="flex-1">
														<label
															for={`tw-rd-${item['.name']}`}
															class="mb-1 block text-xs font-medium"
														>
															{t('app.sshtunnel.remoteDev')}
														</label>
														<input
															id={`tw-rd-${item['.name']}`}
															type="text"
															class="input input-sm input-bordered w-full font-mono"
															value={String(item.remotedev ?? 'any')}
															disabled={!canWriteUci}
															oninput={(e) =>
																setOpt(
																	item['.name'],
																	'remotedev',
																	e.currentTarget.value,
																)}
														/>
													</div>
													{#if canWriteUci}
														<button
															type="button"
															class="btn btn-sm btn-error btn-outline"
															onclick={() =>
																uci.remove(
																	'sshtunnel',
																	item['.name'],
																)}
															aria-label={t('app.sshtunnel.remove')}
														>
															<Trash2 class="h-4 w-4" />
														</button>
													{/if}
												</div>
											</div>
										</div>
									{/each}
								</div>
							{/if}
							{#if canWriteUci}
								<button
									type="button"
									class="btn btn-sm btn-outline mt-3"
									onclick={() => addTunnel('tunnelW')}
								>
									<Plus class="h-4 w-4" />
									{t('app.sshtunnel.addVpn')}
								</button>
							{/if}
						</Section>
					</div>
				{:else if tab === 'servers'}
					<Section title={t('app.sshtunnel.serversTitle')}>
						{#if servers.length === 0}
							<p class="text-base-content/70 mb-4 text-sm">
								{t('app.sshtunnel.noServers')}
							</p>
						{:else}
							<div class="space-y-4">
								{#each servers as srv (srv['.name'])}
									<div class="border-base-300 rounded-box border p-4">
										<div class="mb-3 flex items-center justify-between gap-2">
											<h3 class="font-mono text-base font-semibold">
												{srv['.name']}
											</h3>
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-xs btn-error btn-outline"
													onclick={() =>
														uci.remove('sshtunnel', srv['.name'])}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.sshtunnel.remove')}
												</button>
											{/if}
										</div>
										<div class="grid grid-cols-1 gap-3 md:grid-cols-4">
											<div>
												<label
													for={`srv-host-${srv['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.sshtunnel.hostname')}
												</label>
												<input
													id={`srv-host-${srv['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(srv.hostname ?? '')}
													placeholder="example.com"
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															srv['.name'],
															'hostname',
															e.currentTarget.value,
														)}
													data-testid={`server-hostname-${srv['.name']}`}
												/>
											</div>
											<div>
												<label
													for={`srv-port-${srv['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.sshtunnel.port')}
												</label>
												<input
													id={`srv-port-${srv['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(srv.port ?? '22')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															srv['.name'],
															'port',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`srv-user-${srv['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.sshtunnel.user')}
												</label>
												<input
													id={`srv-user-${srv['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(srv.user ?? 'root')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															srv['.name'],
															'user',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`srv-id-${srv['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.sshtunnel.identityFile')}
												</label>
												<select
													id={`srv-id-${srv['.name']}`}
													class="select select-sm select-bordered w-full font-mono"
													value={String(srv.IdentityFile ?? '')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															srv['.name'],
															'IdentityFile',
															e.currentTarget.value,
														)}
													data-testid={`server-identity-${srv['.name']}`}
												>
													<option value=""
														>{t('app.sshtunnel.defaultKey')}</option
													>
													{#each status?.keys ?? [] as k (k.name)}
														<option value={k.path}>{k.name}</option>
													{/each}
												</select>
											</div>
										</div>
										<details class="mt-3">
											<summary class="cursor-pointer text-xs font-medium">
												{t('app.sshtunnel.advancedOptions')}
											</summary>
											<div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
												<div>
													<label
														for={`srv-strict-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.strictHostKey')}
													</label>
													<select
														id={`srv-strict-${srv['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(
															srv.StrictHostKeyChecking ??
																'accept-new',
														)}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																srv['.name'],
																'StrictHostKeyChecking',
																e.currentTarget.value,
															)}
														data-testid={`server-strict-${srv['.name']}`}
													>
														<option value="accept-new"
															>accept-new</option
														>
														<option value="yes">yes</option>
														<option value="no">no</option>
													</select>
												</div>
												<div>
													<label
														for={`srv-log-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.logLevel')}
													</label>
													<select
														id={`srv-log-${srv['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(srv.LogLevel ?? 'INFO')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																srv['.name'],
																'LogLevel',
																e.currentTarget.value,
															)}
													>
														{#each ['QUIET', 'FATAL', 'ERROR', 'INFO', 'VERBOSE', 'DEBUG', 'DEBUG2', 'DEBUG3'] as lvl (lvl)}
															<option value={lvl}>{lvl}</option>
														{/each}
													</select>
												</div>
												<div>
													<label
														for={`srv-comp-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.compression')}
													</label>
													<select
														id={`srv-comp-${srv['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(srv.Compression ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																srv['.name'],
																'Compression',
																e.currentTarget.value,
															)}
													>
														<option value="">default</option>
														<option value="yes">yes</option>
														<option value="no">no</option>
													</select>
												</div>
												<div>
													<label
														for={`srv-retry-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.retryDelay')}
													</label>
													<input
														id={`srv-retry-${srv['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(srv.retrydelay ?? '')}
														placeholder="60"
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																srv['.name'],
																'retrydelay',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`srv-sai-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.aliveInterval')}
													</label>
													<input
														id={`srv-sai-${srv['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(
															srv.ServerAliveInterval ?? '',
														)}
														placeholder="60"
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																srv['.name'],
																'ServerAliveInterval',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`srv-sac-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.aliveCountMax')}
													</label>
													<input
														id={`srv-sac-${srv['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(
															srv.ServerAliveCountMax ?? '',
														)}
														placeholder="3"
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																srv['.name'],
																'ServerAliveCountMax',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`srv-chip-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.checkHostIp')}
													</label>
													<select
														id={`srv-chip-${srv['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(srv.CheckHostIP ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																srv['.name'],
																'CheckHostIP',
																e.currentTarget.value,
															)}
													>
														<option value="">default</option>
														<option value="yes">yes</option>
														<option value="no">no</option>
													</select>
												</div>
												<div>
													<label
														for={`srv-tcpka-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.tcpKeepAlive')}
													</label>
													<select
														id={`srv-tcpka-${srv['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(srv.TCPKeepAlive ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																srv['.name'],
																'TCPKeepAlive',
																e.currentTarget.value,
															)}
													>
														<option value="">default</option>
														<option value="yes">yes</option>
														<option value="no">no</option>
													</select>
												</div>
												<div>
													<label
														for={`srv-dns-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.verifyHostKeyDns')}
													</label>
													<select
														id={`srv-dns-${srv['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(srv.VerifyHostKeyDNS ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																srv['.name'],
																'VerifyHostKeyDNS',
																e.currentTarget.value,
															)}
													>
														<option value="">default</option>
														<option value="yes">yes</option>
														<option value="no">no</option>
													</select>
												</div>
												<div class="md:col-span-3">
													<label
														for={`srv-proxy-${srv['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.sshtunnel.proxyCommand')}
													</label>
													<input
														id={`srv-proxy-${srv['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(srv.ProxyCommand ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																srv['.name'],
																'ProxyCommand',
																e.currentTarget.value,
															)}
													/>
												</div>
											</div>
										</details>
									</div>
								{/each}
							</div>
						{/if}

						{#if canWriteUci}
							<form
								class="border-base-300 mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
								onsubmit={addServer}
							>
								<div class="min-w-52 flex-1">
									<label
										for="sshtunnel-new-server"
										class="mb-1 block text-sm font-medium"
									>
										{t('app.sshtunnel.newServerId')}
									</label>
									<input
										id="sshtunnel-new-server"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={newServerName}
										placeholder="bastion"
										oninput={() => {
											serverNameError = null;
										}}
										data-testid="sshtunnel-server-input"
									/>
									{#if serverNameError}
										<p class="text-error mt-1 text-xs">{serverNameError}</p>
									{/if}
								</div>
								<button
									type="submit"
									class="btn btn-sm btn-primary"
									data-testid="sshtunnel-server-add"
								>
									<Plus class="h-4 w-4" />
									{t('app.sshtunnel.addServer')}
								</button>
							</form>
						{/if}
					</Section>
				{:else if tab === 'keys'}
					<Section title={t('app.sshtunnel.keysTitle')}>
						<p class="text-base-content/70 mb-4 text-sm">
							{t('app.sshtunnel.keysHint')}
						</p>
						{#if (status?.keys ?? []).length === 0}
							<p class="text-base-content/70 mb-4 text-sm">
								{t('app.sshtunnel.noKeys')}
							</p>
						{:else}
							<div class="overflow-x-auto">
								<table class="table-sm table" data-testid="sshtunnel-keys-table">
									<thead>
										<tr>
											<th>{t('app.sshtunnel.keyName')}</th>
											<th>{t('app.sshtunnel.keyPath')}</th>
											<th>{t('app.sshtunnel.publicKey')}</th>
										</tr>
									</thead>
									<tbody>
										{#each status?.keys ?? [] as k (k.name)}
											<tr>
												<td class="font-mono font-medium">{k.name}</td>
												<td class="font-mono text-xs">{k.path}</td>
												<td class="font-mono text-xs break-all"
													>{k.public_key}</td
												>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}

						{#if canControl}
							<form
								class="border-base-300 mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
								onsubmit={handleGenerateKey}
							>
								<div class="min-w-52 flex-1">
									<label
										for="sshtunnel-key-name"
										class="mb-1 block text-sm font-medium"
									>
										{t('app.sshtunnel.newKeyLabel')}
									</label>
									<input
										id="sshtunnel-key-name"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={newKeyName}
										oninput={() => {
											keyNameError = null;
										}}
										data-testid="sshtunnel-key-input"
									/>
									{#if keyNameError}
										<p class="text-error mt-1 text-xs">{keyNameError}</p>
									{/if}
								</div>
								<button
									type="submit"
									class="btn btn-sm btn-primary"
									disabled={busyAction !== null}
									data-testid="sshtunnel-key-generate"
								>
									<KeyRound class="h-4 w-4" />
									{t('app.sshtunnel.generateKey')}
								</button>
							</form>
						{/if}
					</Section>
				{:else}
					<Section title={t('app.sshtunnel.knownHostsTitle')}>
						{#if (status?.known_hosts ?? []).length === 0}
							<p class="text-base-content/70 text-sm">
								{t('app.sshtunnel.noKnownHosts')}
							</p>
						{:else}
							<div class="overflow-x-auto">
								<table class="table-sm table" data-testid="sshtunnel-known-hosts">
									<thead>
										<tr>
											<th>{t('app.sshtunnel.host')}</th>
											<th>{t('app.sshtunnel.publicKey')}</th>
										</tr>
									</thead>
									<tbody>
										{#each status?.known_hosts ?? [] as h, idx (idx)}
											<tr>
												<td class="font-mono text-xs">{h.host}</td>
												<td class="font-mono text-xs break-all">{h.key}</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
					</Section>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
