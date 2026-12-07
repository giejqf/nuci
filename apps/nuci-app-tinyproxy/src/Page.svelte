<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import { Play, Plus, Power, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { tinyproxyApi, type TinyproxyAction, type TinyproxyStatus } from './api';
	import { formatList, parseList, validatePort } from './tinyproxy';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(tinyproxyApi(host));
	const canWriteUci = $derived(host.uci.canWrite('tinyproxy'));
	const canControl = $derived(host.hasAccess('nuci-app-tinyproxy', 'write'));

	let status = $state<TinyproxyStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let activeTab = $state('general');
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const proxySections = $derived(uci.sections('tinyproxy', 'tinyproxy'));
	const proxySec = $derived(proxySections[0] ?? null);
	const proxyId = $derived(proxySec?.['.name'] ?? '');
	const upstreams = $derived(uci.sections('tinyproxy', 'upstream'));

	const portVal = $derived(String(proxySec?.Port ?? '8888'));
	const portValid = $derived(validatePort(portVal));
	const syslogVal = $derived(String(proxySec?.Syslog ?? '0') === '1');

	const tabs = $derived([
		{ id: 'general', label: t('app.tinyproxy.tabGeneral') },
		{ id: 'filter', label: t('app.tinyproxy.tabFilter') },
		{ id: 'upstream', label: t('app.tinyproxy.tabUpstream') },
	]);

	function ensureSec(): string {
		if (proxyId) return proxyId;
		return uci.add('tinyproxy', 'tinyproxy');
	}

	function setOpt(key: string, val: string) {
		if (!canWriteUci) return;
		const id = ensureSec();
		const trimmed = val.trim();
		uci.set('tinyproxy', id, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(key: string, checked: boolean) {
		if (!canWriteUci) return;
		const id = ensureSec();
		uci.set('tinyproxy', id, key, checked ? '1' : '0');
	}

	function setList(key: string, raw: string) {
		if (!canWriteUci) return;
		const id = ensureSec();
		const items = parseList(raw);
		uci.set('tinyproxy', id, key, items.length > 0 ? items : undefined);
	}

	function addUpstream() {
		if (!canWriteUci) return;
		const id = uci.add('tinyproxy', 'upstream');
		uci.set('tinyproxy', id, 'type', 'proxy');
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

	async function handleService(action: TinyproxyAction) {
		if (!canControl || busyAction) return;
		busyAction = action;
		error = null;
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

	onMount(async () => {
		try {
			await uci.load('tinyproxy');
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
			<h1 class="text-2xl font-bold">{t('app.tinyproxy.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.tinyproxy.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.tinyproxy.runningPid', { pid: String(status.pid ?? '') })}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.tinyproxy.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="tinyproxy-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.tinyproxy.refresh')}
			</button>
		</div>
	</div>

	{#if error}
		<div role="alert" class="alert alert-error text-sm">{error}</div>
	{/if}

	{#if loading && !status}
		<div class="flex items-center gap-3 py-8 text-sm">
			<span class="loading loading-spinner loading-md"></span>
			<span>{t('app.tinyproxy.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">
			{t('app.tinyproxy.notInstalled')}
		</div>
	{:else if status}
		<Section title={t('app.tinyproxy.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running
							? t('app.tinyproxy.statusRunning')
							: t('app.tinyproxy.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled
							? t('app.tinyproxy.bootEnabled')
							: t('app.tinyproxy.bootDisabled')}
					</span>
					<span class="badge badge-outline font-mono">:{status.port}</span>
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.tinyproxy.jobRunning')}</span>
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
								data-testid="tinyproxy-reload"
							>
								<RefreshCw class="h-4 w-4" />
								{t('app.tinyproxy.reload')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-outline"
								onclick={() => void handleService('restart')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="tinyproxy-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.tinyproxy.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="tinyproxy-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.tinyproxy.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="tinyproxy-start"
							>
								<Play class="h-4 w-4" />
								{t('app.tinyproxy.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="tinyproxy-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled
								? t('app.tinyproxy.disableBoot')
								: t('app.tinyproxy.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm"
						>{t('app.tinyproxy.readOnlyNotice')}</span
					>
				{/if}
			</div>

			{#if status.stats.length > 0}
				<dl
					class="border-base-300 mt-4 grid grid-cols-2 gap-3 border-t pt-4 text-sm md:grid-cols-3"
					data-testid="tinyproxy-stats"
				>
					{#each status.stats as row (row.label)}
						<div>
							<dt class="text-base-content/70 text-xs">{row.label}</dt>
							<dd class="font-mono font-medium">{row.value}</dd>
						</div>
					{/each}
				</dl>
			{:else}
				<p class="text-base-content/70 mt-3 text-xs">{t('app.tinyproxy.noStats')}</p>
			{/if}
		</Section>

		<Tabs {tabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'general'}
					<div class="space-y-6">
						<Section title={t('app.tinyproxy.generalTitle')}>
							<div class="mb-4">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={String(proxySec?.enabled ?? '0') === '1'}
										disabled={!canWriteUci}
										onchange={(e) =>
											setFlag('enabled', e.currentTarget.checked)}
										data-testid="tinyproxy-enabled"
									/>
									<span>{t('app.tinyproxy.enabled')}</span>
								</label>
							</div>
							<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
								<div>
									<label for="tp-port" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.port')}
									</label>
									<input
										id="tp-port"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={portVal}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('Port', e.currentTarget.value)}
										data-testid="tinyproxy-port"
									/>
									{#if !portValid}
										<p class="text-error mt-1 text-xs">
											{t('app.tinyproxy.portInvalid')}
										</p>
									{/if}
								</div>
								<div>
									<label for="tp-listen" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.listen')}
									</label>
									<input
										id="tp-listen"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.Listen ?? '')}
										placeholder="0.0.0.0"
										disabled={!canWriteUci}
										oninput={(e) => setOpt('Listen', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-bind" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.bind')}
									</label>
									<input
										id="tp-bind"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.Bind ?? '')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('Bind', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-user" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.user')}
									</label>
									<input
										id="tp-user"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.User ?? 'nobody')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('User', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-group" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.group')}
									</label>
									<input
										id="tp-group"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.Group ?? 'nogroup')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('Group', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-loglevel" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.logLevel')}
									</label>
									<select
										id="tp-loglevel"
										class="select select-sm select-bordered w-full"
										value={String(proxySec?.LogLevel ?? 'Info')}
										disabled={!canWriteUci}
										onchange={(e) => setOpt('LogLevel', e.currentTarget.value)}
									>
										{#each ['Critical', 'Error', 'Warning', 'Notice', 'Connect', 'Info'] as lvl (lvl)}
											<option value={lvl}>{lvl}</option>
										{/each}
									</select>
								</div>
								<div>
									<label for="tp-stathost" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.statHost')}
									</label>
									<input
										id="tp-stathost"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.StatHost ?? '127.0.0.1')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('StatHost', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-statfile" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.statFile')}
									</label>
									<input
										id="tp-statfile"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(
											proxySec?.StatFile ?? '/usr/share/tinyproxy/stats.html',
										)}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('StatFile', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-errfile" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.defaultErrorFile')}
									</label>
									<input
										id="tp-errfile"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(
											proxySec?.DefaultErrorFile ??
												'/usr/share/tinyproxy/default.html',
										)}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('DefaultErrorFile', e.currentTarget.value)}
									/>
								</div>
							</div>
							<div class="mt-4 flex flex-wrap items-center gap-6">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={syslogVal}
										disabled={!canWriteUci}
										onchange={(e) => setFlag('Syslog', e.currentTarget.checked)}
									/>
									<span>{t('app.tinyproxy.syslog')}</span>
								</label>
								{#if !syslogVal}
									<div class="min-w-64 flex-1">
										<label
											for="tp-logfile"
											class="mb-1 block text-xs font-medium"
										>
											{t('app.tinyproxy.logFile')}
										</label>
										<input
											id="tp-logfile"
											type="text"
											class="input input-sm input-bordered w-full font-mono"
											value={String(
												proxySec?.LogFile ?? '/var/log/tinyproxy.log',
											)}
											disabled={!canWriteUci}
											oninput={(e) =>
												setOpt('LogFile', e.currentTarget.value)}
										/>
									</div>
								{/if}
							</div>
						</Section>

						<Section title={t('app.tinyproxy.limitsTitle')}>
							<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
								<div>
									<label for="tp-timeout" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.timeout')}
									</label>
									<input
										id="tp-timeout"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.Timeout ?? '600')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('Timeout', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label
										for="tp-maxclients"
										class="mb-1 block text-sm font-medium"
									>
										{t('app.tinyproxy.maxClients')}
									</label>
									<input
										id="tp-maxclients"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.MaxClients ?? '100')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt('MaxClients', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-minspare" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.minSpare')}
									</label>
									<input
										id="tp-minspare"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.MinSpareServers ?? '5')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('MinSpareServers', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-maxspare" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.maxSpare')}
									</label>
									<input
										id="tp-maxspare"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.MaxSpareServers ?? '20')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('MaxSpareServers', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-startsrv" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.startServers')}
									</label>
									<input
										id="tp-startsrv"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.StartServers ?? '10')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('StartServers', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label for="tp-maxreq" class="mb-1 block text-sm font-medium">
										{t('app.tinyproxy.maxReqPerChild')}
									</label>
									<input
										id="tp-maxreq"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(proxySec?.MaxRequestsPerChild ?? '0')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('MaxRequestsPerChild', e.currentTarget.value)}
									/>
								</div>
							</div>
						</Section>
					</div>
				{:else if tab === 'filter'}
					<Section title={t('app.tinyproxy.privacyTitle')}>
						<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
							<div>
								<label for="tp-via" class="mb-1 block text-sm font-medium">
									{t('app.tinyproxy.viaProxyName')}
								</label>
								<input
									id="tp-via"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(proxySec?.ViaProxyName ?? 'tinyproxy')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('ViaProxyName', e.currentTarget.value)}
									data-testid="tinyproxy-via-name"
								/>
							</div>
							<div>
								<label for="tp-filter" class="mb-1 block text-sm font-medium">
									{t('app.tinyproxy.filterFile')}
								</label>
								<input
									id="tp-filter"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={String(proxySec?.Filter ?? '')}
									placeholder="/etc/tinyproxy/filter"
									disabled={!canWriteUci}
									oninput={(e) => setOpt('Filter', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="tp-allow" class="mb-1 block text-sm font-medium">
									{t('app.tinyproxy.allow')}
								</label>
								<input
									id="tp-allow"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={formatList(proxySec?.Allow)}
									placeholder="127.0.0.1, 192.168.1.0/24"
									disabled={!canWriteUci}
									oninput={(e) => setList('Allow', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label for="tp-cport" class="mb-1 block text-sm font-medium">
									{t('app.tinyproxy.connectPort')}
								</label>
								<input
									id="tp-cport"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={formatList(proxySec?.ConnectPort)}
									placeholder="443, 563"
									disabled={!canWriteUci}
									oninput={(e) => setList('ConnectPort', e.currentTarget.value)}
								/>
							</div>
							<div class="md:col-span-2">
								<label for="tp-anon" class="mb-1 block text-sm font-medium">
									{t('app.tinyproxy.anonymous')}
								</label>
								<input
									id="tp-anon"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={formatList(proxySec?.Anonymous)}
									placeholder="Host, Authorization"
									disabled={!canWriteUci}
									oninput={(e) => setList('Anonymous', e.currentTarget.value)}
								/>
							</div>
						</div>
						<div class="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(proxySec?.XTinyproxy ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) => setFlag('XTinyproxy', e.currentTarget.checked)}
								/>
								<span>{t('app.tinyproxy.xTinyproxy')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(proxySec?.FilterURLs ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) => setFlag('FilterURLs', e.currentTarget.checked)}
								/>
								<span>{t('app.tinyproxy.filterUrls')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(proxySec?.FilterExtended ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setFlag('FilterExtended', e.currentTarget.checked)}
								/>
								<span>{t('app.tinyproxy.filterExtended')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(proxySec?.FilterCaseSensitive ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setFlag('FilterCaseSensitive', e.currentTarget.checked)}
								/>
								<span>{t('app.tinyproxy.filterCase')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={String(proxySec?.FilterDefaultDeny ?? '0') === '1'}
									disabled={!canWriteUci}
									onchange={(e) =>
										setFlag('FilterDefaultDeny', e.currentTarget.checked)}
								/>
								<span>{t('app.tinyproxy.filterDefaultDeny')}</span>
							</label>
						</div>
					</Section>
				{:else}
					<Section title={t('app.tinyproxy.upstreamTitle')}>
						{#if upstreams.length === 0}
							<p class="text-base-content/70 mb-3 text-sm">
								{t('app.tinyproxy.noUpstreams')}
							</p>
						{:else}
							<div class="space-y-3">
								{#each upstreams as u (u['.name'])}
									<div class="border-base-300 rounded-box border p-3">
										<div class="grid grid-cols-1 gap-3 md:grid-cols-3">
											<div>
												<label
													for={`up-type-${u['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.tinyproxy.policy')}
												</label>
												<select
													id={`up-type-${u['.name']}`}
													class="select select-sm select-bordered w-full"
													value={String(u.type ?? 'proxy')}
													disabled={!canWriteUci}
													onchange={(e) =>
														uci.set(
															'tinyproxy',
															u['.name'],
															'type',
															e.currentTarget.value,
														)}
												>
													<option value="proxy"
														>{t('app.tinyproxy.policyProxy')}</option
													>
													<option value="reject"
														>{t('app.tinyproxy.policyReject')}</option
													>
												</select>
											</div>
											<div>
												<label
													for={`up-tgt-${u['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.tinyproxy.target')}
												</label>
												<input
													id={`up-tgt-${u['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(u.target ?? '')}
													placeholder=".example.com"
													disabled={!canWriteUci}
													oninput={(e) =>
														uci.set(
															'tinyproxy',
															u['.name'],
															'target',
															e.currentTarget.value.trim() ||
																undefined,
														)}
												/>
											</div>
											<div class="flex items-end gap-2">
												{#if String(u.type ?? 'proxy') === 'proxy'}
													<div class="flex-1">
														<label
															for={`up-via-${u['.name']}`}
															class="mb-1 block text-xs font-medium"
														>
															{t('app.tinyproxy.via')}
														</label>
														<input
															id={`up-via-${u['.name']}`}
															type="text"
															class="input input-sm input-bordered w-full font-mono"
															value={String(u.via ?? '')}
															placeholder="10.0.0.1:8080"
															disabled={!canWriteUci}
															oninput={(e) =>
																uci.set(
																	'tinyproxy',
																	u['.name'],
																	'via',
																	e.currentTarget.value.trim() ||
																		undefined,
																)}
														/>
													</div>
												{/if}
												{#if canWriteUci}
													<button
														type="button"
														class="btn btn-sm btn-error btn-outline"
														onclick={() =>
															uci.remove('tinyproxy', u['.name'])}
														aria-label={t('app.tinyproxy.remove')}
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
								onclick={addUpstream}
								data-testid="tinyproxy-add-upstream"
							>
								<Plus class="h-4 w-4" />
								{t('app.tinyproxy.addUpstream')}
							</button>
						{/if}
					</Section>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
