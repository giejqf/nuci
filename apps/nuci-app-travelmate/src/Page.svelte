<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import { Play, Plus, Power, RefreshCw, RotateCw, Square, Trash2, Wand2 } from '@lucide/svelte';
	import { travelmateApi, type TravelmateAction, type TravelmateStatus } from './api';
	import { validateMetric, validateSetupIface } from './travelmate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(travelmateApi(host));
	const canWriteUci = $derived(host.uci.canWrite('travelmate'));
	const canControl = $derived(host.hasAccess('nuci-app-travelmate', 'write'));

	let status = $state<TravelmateStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let activeTab = $state('settings');
	let logLines = $state<string[]>([]);
	let logLoaded = $state(false);

	let wizIface = $state('trm_wwan');
	let wizZone = $state('wan');
	let wizMetric = $state('100');
	let wizError = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const globalSec = $derived(uci.getSection('travelmate', 'global'));
	const uplinks = $derived(uci.sections('travelmate', 'uplink'));

	const tabs = $derived([
		{ id: 'settings', label: t('app.travelmate.tabSettings') },
		{ id: 'uplinks', label: t('app.travelmate.tabUplinks') },
		{ id: 'wizard', label: t('app.travelmate.tabWizard') },
		{ id: 'log', label: t('app.travelmate.tabLog') },
	]);

	function setGlobal(key: string, val: string) {
		if (!canWriteUci) return;
		const trimmed = val.trim();
		uci.set('travelmate', 'global', key, trimmed === '' ? undefined : trimmed);
	}

	function setGlobalFlag(key: string, checked: boolean) {
		if (!canWriteUci) return;
		uci.set('travelmate', 'global', key, checked ? '1' : '0');
	}

	function addUplink() {
		if (!canWriteUci) return;
		const id = uci.add('travelmate', 'uplink');
		uci.set('travelmate', id, 'enabled', '1');
		uci.set('travelmate', id, 'device', 'radio0');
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

	async function loadLog() {
		try {
			const res = await api.log();
			if (disposed) return;
			logLines = res.lines;
			logLoaded = true;
		} catch (err) {
			if (!disposed) error = err instanceof Error ? err.message : String(err);
		}
	}

	async function handleService(action: TravelmateAction) {
		if (!canControl || busyAction) return;
		busyAction = action;
		error = null;
		notice = null;
		try {
			await api.service(action);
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

	async function handleWizard(event: SubmitEvent) {
		event.preventDefault();
		if (!canControl || busyAction) return;
		if (
			!validateSetupIface(wizIface) ||
			!validateSetupIface(wizZone) ||
			!validateMetric(wizMetric)
		) {
			wizError = t('app.travelmate.wizardInvalid');
			return;
		}
		wizError = null;
		busyAction = 'setup';
		error = null;
		notice = null;
		try {
			await api.setup(
				wizIface.trim().toLowerCase(),
				wizZone.trim().toLowerCase(),
				wizMetric.trim(),
			);
			notice = t('app.travelmate.wizardStarted', { iface: wizIface.trim().toLowerCase() });
			await new Promise((r) => setTimeout(r, 700));
			await loadStatus(true);
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	$effect(() => {
		if (activeTab === 'log' && !logLoaded) {
			void loadLog();
		}
	});

	onMount(async () => {
		try {
			await uci.load('travelmate');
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
			<h1 class="text-2xl font-bold">{t('app.travelmate.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.travelmate.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.travelmate.runningPid', { pid: String(status.pid ?? '') })}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.travelmate.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="travelmate-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.travelmate.refresh')}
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
			<span>{t('app.travelmate.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">
			{t('app.travelmate.notInstalled')}
		</div>
	{:else if status}
		<Section title={t('app.travelmate.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running
							? t('app.travelmate.statusRunning')
							: t('app.travelmate.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled
							? t('app.travelmate.bootEnabled')
							: t('app.travelmate.bootDisabled')}
					</span>
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.travelmate.jobRunning')}</span>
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
								data-testid="travelmate-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.travelmate.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="travelmate-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.travelmate.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="travelmate-start"
							>
								<Play class="h-4 w-4" />
								{t('app.travelmate.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="travelmate-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled
								? t('app.travelmate.disableBoot')
								: t('app.travelmate.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm"
						>{t('app.travelmate.readOnlyNotice')}</span
					>
				{/if}
			</div>

			{#if status.runtime}
				<dl
					class="border-base-300 mt-4 grid grid-cols-2 gap-4 border-t pt-4 text-sm md:grid-cols-4"
					data-testid="travelmate-runtime"
				>
					<div>
						<dt class="text-base-content/70 text-xs">
							{t('app.travelmate.runtimeStatus')}
						</dt>
						<dd class="font-mono font-medium">
							{status.runtime.travelmate_status ?? '—'}
						</dd>
					</div>
					<div>
						<dt class="text-base-content/70 text-xs">
							{t('app.travelmate.runtimeVersion')}
						</dt>
						<dd class="font-mono font-medium">
							{status.runtime.travelmate_version ?? '—'}
						</dd>
					</div>
					<div>
						<dt class="text-base-content/70 text-xs">
							{t('app.travelmate.runtimeStation')}
						</dt>
						<dd class="font-mono font-medium">{status.runtime.station_id ?? '—'}</dd>
					</div>
					<div>
						<dt class="text-base-content/70 text-xs">
							{t('app.travelmate.runtimeInterface')}
						</dt>
						<dd class="font-mono font-medium">
							{status.runtime.station_interface ?? '—'}
						</dd>
					</div>
				</dl>
			{/if}
		</Section>

		<Tabs {tabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'settings'}
					<Section title={t('app.travelmate.generalTitle')}>
						<div class="mb-4 grid grid-cols-1 gap-2 md:grid-cols-3">
							<label
								class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium"
							>
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(globalSec?.trm_enabled ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('trm_enabled', e.currentTarget.checked)}
									data-testid="travelmate-enabled"
								/>
								<span>{t('app.travelmate.enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(globalSec?.trm_captive ?? '1') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('trm_captive', e.currentTarget.checked)}
								/>
								<span>{t('app.travelmate.captive')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(globalSec?.trm_proactive ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('trm_proactive', e.currentTarget.checked)}
								/>
								<span>{t('app.travelmate.proactive')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(globalSec?.trm_netcheck ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('trm_netcheck', e.currentTarget.checked)}
								/>
								<span>{t('app.travelmate.netcheck')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(globalSec?.trm_autoadd ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('trm_autoadd', e.currentTarget.checked)}
								/>
								<span>{t('app.travelmate.autoadd')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(globalSec?.trm_randomize ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('trm_randomize', e.currentTarget.checked)}
								/>
								<span>{t('app.travelmate.randomize')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(globalSec?.trm_debug ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('trm_debug', e.currentTarget.checked)}
								/>
								<span>{t('app.travelmate.debug')}</span>
							</label>
						</div>

						<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
							<div>
								<label for="trm-iface" class="mb-1 block text-sm font-medium">
									{t('app.travelmate.iface')}
								</label>
								<input
									id="trm-iface"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(globalSec?.trm_iface ?? '')}
									placeholder="trm_wwan"
									disabled={!canWriteUci}
									oninput={(e) => setGlobal('trm_iface', e.currentTarget.value)}
									data-testid="travelmate-iface"
								/>
							</div>
							<div>
								<label for="trm-radio" class="mb-1 block text-sm font-medium">
									{t('app.travelmate.radio')}
								</label>
								<input
									id="trm-radio"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(globalSec?.trm_radio ?? '')}
									placeholder="radio0"
									disabled={!canWriteUci}
									oninput={(e) => setGlobal('trm_radio', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="trm-minq" class="mb-1 block text-sm font-medium">
									{t('app.travelmate.minQuality')}
								</label>
								<input
									id="trm-minq"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(globalSec?.trm_minquality ?? '')}
									placeholder="35"
									disabled={!canWriteUci}
									oninput={(e) =>
										setGlobal('trm_minquality', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="trm-retry" class="mb-1 block text-sm font-medium">
									{t('app.travelmate.maxRetry')}
								</label>
								<input
									id="trm-retry"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(globalSec?.trm_maxretry ?? '')}
									placeholder="3"
									disabled={!canWriteUci}
									oninput={(e) =>
										setGlobal('trm_maxretry', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="trm-wait" class="mb-1 block text-sm font-medium">
									{t('app.travelmate.maxWait')}
								</label>
								<input
									id="trm-wait"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(globalSec?.trm_maxwait ?? '')}
									placeholder="30"
									disabled={!canWriteUci}
									oninput={(e) => setGlobal('trm_maxwait', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="trm-timeout" class="mb-1 block text-sm font-medium">
									{t('app.travelmate.timeout')}
								</label>
								<input
									id="trm-timeout"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(globalSec?.trm_timeout ?? '')}
									placeholder="60"
									disabled={!canWriteUci}
									oninput={(e) => setGlobal('trm_timeout', e.currentTarget.value)}
								/>
							</div>
							<div class="md:col-span-3">
								<label for="trm-capurl" class="mb-1 block text-sm font-medium">
									{t('app.travelmate.captiveUrl')}
								</label>
								<input
									id="trm-capurl"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(globalSec?.trm_captiveurl ?? '')}
									placeholder="http://detectportal.firefox.com"
									disabled={!canWriteUci}
									oninput={(e) =>
										setGlobal('trm_captiveurl', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>
				{:else if tab === 'uplinks'}
					<Section title={t('app.travelmate.uplinksTitle')}>
						{#if uplinks.length === 0}
							<p class="text-base-content/70 mb-3 text-sm">
								{t('app.travelmate.noUplinks')}
							</p>
						{:else}
							<div class="space-y-3">
								{#each uplinks as u (u['.name'])}
									<div class="border-base-300 rounded-box border p-3">
										<div class="grid grid-cols-1 gap-3 md:grid-cols-5">
											<div class="flex items-end">
												<label
													class="inline-flex cursor-pointer items-center gap-2 text-sm"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-sm"
														checked={String(u.enabled ?? '1') !== '0'}
														disabled={!canWriteUci}
														onchange={(e) =>
															uci.set(
																'travelmate',
																u['.name'],
																'enabled',
																e.currentTarget.checked ? '1' : '0',
															)}
													/>
													<span>{t('app.travelmate.uplinkEnabled')}</span>
												</label>
											</div>
											<div>
												<label
													for={`up-dev-${u['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.travelmate.device')}
												</label>
												<input
													id={`up-dev-${u['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(u.device ?? '')}
													disabled={!canWriteUci}
													oninput={(e) =>
														uci.set(
															'travelmate',
															u['.name'],
															'device',
															e.currentTarget.value.trim() ||
																undefined,
														)}
												/>
											</div>
											<div>
												<label
													for={`up-ssid-${u['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.travelmate.ssid')}
												</label>
												<input
													id={`up-ssid-${u['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(u.ssid ?? '')}
													disabled={!canWriteUci}
													oninput={(e) =>
														uci.set(
															'travelmate',
															u['.name'],
															'ssid',
															e.currentTarget.value.trim() ||
																undefined,
														)}
													data-testid="travelmate-uplink-ssid"
												/>
											</div>
											<div>
												<label
													for={`up-bssid-${u['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.travelmate.bssid')}
												</label>
												<input
													id={`up-bssid-${u['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(u.bssid ?? '')}
													disabled={!canWriteUci}
													oninput={(e) =>
														uci.set(
															'travelmate',
															u['.name'],
															'bssid',
															e.currentTarget.value.trim() ||
																undefined,
														)}
												/>
											</div>
											<div class="flex items-end gap-2">
												<div class="flex-1">
													<label
														for={`up-scr-${u['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.travelmate.loginScript')}
													</label>
													<input
														id={`up-scr-${u['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(u.script ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															uci.set(
																'travelmate',
																u['.name'],
																'script',
																e.currentTarget.value.trim() ||
																	undefined,
															)}
													/>
												</div>
												{#if canWriteUci}
													<button
														type="button"
														class="btn btn-sm btn-error btn-outline"
														onclick={() =>
															uci.remove('travelmate', u['.name'])}
														aria-label={t('app.travelmate.remove')}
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
								onclick={addUplink}
								data-testid="travelmate-add-uplink"
							>
								<Plus class="h-4 w-4" />
								{t('app.travelmate.addUplink')}
							</button>
						{/if}
					</Section>
				{:else if tab === 'wizard'}
					<Section title={t('app.travelmate.wizardTitle')}>
						<p class="text-base-content/70 mb-4 text-sm">
							{t('app.travelmate.wizardHint')}
						</p>
						<form class="space-y-4" onsubmit={handleWizard}>
							<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
								<div>
									<label for="wiz-iface" class="mb-1 block text-sm font-medium">
										{t('app.travelmate.iface')}
									</label>
									<input
										id="wiz-iface"
										type="text"
										maxlength="15"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={wizIface}
										disabled={!canControl}
									/>
								</div>
								<div>
									<label for="wiz-zone" class="mb-1 block text-sm font-medium">
										{t('app.travelmate.wizardZone')}
									</label>
									<input
										id="wiz-zone"
										type="text"
										maxlength="15"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={wizZone}
										disabled={!canControl}
									/>
								</div>
								<div>
									<label for="wiz-metric" class="mb-1 block text-sm font-medium">
										{t('app.travelmate.wizardMetric')}
									</label>
									<input
										id="wiz-metric"
										type="text"
										maxlength="5"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={wizMetric}
										disabled={!canControl}
									/>
								</div>
							</div>
							{#if wizError}
								<p class="text-error text-xs">{wizError}</p>
							{/if}
							{#if canControl}
								<button
									type="submit"
									class="btn btn-sm btn-primary"
									disabled={busyAction !== null}
									data-testid="travelmate-wizard-run"
								>
									<Wand2 class="h-4 w-4" />
									{t('app.travelmate.wizardRun')}
								</button>
							{/if}
						</form>
					</Section>
				{:else}
					<Section title={t('app.travelmate.logTitle')}>
						<div class="mb-3 flex justify-end">
							<button
								type="button"
								class="btn btn-xs btn-ghost"
								onclick={() => void loadLog()}
							>
								<RefreshCw class="h-3.5 w-3.5" />
								{t('app.travelmate.refresh')}
							</button>
						</div>
						{#if logLines.length === 0}
							<p class="text-base-content/70 text-sm">{t('app.travelmate.noLogs')}</p>
						{:else}
							<pre
								class="bg-base-200 max-h-96 overflow-auto rounded p-3 font-mono text-xs">{logLines.join(
									'\n',
								)}</pre>
						{/if}
					</Section>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
