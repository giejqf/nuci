<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, Plus, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import { getStatus, runService, type XfrpcAction, type XfrpcStatus } from './api';
	import {
		flagOpt,
		PROXY_TYPES,
		strOpt,
		validPort,
		validProxyName,
		type XfrpcProxyType,
	} from './xfrpc';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('xfrpc'));
	const canControl = $derived(host.hasAccess('nuci-app-xfrpc', 'write'));

	let activeTab = $state('settings');
	let status = $state<XfrpcStatus | null>(null);
	let newProxyName = $state('');
	let newProxyType = $state<XfrpcProxyType>('tcp');
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const commonSec = $derived(
		uci.sections('xfrpc', 'xfrpc').find((s) => s['.name'] === 'common') ??
			uci.sections('xfrpc', 'xfrpc')[0] ??
			null,
	);
	const commonId = $derived(commonSec?.['.name'] ?? 'common');
	const proxies = $derived(
		uci.sections('xfrpc').filter((s) => PROXY_TYPES.includes(s['.type'] as XfrpcProxyType)),
	);

	const tabs = $derived([
		{ id: 'settings', label: t('app.xfrpc.tab_settings') },
		{ id: 'generated', label: t('app.xfrpc.tab_generated') },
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
			const [st] = await Promise.all([getStatus(host), uci.load('xfrpc')]);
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

	async function triggerService(action: XfrpcAction): Promise<void> {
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
			error = t('app.xfrpc.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOpt(section: string, key: string, value: string): void {
		if (!canWriteUci) return;
		const trimmed = value.trim();
		uci.set('xfrpc', section, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(section: string, key: string, value: boolean): void {
		if (!canWriteUci) return;
		uci.set('xfrpc', section, key, value ? '1' : '0');
	}

	function addProxy(): void {
		if (!canWriteUci) return;
		const name = newProxyName.trim();
		if (!validProxyName(name) || proxies.some((p) => p['.name'] === name)) return;
		uci.add('xfrpc', newProxyType, name);
		uci.set('xfrpc', name, 'enabled', '1');
		if (newProxyType !== 'socks5' && newProxyType !== 'iod') {
			uci.set('xfrpc', name, 'local_ip', '127.0.0.1');
			uci.set('xfrpc', name, 'local_port', newProxyType === 'tcp' ? '22' : '80');
		}
		if (newProxyType === 'tcp' || newProxyType === 'socks5' || newProxyType === 'iod') {
			uci.set('xfrpc', name, 'remote_port', '6000');
		}
		newProxyName = '';
	}

	function removeProxy(section: string): void {
		if (!canWriteUci) return;
		uci.remove('xfrpc', section);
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
			<h1 class="text-2xl font-semibold">{t('app.xfrpc.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.xfrpc.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="xfrpc-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.xfrpc.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">{t('app.xfrpc.not_installed')}</div>
	{/if}

	{#if status}
		<Section title={t('app.xfrpc.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="xfrpc-state"
					>
						{status.running ? t('app.xfrpc.running') : t('app.xfrpc.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.xfrpc.boot_enabled')
							: t('app.xfrpc.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.xfrpc.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.xfrpc.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="xfrpc-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.xfrpc.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="xfrpc-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.xfrpc.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="xfrpc-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.xfrpc.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="xfrpc-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled ? t('app.xfrpc.disable_boot') : t('app.xfrpc.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Tabs {tabs} bind:active={activeTab}>
		{#snippet children(tab)}
			{#if tab === 'settings'}
				<div class="space-y-6">
					{#if commonSec}
						{@const srvPort = strOpt(commonSec, 'server_port', '7000')}
						<Section title={t('app.xfrpc.sec_common')}>
							<div class="mb-4">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										data-testid="xfrpc-enabled"
										disabled={!canWriteUci}
										checked={flagOpt(commonSec, 'enabled', false)}
										onchange={(e) =>
											setFlag(commonId, 'enabled', e.currentTarget.checked)}
									/>
									<span>{t('app.xfrpc.enabled')}</span>
								</label>
							</div>
							<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
								<div>
									<label class="mb-1 block text-sm font-medium" for="xf-addr">
										{t('app.xfrpc.server_addr')}
									</label>
									<input
										id="xf-addr"
										type="text"
										class="input input-bordered input-sm w-full"
										data-testid="xfrpc-server-addr"
										disabled={!canWriteUci}
										placeholder="127.0.0.1"
										value={strOpt(commonSec, 'server_addr')}
										oninput={(e) =>
											setOpt(commonId, 'server_addr', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="xf-port">
										{t('app.xfrpc.server_port')}
									</label>
									<input
										id="xf-port"
										type="text"
										class="input input-bordered input-sm w-full"
										data-testid="xfrpc-server-port"
										disabled={!canWriteUci}
										placeholder="7000"
										value={srvPort}
										oninput={(e) =>
											setOpt(commonId, 'server_port', e.currentTarget.value)}
									/>
									{#if !validPort(srvPort)}
										<p class="mt-1 text-xs text-error">
											{t('app.xfrpc.invalid_port')}
										</p>
									{/if}
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="xf-token">
										{t('app.xfrpc.token')}
									</label>
									<input
										id="xf-token"
										type="password"
										class="input input-bordered input-sm w-full"
										data-testid="xfrpc-token"
										autocomplete="new-password"
										disabled={!canWriteUci}
										value={strOpt(commonSec, 'token')}
										oninput={(e) =>
											setOpt(commonId, 'token', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="xf-lvl">
										{t('app.xfrpc.loglevel')}
									</label>
									<select
										id="xf-lvl"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(commonSec, 'loglevel', '7')}
										onchange={(e) =>
											setOpt(commonId, 'loglevel', e.currentTarget.value)}
									>
										<option value="8">8 - Debug</option>
										<option value="7">7 - Info</option>
										<option value="6">6 - Notice</option>
										<option value="5">5 - Warning</option>
										<option value="4">4 - Error</option>
										<option value="3">3 - Critical</option>
										<option value="2">2 - Alert</option>
										<option value="1">1 - Emergency</option>
									</select>
								</div>
							</div>
						</Section>
					{/if}

					<Section title={t('app.xfrpc.sec_proxies')}>
						<div class="mb-4 flex flex-wrap items-end gap-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="xf-new-name">
									{t('app.xfrpc.new_proxy_name')}
								</label>
								<input
									id="xf-new-name"
									type="text"
									class="input input-bordered input-sm w-44"
									data-testid="xfrpc-new-name"
									disabled={!canWriteUci}
									placeholder="web01"
									bind:value={newProxyName}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="xf-new-type">
									{t('app.xfrpc.new_proxy_type')}
								</label>
								<select
									id="xf-new-type"
									class="select select-bordered select-sm"
									disabled={!canWriteUci}
									bind:value={newProxyType}
								>
									{#each PROXY_TYPES as pt (pt)}
										<option value={pt}>{pt}</option>
									{/each}
								</select>
							</div>
							<button
								type="button"
								class="btn btn-sm btn-outline gap-1"
								data-testid="xfrpc-add-proxy"
								disabled={!canWriteUci || !validProxyName(newProxyName)}
								onclick={addProxy}
							>
								<Plus class="h-3.5 w-3.5" />
								{t('app.xfrpc.add_proxy')}
							</button>
						</div>

						{#if proxies.length === 0}
							<p class="text-sm text-base-content/70">{t('app.xfrpc.no_proxies')}</p>
						{:else}
							<div class="space-y-4">
								{#each proxies as p (p['.name'])}
									{@const pId = p['.name']}
									{@const pType = p['.type']}
									<div
										class="rounded-box border border-base-300 bg-base-100 p-4 space-y-3"
									>
										<div
											class="flex flex-wrap items-center justify-between gap-2"
										>
											<div class="flex items-center gap-2">
												<span class="font-semibold font-mono text-sm"
													>{pId}</span
												>
												<span class="badge badge-outline badge-xs font-mono"
													>{pType}</span
												>
											</div>
											<button
												type="button"
												class="btn btn-xs btn-ghost text-error gap-1"
												disabled={!canWriteUci}
												onclick={() => removeProxy(pId)}
											>
												<Trash2 class="h-3.5 w-3.5" />
												{t('app.xfrpc.remove')}
											</button>
										</div>

										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												disabled={!canWriteUci}
												checked={flagOpt(p, 'enabled', true)}
												onchange={(e) =>
													setFlag(
														pId,
														'enabled',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.xfrpc.proxy_enabled')}</span>
										</label>

										<div class="grid gap-3 md:grid-cols-3">
											{#if pType === 'tcp' || pType === 'http' || pType === 'https'}
												<div>
													<label
														class="mb-1 block text-sm font-medium"
														for={`p-lip-${pId}`}
													>
														{t('app.xfrpc.local_ip')}
													</label>
													<input
														id={`p-lip-${pId}`}
														type="text"
														class="input input-bordered input-sm w-full"
														disabled={!canWriteUci}
														value={strOpt(p, 'local_ip', '127.0.0.1')}
														oninput={(e) =>
															setOpt(
																pId,
																'local_ip',
																e.currentTarget.value,
															)}
													/>
												</div>
											{/if}
											{#if pType !== 'socks5'}
												<div>
													<label
														class="mb-1 block text-sm font-medium"
														for={`p-lport-${pId}`}
													>
														{t('app.xfrpc.local_port')}
													</label>
													<input
														id={`p-lport-${pId}`}
														type="text"
														class="input input-bordered input-sm w-full"
														disabled={!canWriteUci}
														value={strOpt(p, 'local_port')}
														oninput={(e) =>
															setOpt(
																pId,
																'local_port',
																e.currentTarget.value,
															)}
													/>
												</div>
											{/if}
											{#if pType === 'tcp' || pType === 'socks5' || pType === 'iod'}
												<div>
													<label
														class="mb-1 block text-sm font-medium"
														for={`p-rport-${pId}`}
													>
														{t('app.xfrpc.remote_port')}
													</label>
													<input
														id={`p-rport-${pId}`}
														type="text"
														class="input input-bordered input-sm w-full"
														disabled={!canWriteUci}
														value={strOpt(p, 'remote_port')}
														oninput={(e) =>
															setOpt(
																pId,
																'remote_port',
																e.currentTarget.value,
															)}
													/>
												</div>
											{/if}
											{#if pType === 'tcp'}
												<div>
													<label
														class="mb-1 block text-sm font-medium"
														for={`p-stype-${pId}`}
													>
														{t('app.xfrpc.service_type')}
													</label>
													<select
														id={`p-stype-${pId}`}
														class="select select-bordered select-sm w-full"
														disabled={!canWriteUci}
														value={strOpt(p, 'service_type')}
														onchange={(e) =>
															setOpt(
																pId,
																'service_type',
																e.currentTarget.value,
															)}
													>
														<option value="">-</option>
														<option value="ssh">ssh</option>
														<option value="mstsc">mstsc</option>
														<option value="rdp">rdp</option>
														<option value="vnc">vnc</option>
														<option value="telnet">telnet</option>
													</select>
												</div>
											{/if}
											{#if pType === 'http' || pType === 'https'}
												<div>
													<label
														class="mb-1 block text-sm font-medium"
														for={`p-dom-${pId}`}
													>
														{t('app.xfrpc.custom_domains')}
													</label>
													<input
														id={`p-dom-${pId}`}
														type="text"
														class="input input-bordered input-sm w-full"
														disabled={!canWriteUci}
														value={strOpt(p, 'custom_domains')}
														oninput={(e) =>
															setOpt(
																pId,
																'custom_domains',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														class="mb-1 block text-sm font-medium"
														for={`p-sub-${pId}`}
													>
														{t('app.xfrpc.subdomain')}
													</label>
													<input
														id={`p-sub-${pId}`}
														type="text"
														class="input input-bordered input-sm w-full"
														disabled={!canWriteUci}
														value={strOpt(p, 'subdomain')}
														oninput={(e) =>
															setOpt(
																pId,
																'subdomain',
																e.currentTarget.value,
															)}
													/>
												</div>
											{/if}
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</Section>
				</div>
			{:else if tab === 'generated'}
				<Section title={t('app.xfrpc.generated_title')}>
					{#if status?.generated_ini}
						<pre
							class="max-h-96 overflow-auto rounded-box bg-base-200 p-3 font-mono text-xs"
							data-testid="xfrpc-generated-ini">{status.generated_ini}</pre>
					{:else}
						<p class="text-sm text-base-content/70">{t('app.xfrpc.no_generated')}</p>
					{/if}
				</Section>
			{/if}
		{/snippet}
	</Tabs>
</div>
