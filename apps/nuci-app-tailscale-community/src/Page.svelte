<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import { LogOut, Play, Power, RefreshCw, RotateCw, Save, Square } from '@lucide/svelte';
	import {
		tailscaleApi,
		type TailscaleOp,
		type TailscalePrefs,
		type TailscaleServiceAction,
		type TailscaleStatus,
	} from './api';
	import { formatBytes, parseCidrRoutes, validateUdpPort } from './tailscale';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(tailscaleApi(host));
	const canWriteUci = $derived(host.uci.canWrite('tailscale'));
	const canControl = $derived(host.hasAccess('nuci-app-tailscale-community', 'write'));

	let status = $state<TailscaleStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let activeTab = $state('status');

	let prefsDraft = $state<TailscalePrefs>({
		accept_routes: false,
		advertise_exit_node: false,
		advertise_routes: [],
		exit_node: '',
		exit_node_allow_lan_access: false,
		shields_up: false,
		ssh: false,
		run_webclient: false,
		snat_subnet_routes: true,
		accept_dns: true,
	});
	let routesText = $state('');
	let routesError = $state<string | null>(null);
	let prefsDirty = $state(false);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const uciSec = $derived(uci.getSection('tailscale', 'settings'));
	const portVal = $derived(String(uciSec?.port ?? '41641'));
	const fwModeVal = $derived(String(uciSec?.fw_mode ?? 'nftables'));
	const stateFileVal = $derived(String(uciSec?.state_file ?? '/etc/tailscale/tailscaled.state'));
	const logStdoutVal = $derived(String(uciSec?.log_stdout ?? '1') !== '0');
	const logStderrVal = $derived(String(uciSec?.log_stderr ?? '1') !== '0');
	const portValid = $derived(validateUdpPort(portVal));

	const tabs = $derived([
		{ id: 'status', label: t('app.tailscale.tabStatus') },
		{ id: 'prefs', label: t('app.tailscale.tabPrefs') },
		{ id: 'daemon', label: t('app.tailscale.tabDaemon') },
	]);

	function setUciOpt(key: string, val: string) {
		if (!canWriteUci) return;
		const trimmed = val.trim();
		uci.set('tailscale', 'settings', key, trimmed === '' ? undefined : trimmed);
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
			if (!prefsDirty && next.prefs) {
				prefsDraft = {
					...next.prefs,
					advertise_routes: [...(next.prefs.advertise_routes ?? [])],
				};
				routesText = (next.prefs.advertise_routes ?? []).join(', ');
			}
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

	async function handleService(act: TailscaleServiceAction) {
		if (!canControl || busyAction) return;
		busyAction = act;
		error = null;
		notice = null;
		try {
			await api.service(act);
			for (let i = 0; i < 8; i++) {
				await new Promise((r) => setTimeout(r, 700));
				await loadStatus(true);
				if (status?.job?.running) continue;
				if (act === 'start' && status?.running) break;
				if (act === 'stop' && !status?.running) break;
				if (act !== 'start' && act !== 'stop') break;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	async function handleOp(op: TailscaleOp) {
		if (!canControl || busyAction) return;
		busyAction = op;
		error = null;
		notice = null;
		try {
			await api.action(op);
			for (let i = 0; i < 6; i++) {
				await new Promise((r) => setTimeout(r, 700));
				await loadStatus(true);
				if (!status?.job?.running) break;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	async function handleApplyPrefs(event: SubmitEvent) {
		event.preventDefault();
		if (!canControl || busyAction) return;
		const parsed = parseCidrRoutes(routesText);
		if (parsed.invalid.length > 0) {
			routesError = t('app.tailscale.routesInvalid', { list: parsed.invalid.join(', ') });
			return;
		}
		routesError = null;
		busyAction = 'apply_prefs';
		error = null;
		notice = null;
		try {
			await api.applyPrefs({ ...prefsDraft, advertise_routes: parsed.routes });
			prefsDirty = false;
			for (let i = 0; i < 6; i++) {
				await new Promise((r) => setTimeout(r, 700));
				await loadStatus(true);
				if (!status?.job?.running) break;
			}
			notice = t('app.tailscale.prefsApplied');
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	onMount(async () => {
		try {
			await uci.load('tailscale');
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
			<h1 class="text-2xl font-bold">{t('app.tailscale.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.tailscale.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status?.version}
				<span class="badge badge-outline font-mono">v{status.version}</span>
			{/if}
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.tailscale.runningPid', { pid: String(status.pid ?? '') })}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.tailscale.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="tailscale-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.tailscale.refresh')}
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
			<span>{t('app.tailscale.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">
			{t('app.tailscale.notInstalled')}
		</div>
	{:else if status}
		<Section title={t('app.tailscale.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running
							? t('app.tailscale.statusRunning')
							: t('app.tailscale.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled
							? t('app.tailscale.bootEnabled')
							: t('app.tailscale.bootDisabled')}
					</span>
					{#if status.running && status.backend_state}
						<span
							class="badge badge-outline font-mono"
							data-testid="tailscale-backend-state"
						>
							{status.backend_state}
						</span>
					{/if}
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.tailscale.jobRunning')}</span>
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
								data-testid="tailscale-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.tailscale.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="tailscale-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.tailscale.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="tailscale-start"
							>
								<Play class="h-4 w-4" />
								{t('app.tailscale.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="tailscale-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled
								? t('app.tailscale.disableBoot')
								: t('app.tailscale.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm"
						>{t('app.tailscale.readOnlyNotice')}</span
					>
				{/if}
			</div>
		</Section>

		<Tabs {tabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'status'}
					<div class="space-y-6">
						<Section title={t('app.tailscale.nodeSummary')}>
							<dl
								class="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 md:grid-cols-3"
								data-testid="tailscale-summary"
							>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.tailscale.backendState')}
									</dt>
									<dd class="font-mono font-medium">
										{status?.backend_state || '—'}
									</dd>
								</div>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.tailscale.version')}
									</dt>
									<dd class="font-mono font-medium">{status?.version || '—'}</dd>
								</div>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.tailscale.tailnet')}
									</dt>
									<dd class="font-mono font-medium">{status?.tailnet || '—'}</dd>
								</div>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.tailscale.ipv4')}
									</dt>
									<dd class="font-mono font-medium">{status?.ipv4 || '—'}</dd>
								</div>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.tailscale.ipv6')}
									</dt>
									<dd class="font-mono font-medium break-all">
										{status?.ipv6 || '—'}
									</dd>
								</div>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.tailscale.tunMode')}
									</dt>
									<dd class="font-mono font-medium">
										{status?.tun
											? t('app.tailscale.tunActive')
											: t('app.tailscale.tunUserspace')}
									</dd>
								</div>
							</dl>

							{#if status?.auth_url && status.auth_url.startsWith('https://')}
								<div class="mt-4">
									<a
										href={status.auth_url}
										target="_blank"
										rel="noopener noreferrer"
										class="btn btn-sm btn-primary"
									>
										{t('app.tailscale.authLink')}
									</a>
								</div>
							{/if}

							{#if (status?.health ?? []).length > 0}
								<div role="alert" class="alert alert-warning mt-4 text-xs">
									<ul class="list-disc pl-4">
										{#each status?.health ?? [] as msg, idx (idx)}
											<li>{msg}</li>
										{/each}
									</ul>
								</div>
							{/if}

							{#if canControl && status?.running}
								<div
									class="border-base-300 mt-4 flex flex-wrap gap-2 border-t pt-4"
								>
									<button
										type="button"
										class="btn btn-sm btn-outline"
										onclick={() => void handleOp('up')}
										disabled={busyAction !== null || status?.job?.running}
									>
										<Play class="h-4 w-4" />
										{t('app.tailscale.connect')}
									</button>
									<button
										type="button"
										class="btn btn-sm btn-outline"
										onclick={() => void handleOp('down')}
										disabled={busyAction !== null || status?.job?.running}
									>
										<Square class="h-4 w-4" />
										{t('app.tailscale.disconnect')}
									</button>
									<button
										type="button"
										class="btn btn-sm btn-error btn-outline"
										onclick={() => void handleOp('logout')}
										disabled={busyAction !== null || status?.job?.running}
									>
										<LogOut class="h-4 w-4" />
										{t('app.tailscale.logout')}
									</button>
								</div>
							{/if}
						</Section>

						<Section title={t('app.tailscale.peersTitle')}>
							{#if (status?.peers ?? []).length === 0}
								<p class="text-base-content/70 text-sm">
									{t('app.tailscale.noPeers')}
								</p>
							{:else}
								<div class="overflow-x-auto">
									<table class="table-sm table">
										<thead>
											<tr>
												<th>{t('app.tailscale.colHost')}</th>
												<th>{t('app.tailscale.colIp')}</th>
												<th>{t('app.tailscale.colOs')}</th>
												<th>{t('app.tailscale.colEndpoint')}</th>
												<th>{t('app.tailscale.colStatus')}</th>
												<th>{t('app.tailscale.colTraffic')}</th>
											</tr>
										</thead>
										<tbody>
											{#each status?.peers ?? [] as peer (peer.id)}
												<tr>
													<td class="font-mono font-medium"
														>{peer.hostname}</td
													>
													<td class="font-mono text-xs"
														>{peer.ips.join(', ')}</td
													>
													<td class="text-xs">{peer.os}</td>
													<td class="font-mono text-xs"
														>{peer.endpoint || '—'}</td
													>
													<td>
														<span
															class="badge {peer.online
																? 'badge-success'
																: 'badge-ghost'}"
														>
															{peer.online
																? t('app.tailscale.online')
																: t('app.tailscale.offline')}
														</span>
													</td>
													<td class="font-mono text-xs">
														{formatBytes(peer.rx_bytes)} / {formatBytes(
															peer.tx_bytes,
														)}
													</td>
												</tr>
											{/each}
										</tbody>
									</table>
								</div>
							{/if}
						</Section>
					</div>
				{:else if tab === 'prefs'}
					<Section title={t('app.tailscale.prefsTitle')}>
						{#if !status?.running}
							<p class="text-base-content/70 text-sm">
								{t('app.tailscale.prefsStoppedHint')}
							</p>
						{:else}
							<form class="space-y-4" onsubmit={handleApplyPrefs}>
								<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											bind:checked={prefsDraft.accept_routes}
											disabled={!canControl}
											onchange={() => {
												prefsDirty = true;
											}}
										/>
										<span>{t('app.tailscale.acceptRoutes')}</span>
									</label>
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											bind:checked={prefsDraft.advertise_exit_node}
											disabled={!canControl}
											onchange={() => {
												prefsDirty = true;
											}}
										/>
										<span>{t('app.tailscale.advertiseExitNode')}</span>
									</label>
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											bind:checked={prefsDraft.exit_node_allow_lan_access}
											disabled={!canControl}
											onchange={() => {
												prefsDirty = true;
											}}
										/>
										<span>{t('app.tailscale.exitNodeAllowLan')}</span>
									</label>
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											bind:checked={prefsDraft.shields_up}
											disabled={!canControl}
											onchange={() => {
												prefsDirty = true;
											}}
										/>
										<span>{t('app.tailscale.shieldsUp')}</span>
									</label>
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											bind:checked={prefsDraft.ssh}
											disabled={!canControl}
											onchange={() => {
												prefsDirty = true;
											}}
										/>
										<span>{t('app.tailscale.ssh')}</span>
									</label>
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											bind:checked={prefsDraft.run_webclient}
											disabled={!canControl}
											onchange={() => {
												prefsDirty = true;
											}}
										/>
										<span>{t('app.tailscale.runWebclient')}</span>
									</label>
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											bind:checked={prefsDraft.snat_subnet_routes}
											disabled={!canControl}
											onchange={() => {
												prefsDirty = true;
											}}
										/>
										<span>{t('app.tailscale.snatSubnet')}</span>
									</label>
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											bind:checked={prefsDraft.accept_dns}
											disabled={!canControl}
											onchange={() => {
												prefsDirty = true;
											}}
										/>
										<span>{t('app.tailscale.acceptDns')}</span>
									</label>
								</div>

								<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
									<div>
										<label
											for="ts-routes"
											class="mb-1 block text-sm font-medium"
										>
											{t('app.tailscale.advertiseRoutes')}
										</label>
										<input
											id="ts-routes"
											type="text"
											class="input input-sm input-bordered w-full font-mono"
											bind:value={routesText}
											placeholder="192.168.1.0/24"
											disabled={!canControl}
											oninput={() => {
												prefsDirty = true;
												routesError = null;
											}}
										/>
										{#if routesError}
											<p class="text-error mt-1 text-xs">{routesError}</p>
										{/if}
									</div>
									<div>
										<label for="ts-exit" class="mb-1 block text-sm font-medium">
											{t('app.tailscale.exitNode')}
										</label>
										<input
											id="ts-exit"
											type="text"
											class="input input-sm input-bordered w-full font-mono"
											bind:value={prefsDraft.exit_node}
											disabled={!canControl}
											oninput={() => {
												prefsDirty = true;
											}}
										/>
									</div>
								</div>

								{#if canControl}
									<div class="flex justify-end">
										<button
											type="submit"
											class="btn btn-sm btn-primary"
											disabled={busyAction !== null || status?.job?.running}
											data-testid="tailscale-apply-prefs"
										>
											<Save class="h-4 w-4" />
											{t('app.tailscale.applyPrefs')}
										</button>
									</div>
								{/if}
							</form>
						{/if}
					</Section>
				{:else}
					<Section title={t('app.tailscale.daemonTitle')}>
						<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
							<div>
								<label for="ts-port" class="mb-1 block text-sm font-medium">
									{t('app.tailscale.udpPort')}
								</label>
								<input
									id="ts-port"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={portVal}
									disabled={!canWriteUci}
									oninput={(e) => setUciOpt('port', e.currentTarget.value)}
									data-testid="tailscale-port"
								/>
								{#if !portValid}
									<p class="text-error mt-1 text-xs">
										{t('app.tailscale.portInvalid')}
									</p>
								{/if}
							</div>
							<div>
								<label for="ts-fw" class="mb-1 block text-sm font-medium">
									{t('app.tailscale.fwMode')}
								</label>
								<select
									id="ts-fw"
									class="select select-sm select-bordered w-full"
									value={fwModeVal}
									disabled={!canWriteUci}
									onchange={(e) => setUciOpt('fw_mode', e.currentTarget.value)}
									data-testid="tailscale-fw-mode"
								>
									<option value="nftables">nftables</option>
									<option value="iptables">iptables</option>
								</select>
							</div>
							<div class="md:col-span-2">
								<label for="ts-state" class="mb-1 block text-sm font-medium">
									{t('app.tailscale.stateFile')}
								</label>
								<input
									id="ts-state"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={stateFileVal}
									disabled={!canWriteUci}
									oninput={(e) => setUciOpt('state_file', e.currentTarget.value)}
								/>
							</div>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={logStdoutVal}
									disabled={!canWriteUci}
									onchange={(e) =>
										uci.set(
											'tailscale',
											'settings',
											'log_stdout',
											e.currentTarget.checked ? '1' : '0',
										)}
								/>
								<span>{t('app.tailscale.logStdout')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={logStderrVal}
									disabled={!canWriteUci}
									onchange={(e) =>
										uci.set(
											'tailscale',
											'settings',
											'log_stderr',
											e.currentTarget.checked ? '1' : '0',
										)}
								/>
								<span>{t('app.tailscale.logStderr')}</span>
							</label>
						</div>
					</Section>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
