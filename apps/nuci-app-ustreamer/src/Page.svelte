<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { ExternalLink, Play, RefreshCw, RotateCw, Square } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import { getStatus, runService, type UstreamerAction, type UstreamerStatus } from './api';
	import { flagOpt, streamUrl, strOpt, validPort } from './ustreamer';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('ustreamer'));
	const canControl = $derived(host.hasAccess('nuci-app-ustreamer', 'write'));

	let activeTab = $state('general');
	let status = $state<UstreamerStatus | null>(null);
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const cfgSec = $derived(uci.sections('ustreamer', 'ustreamer')[0] ?? null);
	const secId = $derived(cfgSec?.['.name'] ?? 'video0');

	const tabs = $derived([
		{ id: 'general', label: t('app.ustreamer.tab_general') },
		{ id: 'capture', label: t('app.ustreamer.tab_capture') },
		{ id: 'http', label: t('app.ustreamer.tab_http') },
		{ id: 'sinks', label: t('app.ustreamer.tab_sinks') },
		{ id: 'image', label: t('app.ustreamer.tab_image') },
	]);

	function stopPoll(): void {
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	}

	async function loadAll(): Promise<void> {
		loading = true;
		error = null;
		try {
			const [st] = await Promise.all([getStatus(host), uci.load('ustreamer')]);
			status = st;
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	async function refreshStatus(): Promise<void> {
		try {
			const st = await getStatus(host);
			status = st;
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function triggerService(action: UstreamerAction): Promise<void> {
		if (!canControl) return;
		busy = true;
		error = null;
		try {
			await runService(host, action);
			stopPoll();
			pollTimer = setInterval(() => {
				void refreshStatus();
			}, 1000);
			await refreshStatus();
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			error = t('app.ustreamer.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOpt(key: string, value: string): void {
		if (!canWriteUci || !cfgSec) return;
		const trimmed = value.trim();
		uci.set('ustreamer', secId, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(key: string, value: boolean): void {
		if (!canWriteUci || !cfgSec) return;
		uci.set('ustreamer', secId, key, value ? '1' : '0');
	}

	onMount(() => {
		void loadAll();
	});

	onDestroy(() => {
		stopPoll();
	});
</script>

<div class="space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold">{t('app.ustreamer.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.ustreamer.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="ustreamer-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.ustreamer.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">
			{t('app.ustreamer.not_installed')}
		</div>
	{/if}

	{#if status}
		{@const cfgPort = strOpt(cfgSec ?? undefined, 'port', '8080')}
		<Section title={t('app.ustreamer.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="ustreamer-state"
					>
						{status.running ? t('app.ustreamer.running') : t('app.ustreamer.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.ustreamer.boot_enabled')
							: t('app.ustreamer.boot_disabled')}
					</span>
					{#if status.version}
						<span
							class="badge badge-ghost font-mono text-xs"
							data-testid="ustreamer-version"
						>
							{t('app.ustreamer.version', { version: status.version })}
						</span>
					{/if}
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.ustreamer.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.devices.length > 0}
						{#each status.devices as dev (dev)}
							<span class="badge badge-info badge-outline font-mono text-xs"
								>{dev}</span
							>
						{/each}
					{:else}
						<span class="text-xs text-base-content/70"
							>{t('app.ustreamer.no_devices')}</span
						>
					{/if}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.ustreamer.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if cfgSec && validPort(cfgPort)}
						<a
							class="btn btn-sm btn-ghost gap-1"
							data-testid="ustreamer-stream-link"
							href={streamUrl(window.location.hostname, cfgPort)}
							target="_blank"
							rel="noopener noreferrer"
						>
							<ExternalLink class="h-3.5 w-3.5" />
							{t('app.ustreamer.open_stream')}
						</a>
					{/if}
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="ustreamer-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.ustreamer.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="ustreamer-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.ustreamer.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="ustreamer-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.ustreamer.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="ustreamer-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.ustreamer.disable_boot')
							: t('app.ustreamer.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Tabs {tabs} bind:active={activeTab}>
		{#snippet children(tab)}
			{#if cfgSec}
				{@const port = strOpt(cfgSec, 'port', '8080')}
				{#if tab === 'general'}
					<Section title={t('app.ustreamer.tab_general')}>
						<div class="flex flex-wrap gap-6 mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid="ustreamer-enabled"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'enabled', false)}
									onchange={(e) => setFlag('enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'slowdown', false)}
									onchange={(e) => setFlag('slowdown', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.slowdown')}</span>
							</label>
						</div>

						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-dev">
									{t('app.ustreamer.device')}
								</label>
								<input
									id="us-dev"
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid="ustreamer-device"
									disabled={!canWriteUci}
									placeholder="/dev/video0"
									value={strOpt(cfgSec, 'device', '/dev/video0')}
									oninput={(e) => setOpt('device', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-res">
									{t('app.ustreamer.resolution')}
								</label>
								<input
									id="us-res"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="640x480"
									value={strOpt(cfgSec, 'resolution', '640x480')}
									oninput={(e) => setOpt('resolution', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-fps">
									{t('app.ustreamer.desired_fps')}
								</label>
								<input
									id="us-fps"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'desired_fps')}
									oninput={(e) => setOpt('desired_fps', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-fmt">
									{t('app.ustreamer.format')}
								</label>
								<select
									id="us-fmt"
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'format', 'MJPEG')}
									onchange={(e) => setOpt('format', e.currentTarget.value)}
								>
									{#each ['YUYV', 'YVYU', 'UYVY', 'YUV420', 'YVU420', 'RGB565', 'RGB24', 'BGR24', 'GREY', 'MJPEG', 'JPEG'] as f (f)}
										<option value={f}>{f}</option>
									{/each}
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-enc">
									{t('app.ustreamer.encoder')}
								</label>
								<select
									id="us-enc"
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'encoder', 'CPU')}
									onchange={(e) => setOpt('encoder', e.currentTarget.value)}
								>
									<option value="CPU">CPU</option>
									<option value="HW">HW</option>
									<option value="M2M-VIDEO">M2M-VIDEO</option>
									<option value="M2M-IMAGE">M2M-IMAGE</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-qual">
									{t('app.ustreamer.quality')}
								</label>
								<input
									id="us-qual"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="80"
									value={strOpt(cfgSec, 'quality', '80')}
									oninput={(e) => setOpt('quality', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-host">
									{t('app.ustreamer.host')}
								</label>
								<input
									id="us-host"
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid="ustreamer-host"
									disabled={!canWriteUci}
									placeholder="::"
									value={strOpt(cfgSec, 'host', '::')}
									oninput={(e) => setOpt('host', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-port">
									{t('app.ustreamer.port')}
								</label>
								<input
									id="us-port"
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid="ustreamer-port"
									disabled={!canWriteUci}
									placeholder="8080"
									value={port}
									oninput={(e) => setOpt('port', e.currentTarget.value)}
								/>
								{#if !validPort(port)}
									<p class="mt-1 text-xs text-error">
										{t('app.ustreamer.invalid_port')}
									</p>
								{/if}
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-devto">
									{t('app.ustreamer.device_timeout')}
								</label>
								<input
									id="us-devto"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="5"
									value={strOpt(cfgSec, 'device_timeout')}
									oninput={(e) => setOpt('device_timeout', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-user">
									{t('app.ustreamer.user')}
								</label>
								<input
									id="us-user"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'user')}
									oninput={(e) => setOpt('user', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-pass">
									{t('app.ustreamer.pass')}
								</label>
								<input
									id="us-pass"
									type="password"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									autocomplete="new-password"
									value={strOpt(cfgSec, 'pass')}
									oninput={(e) => setOpt('pass', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-loglvl">
									{t('app.ustreamer.log_level')}
								</label>
								<select
									id="us-loglvl"
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'log_level')}
									onchange={(e) => setOpt('log_level', e.currentTarget.value)}
								>
									<option value="">{t('app.ustreamer.default')}</option>
									<option value="0">0 - Info</option>
									<option value="1">1 - Performance</option>
									<option value="2">2 - Verbose</option>
									<option value="3">3 - Debug</option>
								</select>
							</div>
						</div>
					</Section>
				{:else if tab === 'capture'}
					<Section title={t('app.ustreamer.tab_capture')}>
						<div class="flex flex-wrap gap-6 mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'allow_truncated_frames', false)}
									onchange={(e) =>
										setFlag('allow_truncated_frames', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.allow_truncated_frames')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'format_swap_rgb', false)}
									onchange={(e) =>
										setFlag('format_swap_rgb', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.format_swap_rgb')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'persistent', false)}
									onchange={(e) => setFlag('persistent', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.persistent')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'dv_timings', false)}
									onchange={(e) => setFlag('dv_timings', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.dv_timings')}</span>
							</label>
						</div>

						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-tv">
									{t('app.ustreamer.tv_standard')}
								</label>
								<select
									id="us-tv"
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'tv_standard')}
									onchange={(e) => setOpt('tv_standard', e.currentTarget.value)}
								>
									<option value="">{t('app.ustreamer.default')}</option>
									<option value="PAL">PAL</option>
									<option value="NTSC">NTSC</option>
									<option value="SECAM">SECAM</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-io">
									{t('app.ustreamer.io_method')}
								</label>
								<select
									id="us-io"
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'io_method')}
									onchange={(e) => setOpt('io_method', e.currentTarget.value)}
								>
									<option value="">{t('app.ustreamer.default')}</option>
									<option value="MMAP">MMAP</option>
									<option value="USERPTR">USERPTR</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-buf">
									{t('app.ustreamer.buffers')}
								</label>
								<input
									id="us-buf"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="3"
									value={strOpt(cfgSec, 'buffers')}
									oninput={(e) => setOpt('buffers', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-wrk">
									{t('app.ustreamer.workers')}
								</label>
								<input
									id="us-wrk"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="2"
									value={strOpt(cfgSec, 'workers')}
									oninput={(e) => setOpt('workers', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-m2m">
									{t('app.ustreamer.m2m_device')}
								</label>
								<input
									id="us-m2m"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'm2m_device')}
									oninput={(e) => setOpt('m2m_device', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-minf">
									{t('app.ustreamer.min_frame_size')}
								</label>
								<input
									id="us-minf"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="128"
									value={strOpt(cfgSec, 'min_frame_size')}
									oninput={(e) => setOpt('min_frame_size', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-errd">
									{t('app.ustreamer.device_error_delay')}
								</label>
								<input
									id="us-errd"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="1"
									value={strOpt(cfgSec, 'device_error_delay')}
									oninput={(e) =>
										setOpt('device_error_delay', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-input">
									{t('app.ustreamer.input')}
								</label>
								<input
									id="us-input"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'input')}
									oninput={(e) => setOpt('input', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>
				{:else if tab === 'http'}
					<Section title={t('app.ustreamer.tab_http')}>
						<div class="flex flex-wrap gap-6 mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'tcp_nodelay', false)}
									onchange={(e) =>
										setFlag('tcp_nodelay', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.tcp_nodelay')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'unix_rm', false)}
									onchange={(e) => setFlag('unix_rm', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.unix_rm')}</span>
							</label>
						</div>

						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-static">
									{t('app.ustreamer.static')}
								</label>
								<input
									id="us-static"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="/www/webcam"
									value={strOpt(cfgSec, 'static')}
									oninput={(e) => setOpt('static', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-unix">
									{t('app.ustreamer.unix')}
								</label>
								<input
									id="us-unix"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'unix')}
									oninput={(e) => setOpt('unix', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-umode">
									{t('app.ustreamer.unix_mode')}
								</label>
								<input
									id="us-umode"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="660"
									value={strOpt(cfgSec, 'unix_mode')}
									oninput={(e) => setOpt('unix_mode', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-drop">
									{t('app.ustreamer.drop_same_frames')}
								</label>
								<input
									id="us-drop"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'drop_same_frames')}
									oninput={(e) =>
										setOpt('drop_same_frames', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-fakeres">
									{t('app.ustreamer.fake_resolution')}
								</label>
								<input
									id="us-fakeres"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="640x480"
									value={strOpt(cfgSec, 'fake_resolution')}
									oninput={(e) =>
										setOpt('fake_resolution', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-cors">
									{t('app.ustreamer.allow_origin')}
								</label>
								<input
									id="us-cors"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'allow_origin')}
									oninput={(e) => setOpt('allow_origin', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-instid">
									{t('app.ustreamer.instance_id')}
								</label>
								<input
									id="us-instid"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(cfgSec, 'instance_id')}
									oninput={(e) => setOpt('instance_id', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-srvto">
									{t('app.ustreamer.server_timeout')}
								</label>
								<input
									id="us-srvto"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="10"
									value={strOpt(cfgSec, 'server_timeout')}
									oninput={(e) => setOpt('server_timeout', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-exitnc">
									{t('app.ustreamer.exit_on_no_clients')}
								</label>
								<input
									id="us-exitnc"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(cfgSec, 'exit_on_no_clients')}
									oninput={(e) =>
										setOpt('exit_on_no_clients', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>
				{:else if tab === 'sinks'}
					<div class="space-y-6">
						<Section title={t('app.ustreamer.sec_jpeg')}>
							<div class="grid gap-4 md:grid-cols-4">
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-jsink">
										{t('app.ustreamer.sink_name')}
									</label>
									<input
										id="us-jsink"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="name.jpeg"
										value={strOpt(cfgSec, 'jpeg_sink')}
										oninput={(e) => setOpt('jpeg_sink', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-jmode">
										{t('app.ustreamer.sink_mode')}
									</label>
									<input
										id="us-jmode"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="660"
										value={strOpt(cfgSec, 'jpeg_sink_mode')}
										oninput={(e) =>
											setOpt('jpeg_sink_mode', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-jttl">
										{t('app.ustreamer.sink_ttl')}
									</label>
									<input
										id="us-jttl"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="10"
										value={strOpt(cfgSec, 'jpeg_sink_client_ttl')}
										oninput={(e) =>
											setOpt('jpeg_sink_client_ttl', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-jto">
										{t('app.ustreamer.sink_timeout')}
									</label>
									<input
										id="us-jto"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="1"
										value={strOpt(cfgSec, 'jpeg_sink_timeout')}
										oninput={(e) =>
											setOpt('jpeg_sink_timeout', e.currentTarget.value)}
									/>
								</div>
							</div>
							<div class="mt-3">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(cfgSec, 'jpeg_sink_rm', false)}
										onchange={(e) =>
											setFlag('jpeg_sink_rm', e.currentTarget.checked)}
									/>
									<span>{t('app.ustreamer.sink_rm')}</span>
								</label>
							</div>
						</Section>

						<Section title={t('app.ustreamer.sec_raw')}>
							<div class="grid gap-4 md:grid-cols-4">
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-rsink">
										{t('app.ustreamer.sink_name')}
									</label>
									<input
										id="us-rsink"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="name.raw"
										value={strOpt(cfgSec, 'raw_sink')}
										oninput={(e) => setOpt('raw_sink', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-rmode">
										{t('app.ustreamer.sink_mode')}
									</label>
									<input
										id="us-rmode"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="660"
										value={strOpt(cfgSec, 'raw_sink_mode')}
										oninput={(e) =>
											setOpt('raw_sink_mode', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-rttl">
										{t('app.ustreamer.sink_ttl')}
									</label>
									<input
										id="us-rttl"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="10"
										value={strOpt(cfgSec, 'raw_sink_client_ttl')}
										oninput={(e) =>
											setOpt('raw_sink_client_ttl', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-rto">
										{t('app.ustreamer.sink_timeout')}
									</label>
									<input
										id="us-rto"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="1"
										value={strOpt(cfgSec, 'raw_sink_timeout')}
										oninput={(e) =>
											setOpt('raw_sink_timeout', e.currentTarget.value)}
									/>
								</div>
							</div>
							<div class="mt-3">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(cfgSec, 'raw_sink_rm', false)}
										onchange={(e) =>
											setFlag('raw_sink_rm', e.currentTarget.checked)}
									/>
									<span>{t('app.ustreamer.sink_rm')}</span>
								</label>
							</div>
						</Section>

						<Section title={t('app.ustreamer.sec_h264')}>
							<div class="grid gap-4 md:grid-cols-4">
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-hsink">
										{t('app.ustreamer.sink_name')}
									</label>
									<input
										id="us-hsink"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="name.h264"
										value={strOpt(cfgSec, 'h264_sink')}
										oninput={(e) => setOpt('h264_sink', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-hmode">
										{t('app.ustreamer.sink_mode')}
									</label>
									<input
										id="us-hmode"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="660"
										value={strOpt(cfgSec, 'h264_sink_mode')}
										oninput={(e) =>
											setOpt('h264_sink_mode', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-hbr">
										{t('app.ustreamer.h264_bitrate')}
									</label>
									<input
										id="us-hbr"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="5000"
										value={strOpt(cfgSec, 'h264_bitrate')}
										oninput={(e) =>
											setOpt('h264_bitrate', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="us-hgop">
										{t('app.ustreamer.h264_gop')}
									</label>
									<input
										id="us-hgop"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="30"
										value={strOpt(cfgSec, 'h264_gop')}
										oninput={(e) => setOpt('h264_gop', e.currentTarget.value)}
									/>
								</div>
							</div>
							<div class="mt-3 flex flex-wrap gap-6">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(cfgSec, 'h264_sink_rm', false)}
										onchange={(e) =>
											setFlag('h264_sink_rm', e.currentTarget.checked)}
									/>
									<span>{t('app.ustreamer.sink_rm')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(cfgSec, 'h264_boost', false)}
										onchange={(e) =>
											setFlag('h264_boost', e.currentTarget.checked)}
									/>
									<span>{t('app.ustreamer.h264_boost')}</span>
								</label>
							</div>
						</Section>
					</div>
				{:else if tab === 'image'}
					<Section title={t('app.ustreamer.tab_image')}>
						<div class="mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(cfgSec, 'image_default', false)}
									onchange={(e) =>
										setFlag('image_default', e.currentTarget.checked)}
								/>
								<span>{t('app.ustreamer.image_default')}</span>
							</label>
						</div>
						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-br">
									{t('app.ustreamer.brightness')}
								</label>
								<input
									id="us-br"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default | auto"
									value={strOpt(cfgSec, 'brightness')}
									oninput={(e) => setOpt('brightness', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-ct">
									{t('app.ustreamer.contrast')}
								</label>
								<input
									id="us-ct"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default"
									value={strOpt(cfgSec, 'contrast')}
									oninput={(e) => setOpt('contrast', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-sat">
									{t('app.ustreamer.saturation')}
								</label>
								<input
									id="us-sat"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default"
									value={strOpt(cfgSec, 'saturation')}
									oninput={(e) => setOpt('saturation', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-gam">
									{t('app.ustreamer.gamma')}
								</label>
								<input
									id="us-gam"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default"
									value={strOpt(cfgSec, 'gamma')}
									oninput={(e) => setOpt('gamma', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-gain">
									{t('app.ustreamer.gain')}
								</label>
								<input
									id="us-gain"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default | auto"
									value={strOpt(cfgSec, 'gain')}
									oninput={(e) => setOpt('gain', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-hue">
									{t('app.ustreamer.hue')}
								</label>
								<input
									id="us-hue"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default | auto"
									value={strOpt(cfgSec, 'hue')}
									oninput={(e) => setOpt('hue', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-shp">
									{t('app.ustreamer.sharpness')}
								</label>
								<input
									id="us-shp"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default"
									value={strOpt(cfgSec, 'sharpness')}
									oninput={(e) => setOpt('sharpness', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-ce">
									{t('app.ustreamer.color_effect')}
								</label>
								<input
									id="us-ce"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default"
									value={strOpt(cfgSec, 'color_effect')}
									oninput={(e) => setOpt('color_effect', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-wb">
									{t('app.ustreamer.white_balance')}
								</label>
								<input
									id="us-wb"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default | auto"
									value={strOpt(cfgSec, 'white_balance')}
									oninput={(e) => setOpt('white_balance', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-bl">
									{t('app.ustreamer.backlight_compensation')}
								</label>
								<input
									id="us-bl"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default"
									value={strOpt(cfgSec, 'backlight_compensation')}
									oninput={(e) =>
										setOpt('backlight_compensation', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-fh">
									{t('app.ustreamer.flip_horizontal')}
								</label>
								<input
									id="us-fh"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default"
									value={strOpt(cfgSec, 'flip_horizontal')}
									oninput={(e) =>
										setOpt('flip_horizontal', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-fv">
									{t('app.ustreamer.flip_vertical')}
								</label>
								<input
									id="us-fv"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="default"
									value={strOpt(cfgSec, 'flip_vertical')}
									oninput={(e) => setOpt('flip_vertical', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="us-rot">
									{t('app.ustreamer.rotate')}
								</label>
								<input
									id="us-rot"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0 | 90 | 180 | 270"
									value={strOpt(cfgSec, 'rotate')}
									oninput={(e) => setOpt('rotate', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>
				{/if}
			{/if}
		{/snippet}
	</Tabs>
</div>
