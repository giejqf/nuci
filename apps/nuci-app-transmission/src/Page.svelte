<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import { ExternalLink, Play, Power, RefreshCw, RotateCw, Square } from '@lucide/svelte';
	import { transmissionApi, type TransmissionAction, type TransmissionStatus } from './api';
	import { isTrueFlag } from './transmission';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(transmissionApi(host));
	const canWriteUci = $derived(host.uci.canWrite('transmission'));
	const canControl = $derived(host.hasAccess('nuci-app-transmission', 'write'));

	let status = $state<TransmissionStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let activeTab = $state('general');
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const sections = $derived(uci.sections('transmission', 'transmission'));
	const sec = $derived(sections[0] ?? null);
	const secId = $derived(sec?.['.name'] ?? '');

	const tabs = $derived([
		{ id: 'general', label: t('app.transmission.tabGeneral') },
		{ id: 'bandwidth', label: t('app.transmission.tabBandwidth') },
		{ id: 'peers', label: t('app.transmission.tabPeers') },
		{ id: 'rpc', label: t('app.transmission.tabRpc') },
	]);

	function ensureSec(): string {
		if (secId) return secId;
		return uci.add('transmission', 'transmission');
	}

	function setOpt(key: string, val: string) {
		if (!canWriteUci) return;
		const id = ensureSec();
		const trimmed = val.trim();
		uci.set('transmission', id, key, trimmed === '' ? undefined : trimmed);
	}

	function setBool(key: string, checked: boolean) {
		if (!canWriteUci) return;
		const id = ensureSec();
		uci.set('transmission', id, key, checked ? 'true' : 'false');
	}

	function setNumFlag(key: string, checked: boolean) {
		if (!canWriteUci) return;
		const id = ensureSec();
		uci.set('transmission', id, key, checked ? '1' : '0');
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

	async function handleService(action: TransmissionAction) {
		if (!canControl || busyAction) return;
		busyAction = action;
		error = null;
		try {
			await api.service(action);
			for (let i = 0; i < 8; i++) {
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

	onMount(async () => {
		try {
			await uci.load('transmission');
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
			<h1 class="text-2xl font-bold">{t('app.transmission.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.transmission.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.transmission.runningPid', { pid: String(status.pid ?? '') })}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.transmission.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="transmission-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.transmission.refresh')}
			</button>
		</div>
	</div>

	{#if error}
		<div role="alert" class="alert alert-error text-sm">{error}</div>
	{/if}

	{#if loading && !status}
		<div class="flex items-center gap-3 py-8 text-sm">
			<span class="loading loading-spinner loading-md"></span>
			<span>{t('app.transmission.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">
			{t('app.transmission.notInstalled')}
		</div>
	{:else if status}
		<Section title={t('app.transmission.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running
							? t('app.transmission.statusRunning')
							: t('app.transmission.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled
							? t('app.transmission.bootEnabled')
							: t('app.transmission.bootDisabled')}
					</span>
					<span class="badge badge-outline font-mono">RPC :{status.rpc_port}</span>
					{#if status.running && status.web_installed}
						<a
							href={`http://${window.location.hostname}:${status.rpc_port}`}
							target="_blank"
							rel="noopener noreferrer"
							class="btn btn-xs btn-outline"
						>
							<ExternalLink class="h-3.5 w-3.5" />
							{t('app.transmission.openWeb')}
						</a>
					{/if}
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.transmission.jobRunning')}</span>
					{/if}
				</div>
				{#if canControl}
					<div class="flex flex-wrap gap-2">
						{#if status.running}
							<button
								type="button"
								class="btn btn-sm btn-outline"
								onclick={() => void handleService('reload')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="transmission-reload"
							>
								<RefreshCw class="h-4 w-4" />
								{t('app.transmission.reload')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-outline"
								onclick={() => void handleService('restart')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="transmission-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.transmission.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="transmission-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.transmission.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="transmission-start"
							>
								<Play class="h-4 w-4" />
								{t('app.transmission.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="transmission-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled
								? t('app.transmission.disableBoot')
								: t('app.transmission.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm"
						>{t('app.transmission.readOnlyNotice')}</span
					>
				{/if}
			</div>
		</Section>

		<Tabs {tabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'general'}
					<div class="space-y-6">
						<Section title={t('app.transmission.generalTitle')}>
							<div class="mb-4">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={isTrueFlag(sec?.enabled)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setNumFlag('enabled', e.currentTarget.checked)}
										data-testid="transmission-enabled"
									/>
									<span>{t('app.transmission.enabled')}</span>
								</label>
							</div>
							<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
								<div>
									<label for="tr-cfgdir" class="mb-1 block text-sm font-medium">
										{t('app.transmission.configDir')}
									</label>
									<input
										id="tr-cfgdir"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(sec?.config_dir ?? '/tmp/transmission')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('config_dir', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tr-webhome" class="mb-1 block text-sm font-medium">
										{t('app.transmission.webHome')}
									</label>
									<input
										id="tr-webhome"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(sec?.web_home ?? '')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('web_home', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tr-user" class="mb-1 block text-sm font-medium">
										{t('app.transmission.user')}
									</label>
									<input
										id="tr-user"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(sec?.user ?? 'transmission')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('user', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tr-group" class="mb-1 block text-sm font-medium">
										{t('app.transmission.group')}
									</label>
									<input
										id="tr-group"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(sec?.group ?? 'transmission')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('group', e.currentTarget.value)}
									/>
								</div>
							</div>
						</Section>

						<Section title={t('app.transmission.filesTitle')}>
							<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
								<div>
									<label for="tr-dldir" class="mb-1 block text-sm font-medium">
										{t('app.transmission.downloadDir')}
									</label>
									<input
										id="tr-dldir"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(
											sec?.download_dir ?? '/tmp/transmission/done',
										)}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('download_dir', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tr-incdir" class="mb-1 block text-sm font-medium">
										{t('app.transmission.incompleteDir')}
									</label>
									<input
										id="tr-incdir"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(
											sec?.incomplete_dir ?? '/tmp/transmission/incomplete',
										)}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('incomplete_dir', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tr-prealloc" class="mb-1 block text-sm font-medium">
										{t('app.transmission.preallocation')}
									</label>
									<select
										id="tr-prealloc"
										class="select select-sm select-bordered w-full"
										value={String(sec?.preallocation ?? '1')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setOpt('preallocation', e.currentTarget.value)}
									>
										<option value="0">Off (0)</option>
										<option value="1">Fast (1)</option>
										<option value="2">Full (2)</option>
									</select>
								</div>
								<div>
									<label for="tr-umask" class="mb-1 block text-sm font-medium">
										{t('app.transmission.umask')}
									</label>
									<input
										id="tr-umask"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(sec?.umask ?? '18')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('umask', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tr-watchdir" class="mb-1 block text-sm font-medium">
										{t('app.transmission.watchDir')}
									</label>
									<input
										id="tr-watchdir"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(sec?.watch_dir ?? '')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('watch_dir', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tr-blockurl" class="mb-1 block text-sm font-medium">
										{t('app.transmission.blocklistUrl')}
									</label>
									<input
										id="tr-blockurl"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(sec?.blocklist_url ?? '')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('blocklist_url', e.currentTarget.value)}
									/>
								</div>
							</div>
							<div class="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={isTrueFlag(sec?.incomplete_dir_enabled)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setBool(
												'incomplete_dir_enabled',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.transmission.incompleteDirEnabled')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={isTrueFlag(sec?.watch_dir_enabled)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setBool('watch_dir_enabled', e.currentTarget.checked)}
									/>
									<span>{t('app.transmission.watchDirEnabled')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={isTrueFlag(sec?.rename_partial_files)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setBool(
												'rename_partial_files',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.transmission.renamePartial')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={isTrueFlag(sec?.start_added_torrents)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setBool(
												'start_added_torrents',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.transmission.startAdded')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={isTrueFlag(sec?.trash_original_torrent_files)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setBool(
												'trash_original_torrent_files',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.transmission.trashOriginal')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={isTrueFlag(sec?.blocklist_enabled)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setBool('blocklist_enabled', e.currentTarget.checked)}
									/>
									<span>{t('app.transmission.blocklistEnabled')}</span>
								</label>
							</div>
						</Section>
					</div>
				{:else if tab === 'bandwidth'}
					<div class="space-y-6">
						<Section title={t('app.transmission.bandwidthTitle')}>
							<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
								<div>
									<label
										class="mb-2 inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											checked={isTrueFlag(sec?.speed_limit_down_enabled)}
											disabled={!canWriteUci}
											onchange={(e) =>
												setBool(
													'speed_limit_down_enabled',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.transmission.speedDownEnabled')}</span>
									</label>
									<input
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										aria-label={t('app.transmission.speedDown')}
										value={String(sec?.speed_limit_down ?? '100')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('speed_limit_down', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label
										class="mb-2 inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											checked={isTrueFlag(sec?.speed_limit_up_enabled)}
											disabled={!canWriteUci}
											onchange={(e) =>
												setBool(
													'speed_limit_up_enabled',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.transmission.speedUpEnabled')}</span>
									</label>
									<input
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										aria-label={t('app.transmission.speedUp')}
										value={String(sec?.speed_limit_up ?? '20')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('speed_limit_up', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label
										class="mb-2 inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											checked={isTrueFlag(sec?.alt_speed_enabled)}
											disabled={!canWriteUci}
											onchange={(e) =>
												setBool(
													'alt_speed_enabled',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.transmission.altSpeedEnabled')}</span>
									</label>
									<div class="grid grid-cols-2 gap-2">
										<input
											type="text"
											class="input input-sm input-bordered w-full font-mono"
											aria-label={t('app.transmission.altSpeedDown')}
											value={String(sec?.alt_speed_down ?? '50')}
											disabled={!canWriteUci}
											oninput={(e) =>
												setOpt('alt_speed_down', e.currentTarget.value)}
										/>
										<input
											type="text"
											class="input input-sm input-bordered w-full font-mono"
											aria-label={t('app.transmission.altSpeedUp')}
											value={String(sec?.alt_speed_up ?? '50')}
											disabled={!canWriteUci}
											oninput={(e) =>
												setOpt('alt_speed_up', e.currentTarget.value)}
										/>
									</div>
								</div>
								<div>
									<label
										class="mb-2 inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											checked={isTrueFlag(sec?.ratio_limit_enabled)}
											disabled={!canWriteUci}
											onchange={(e) =>
												setBool(
													'ratio_limit_enabled',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.transmission.ratioLimitEnabled')}</span>
									</label>
									<input
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										aria-label={t('app.transmission.ratioLimit')}
										value={String(sec?.ratio_limit ?? '2.0000')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('ratio_limit', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tr-slots" class="mb-1 block text-sm font-medium">
										{t('app.transmission.uploadSlots')}
									</label>
									<input
										id="tr-slots"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(sec?.upload_slots_per_torrent ?? '14')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt(
												'upload_slots_per_torrent',
												e.currentTarget.value,
											)}
									/>
								</div>
							</div>
						</Section>

						<Section title={t('app.transmission.queueTitle')}>
							<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
								<div>
									<label
										class="mb-2 inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											checked={isTrueFlag(sec?.download_queue_enabled)}
											disabled={!canWriteUci}
											onchange={(e) =>
												setBool(
													'download_queue_enabled',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.transmission.dlQueueEnabled')}</span>
									</label>
									<input
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										aria-label={t('app.transmission.dlQueueSize')}
										value={String(sec?.download_queue_size ?? '4')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('download_queue_size', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label
										class="mb-2 inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											checked={isTrueFlag(sec?.seed_queue_enabled)}
											disabled={!canWriteUci}
											onchange={(e) =>
												setBool(
													'seed_queue_enabled',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.transmission.seedQueueEnabled')}</span>
									</label>
									<input
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										aria-label={t('app.transmission.seedQueueSize')}
										value={String(sec?.seed_queue_size ?? '10')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('seed_queue_size', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label
										class="mb-2 inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											checked={isTrueFlag(sec?.queue_stalled_enabled)}
											disabled={!canWriteUci}
											onchange={(e) =>
												setBool(
													'queue_stalled_enabled',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.transmission.stalledEnabled')}</span>
									</label>
									<input
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										aria-label={t('app.transmission.stalledMinutes')}
										value={String(sec?.queue_stalled_minutes ?? '30')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('queue_stalled_minutes', e.currentTarget.value)}
									/>
								</div>
							</div>
						</Section>
					</div>
				{:else if tab === 'peers'}
					<Section title={t('app.transmission.peersTitle')}>
						<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
							<div>
								<label for="tr-pport" class="mb-1 block text-sm font-medium">
									{t('app.transmission.peerPort')}
								</label>
								<input
									id="tr-pport"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(sec?.peer_port ?? '51413')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('peer_port', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="tr-enc" class="mb-1 block text-sm font-medium">
									{t('app.transmission.encryption')}
								</label>
								<select
									id="tr-enc"
									class="select select-sm select-bordered w-full"
									value={String(sec?.encryption ?? '1')}
									disabled={!canWriteUci}
									onchange={(e) => setOpt('encryption', e.currentTarget.value)}
								>
									<option value="0">{t('app.transmission.encPreferUnenc')}</option
									>
									<option value="1">{t('app.transmission.encPreferEnc')}</option>
									<option value="2">{t('app.transmission.encRequire')}</option>
								</select>
							</div>
							<div>
								<label for="tr-pglob" class="mb-1 block text-sm font-medium">
									{t('app.transmission.peerGlobal')}
								</label>
								<input
									id="tr-pglob"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(sec?.peer_limit_global ?? '240')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt('peer_limit_global', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="tr-ptor" class="mb-1 block text-sm font-medium">
									{t('app.transmission.peerPerTorrent')}
								</label>
								<input
									id="tr-ptor"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(sec?.peer_limit_per_torrent ?? '60')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt('peer_limit_per_torrent', e.currentTarget.value)}
								/>
							</div>
						</div>
						<div class="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={isTrueFlag(sec?.peer_port_random_on_start)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setBool(
											'peer_port_random_on_start',
											e.currentTarget.checked,
										)}
								/>
								<span>{t('app.transmission.peerRandom')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={isTrueFlag(sec?.port_forwarding_enabled)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setBool('port_forwarding_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.transmission.portForward')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={isTrueFlag(sec?.dht_enabled)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setBool('dht_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.transmission.dht')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={isTrueFlag(sec?.pex_enabled)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setBool('pex_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.transmission.pex')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={isTrueFlag(sec?.lpd_enabled)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setBool('lpd_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.transmission.lpd')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={isTrueFlag(sec?.utp_enabled)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setBool('utp_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.transmission.utp')}</span>
							</label>
						</div>
					</Section>
				{:else}
					<Section title={t('app.transmission.rpcTitle')}>
						<div class="mb-4 flex flex-wrap gap-6">
							<label
								class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium"
							>
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={isTrueFlag(sec?.rpc_enabled)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setBool('rpc_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.transmission.rpcEnabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={isTrueFlag(sec?.rpc_authentication_required)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setBool(
											'rpc_authentication_required',
											e.currentTarget.checked,
										)}
								/>
								<span>{t('app.transmission.rpcAuth')}</span>
							</label>
						</div>
						<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
							<div>
								<label for="tr-rpcbind" class="mb-1 block text-sm font-medium">
									{t('app.transmission.rpcBind')}
								</label>
								<input
									id="tr-rpcbind"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(sec?.rpc_bind_address ?? '0.0.0.0')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt('rpc_bind_address', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="tr-rpcport" class="mb-1 block text-sm font-medium">
									{t('app.transmission.rpcPort')}
								</label>
								<input
									id="tr-rpcport"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(sec?.rpc_port ?? '9091')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('rpc_port', e.currentTarget.value)}
									data-testid="transmission-rpc-port"
								/>
							</div>
							<div>
								<label for="tr-rpcurl" class="mb-1 block text-sm font-medium">
									{t('app.transmission.rpcUrl')}
								</label>
								<input
									id="tr-rpcurl"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(sec?.rpc_url ?? '/transmission/')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('rpc_url', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="tr-rpcuser" class="mb-1 block text-sm font-medium">
									{t('app.transmission.rpcUser')}
								</label>
								<input
									id="tr-rpcuser"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(sec?.rpc_username ?? '')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('rpc_username', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="tr-rpcpass" class="mb-1 block text-sm font-medium">
									{t('app.transmission.rpcPassword')}
								</label>
								<input
									id="tr-rpcpass"
									type="password"
									class="input input-sm input-bordered w-full font-mono"
									value={String(sec?.rpc_password ?? '')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('rpc_password', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 inline-flex cursor-pointer items-center gap-2 text-xs"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-xs"
										checked={isTrueFlag(sec?.rpc_whitelist_enabled)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setBool(
												'rpc_whitelist_enabled',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.transmission.rpcWhitelistEnabled')}</span>
								</label>
								<input
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									aria-label={t('app.transmission.rpcWhitelist')}
									value={String(sec?.rpc_whitelist ?? '')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('rpc_whitelist', e.currentTarget.value)}
								/>
							</div>
							<div class="md:col-span-2">
								<label
									class="mb-1 inline-flex cursor-pointer items-center gap-2 text-xs"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-xs"
										checked={isTrueFlag(sec?.rpc_host_whitelist_enabled)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setBool(
												'rpc_host_whitelist_enabled',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.transmission.rpcHostWhitelistEnabled')}</span>
								</label>
								<input
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									aria-label={t('app.transmission.rpcHostWhitelist')}
									value={String(sec?.rpc_host_whitelist ?? '')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt('rpc_host_whitelist', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
