<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { ExternalLink, Play, Plus, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, toasts } from '@nuci/ui';
	import { getStatus, runService, type UdpxyAction, type UdpxyStatus } from './api';
	import { flagOpt, isEnabled, statusUrl, strOpt, validPort } from './udpxy';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('udpxy'));
	const canControl = $derived(host.hasAccess('nuci-app-udpxy', 'write'));

	let status = $state<UdpxyStatus | null>(null);
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const instances = $derived(uci.sections('udpxy', 'udpxy'));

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
			const [st] = await Promise.all([getStatus(host), uci.load('udpxy')]);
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

	async function triggerService(action: UdpxyAction): Promise<void> {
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
			error = t('app.udpxy.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOption(section: string, key: string, value: string): void {
		if (!canWriteUci) return;
		const trimmed = value.trim();
		uci.set('udpxy', section, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(section: string, key: string, value: boolean): void {
		if (!canWriteUci) return;
		uci.set('udpxy', section, key, value ? '1' : '0');
	}

	function setDisabled(section: string, enabled: boolean): void {
		if (!canWriteUci) return;
		uci.set('udpxy', section, 'disabled', enabled ? '0' : '1');
	}

	function addInstance(): void {
		if (!canWriteUci) return;
		const sec = uci.add('udpxy', 'udpxy');
		uci.set('udpxy', sec, 'disabled', '1');
		uci.set('udpxy', sec, 'respawn', '1');
		uci.set('udpxy', sec, 'status', '1');
		uci.set('udpxy', sec, 'port', '4022');
	}

	function removeInstance(section: string): void {
		if (!canWriteUci) return;
		uci.remove('udpxy', section);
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
			<h1 class="text-2xl font-semibold">{t('app.udpxy.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.udpxy.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="udpxy-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.udpxy.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">{t('app.udpxy.not_installed')}</div>
	{/if}

	{#if status}
		<Section title={t('app.udpxy.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="udpxy-state"
					>
						{status.running ? t('app.udpxy.running') : t('app.udpxy.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.udpxy.boot_enabled')
							: t('app.udpxy.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.udpxy.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.udpxy.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="udpxy-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.udpxy.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="udpxy-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.udpxy.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="udpxy-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.udpxy.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="udpxy-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled ? t('app.udpxy.disable_boot') : t('app.udpxy.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Section title={t('app.udpxy.instances')}>
		{#snippet actions()}
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				data-testid="udpxy-add"
				disabled={!canWriteUci}
				onclick={addInstance}
			>
				<Plus class="h-3.5 w-3.5" />
				{t('app.udpxy.add_instance')}
			</button>
		{/snippet}

		{#if instances.length === 0}
			<p class="text-sm text-base-content/70">{t('app.udpxy.no_instances')}</p>
		{:else}
			<div class="space-y-6">
				{#each instances as sec, idx (sec['.name'])}
					{@const secId = sec['.name']}
					{@const enabled = isEnabled(sec)}
					{@const port = strOpt(sec, 'port')}
					<div class="rounded-box border border-base-300 bg-base-100 p-4 space-y-4">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h3 class="font-semibold text-base">
								{t('app.udpxy.instance_n', { n: String(idx + 1) })}
							</h3>
							<div class="flex items-center gap-2">
								{#if enabled && flagOpt(sec, 'status', true) && validPort(port)}
									<a
										class="btn btn-xs btn-ghost gap-1"
										href={statusUrl(window.location.hostname, port)}
										target="_blank"
										rel="noopener noreferrer"
									>
										<ExternalLink class="h-3.5 w-3.5" />
										{t('app.udpxy.status_link')}
									</a>
								{/if}
								<button
									type="button"
									class="btn btn-xs btn-ghost text-error gap-1"
									data-testid={`udpxy-remove-${idx}`}
									disabled={!canWriteUci}
									onclick={() => removeInstance(secId)}
								>
									<Trash2 class="h-3.5 w-3.5" />
									{t('app.udpxy.remove')}
								</button>
							</div>
						</div>

						<div class="flex flex-wrap gap-6">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid={`udpxy-enabled-${idx}`}
									disabled={!canWriteUci}
									checked={enabled}
									onchange={(e) => setDisabled(secId, e.currentTarget.checked)}
								/>
								<span>{t('app.udpxy.enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(sec, 'respawn', false)}
									onchange={(e) =>
										setFlag(secId, 'respawn', e.currentTarget.checked)}
								/>
								<span>{t('app.udpxy.respawn')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(sec, 'verbose', false)}
									onchange={(e) =>
										setFlag(secId, 'verbose', e.currentTarget.checked)}
								/>
								<span>{t('app.udpxy.verbose')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(sec, 'status', true)}
									onchange={(e) =>
										setFlag(secId, 'status', e.currentTarget.checked)}
								/>
								<span>{t('app.udpxy.client_status')}</span>
							</label>
						</div>

						<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-bind-${idx}`}
								>
									{t('app.udpxy.bind')}
								</label>
								<input
									id={`udpxy-bind-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid={`udpxy-bind-${idx}`}
									disabled={!canWriteUci}
									placeholder="0.0.0.0"
									value={strOpt(sec, 'bind')}
									oninput={(e) => setOption(secId, 'bind', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-port-${idx}`}
								>
									{t('app.udpxy.port')}
								</label>
								<input
									id={`udpxy-port-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid={`udpxy-port-${idx}`}
									disabled={!canWriteUci}
									placeholder="4022"
									value={port}
									oninput={(e) => setOption(secId, 'port', e.currentTarget.value)}
								/>
								{#if !validPort(port)}
									<p class="mt-1 text-xs text-error">
										{t('app.udpxy.invalid_port')}
									</p>
								{/if}
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-srcnet-${idx}`}
								>
									{t('app.udpxy.source_network')}
								</label>
								<input
									id={`udpxy-srcnet-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="wan"
									value={strOpt(sec, 'source_network')}
									oninput={(e) =>
										setOption(secId, 'source_network', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-source-${idx}`}
								>
									{t('app.udpxy.source')}
								</label>
								<input
									id={`udpxy-source-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0.0.0.0"
									value={strOpt(sec, 'source')}
									oninput={(e) =>
										setOption(secId, 'source', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-clients-${idx}`}
								>
									{t('app.udpxy.max_clients')}
								</label>
								<input
									id={`udpxy-clients-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="3"
									value={strOpt(sec, 'max_clients')}
									oninput={(e) =>
										setOption(secId, 'max_clients', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-log-${idx}`}
								>
									{t('app.udpxy.log_file')}
								</label>
								<input
									id={`udpxy-log-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="/var/log/udpxy"
									value={strOpt(sec, 'log_file')}
									oninput={(e) =>
										setOption(secId, 'log_file', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-bufsize-${idx}`}
								>
									{t('app.udpxy.buffer_size')}
								</label>
								<input
									id={`udpxy-bufsize-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="4096"
									value={strOpt(sec, 'buffer_size')}
									oninput={(e) =>
										setOption(secId, 'buffer_size', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-bufmsg-${idx}`}
								>
									{t('app.udpxy.buffer_messages')}
								</label>
								<input
									id={`udpxy-bufmsg-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="-1"
									value={strOpt(sec, 'buffer_messages')}
									oninput={(e) =>
										setOption(secId, 'buffer_messages', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-buftime-${idx}`}
								>
									{t('app.udpxy.buffer_time')}
								</label>
								<input
									id={`udpxy-buftime-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="-1"
									value={strOpt(sec, 'buffer_time')}
									oninput={(e) =>
										setOption(secId, 'buffer_time', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-nice-${idx}`}
								>
									{t('app.udpxy.nice_increment')}
								</label>
								<input
									id={`udpxy-nice-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(sec, 'nice_increment')}
									oninput={(e) =>
										setOption(secId, 'nice_increment', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`udpxy-renew-${idx}`}
								>
									{t('app.udpxy.mcsub_renew')}
								</label>
								<input
									id={`udpxy-renew-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="0"
									value={strOpt(sec, 'mcsub_renew')}
									oninput={(e) =>
										setOption(secId, 'mcsub_renew', e.currentTarget.value)}
								/>
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Section>
</div>
