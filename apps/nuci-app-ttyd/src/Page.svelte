<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import {
		ExternalLink,
		Play,
		Plus,
		Power,
		RefreshCw,
		RotateCw,
		Square,
		Trash2,
	} from '@lucide/svelte';
	import { ttydApi, type TtydAction, type TtydStatus } from './api';
	import { parseClientOptions, resolveTerminalUrl } from './ttyd';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(ttydApi(host));
	const canWriteUci = $derived(host.uci.canWrite('ttyd'));
	const canControl = $derived(host.hasAccess('nuci-app-ttyd', 'write'));

	let status = $state<TtydStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let activeTab = $state('config');
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const instances = $derived(uci.sections('ttyd', 'ttyd'));
	const primary = $derived(instances[0] ?? null);
	const terminalTarget = $derived(
		resolveTerminalUrl(
			typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1',
			String(primary?.port ?? '7681'),
			String(primary?.ssl ?? '0') === '1',
			String(primary?.url_override ?? ''),
		),
	);

	const tabs = $derived([
		{ id: 'config', label: t('app.ttyd.tabConfig') },
		{ id: 'terminal', label: t('app.ttyd.tabTerminal') },
	]);

	function setOpt(sec: string, key: string, val: string) {
		if (!canWriteUci) return;
		const trimmed = val.trim();
		uci.set('ttyd', sec, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(sec: string, key: string, checked: boolean) {
		if (!canWriteUci) return;
		uci.set('ttyd', sec, key, checked ? '1' : '0');
	}

	function formatList(val: unknown): string {
		if (Array.isArray(val)) return val.map(String).join(', ');
		if (typeof val === 'string') return val;
		return '';
	}

	function addInstance() {
		if (!canWriteUci) return;
		const id = uci.add('ttyd', 'ttyd');
		uci.set('ttyd', id, 'enable', '1');
		uci.set('ttyd', id, 'port', '7681');
		uci.set('ttyd', id, 'interface', '@lan');
		uci.set('ttyd', id, 'command', '/bin/login');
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

	async function handleService(action: TtydAction) {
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
			await uci.load('ttyd');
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
			<h1 class="text-2xl font-bold">{t('app.ttyd.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.ttyd.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.ttyd.runningCount', {
							count: String(status.instances.filter((i) => i.running).length),
						})}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.ttyd.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="ttyd-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.ttyd.refresh')}
			</button>
		</div>
	</div>

	{#if error}
		<div role="alert" class="alert alert-error text-sm">{error}</div>
	{/if}

	{#if loading && !status}
		<div class="flex items-center gap-3 py-8 text-sm">
			<span class="loading loading-spinner loading-md"></span>
			<span>{t('app.ttyd.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">{t('app.ttyd.notInstalled')}</div>
	{:else if status}
		<Section title={t('app.ttyd.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running ? t('app.ttyd.statusRunning') : t('app.ttyd.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled ? t('app.ttyd.bootEnabled') : t('app.ttyd.bootDisabled')}
					</span>
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.ttyd.jobRunning')}</span>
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
								data-testid="ttyd-reload"
							>
								<RefreshCw class="h-4 w-4" />
								{t('app.ttyd.reload')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-outline"
								onclick={() => void handleService('restart')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="ttyd-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.ttyd.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="ttyd-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.ttyd.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="ttyd-start"
							>
								<Play class="h-4 w-4" />
								{t('app.ttyd.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="ttyd-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled ? t('app.ttyd.disableBoot') : t('app.ttyd.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm">{t('app.ttyd.readOnlyNotice')}</span>
				{/if}
			</div>
		</Section>

		<Tabs {tabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'config'}
					<Section title={t('app.ttyd.instancesTitle')}>
						{#if instances.length === 0}
							<p class="text-base-content/70 mb-4 text-sm">
								{t('app.ttyd.noInstances')}
							</p>
						{:else}
							<div class="space-y-4">
								{#each instances as inst, idx (inst['.name'])}
									<div class="border-base-300 rounded-box border p-4">
										<div
											class="mb-3 flex flex-wrap items-center justify-between gap-2"
										>
											<div class="flex items-center gap-3">
												<h3 class="font-mono font-semibold">
													{t('app.ttyd.instance')} #{idx + 1}
												</h3>
												<label
													class="inline-flex cursor-pointer items-center gap-1.5 text-xs"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-xs"
														checked={String(inst.enable ?? '1') !== '0'}
														disabled={!canWriteUci}
														onchange={(e) =>
															setFlag(
																inst['.name'],
																'enable',
																e.currentTarget.checked,
															)}
													/>
													<span>{t('app.ttyd.enable')}</span>
												</label>
											</div>
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-xs btn-error btn-outline"
													onclick={() =>
														uci.remove('ttyd', inst['.name'])}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.ttyd.remove')}
												</button>
											{/if}
										</div>
										<div class="grid grid-cols-1 gap-3 md:grid-cols-3">
											<div>
												<label
													for={`tt-port-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.port')}
												</label>
												<input
													id={`tt-port-${inst['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(inst.port ?? '7681')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															inst['.name'],
															'port',
															e.currentTarget.value,
														)}
													data-testid={`ttyd-port-${idx}`}
												/>
											</div>
											<div>
												<label
													for={`tt-if-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.interface')}
												</label>
												<input
													id={`tt-if-${inst['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(inst.interface ?? '')}
													placeholder="@lan"
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															inst['.name'],
															'interface',
															e.currentTarget.value,
														)}
													data-testid={`ttyd-iface-${idx}`}
												/>
											</div>
											<div>
												<label
													for={`tt-cmd-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.command')}
												</label>
												<input
													id={`tt-cmd-${inst['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(inst.command ?? '/bin/login')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															inst['.name'],
															'command',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`tt-cred-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.credential')}
												</label>
												<input
													id={`tt-cred-${inst['.name']}`}
													type="password"
													class="input input-sm input-bordered w-full font-mono"
													value={String(inst.credential ?? '')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															inst['.name'],
															'credential',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`tt-term-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.terminalType')}
												</label>
												<input
													id={`tt-term-${inst['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(inst.terminal_type ?? '')}
													placeholder="xterm-256color"
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															inst['.name'],
															'terminal_type',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`tt-dbg-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.debug')}
												</label>
												<select
													id={`tt-dbg-${inst['.name']}`}
													class="select select-sm select-bordered w-full"
													value={String(inst.debug ?? '7')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															inst['.name'],
															'debug',
															e.currentTarget.value,
														)}
												>
													<option value="1">Error (1)</option>
													<option value="3">Warning (3)</option>
													<option value="7">Notice (7)</option>
													<option value="15">Info (15)</option>
												</select>
											</div>
											<div>
												<label
													for={`tt-max-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.maxClients')}
												</label>
												<input
													id={`tt-max-${inst['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(inst.max_clients ?? '')}
													placeholder="0"
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															inst['.name'],
															'max_clients',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div class="md:col-span-2">
												<label
													for={`tt-url-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.urlOverride')}
												</label>
												<input
													id={`tt-url-${inst['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(inst.url_override ?? '')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															inst['.name'],
															'url_override',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div class="md:col-span-3">
												<label
													for={`tt-copt-${inst['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.ttyd.clientOptions')}
												</label>
												<input
													id={`tt-copt-${inst['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={formatList(inst.client_option)}
													placeholder="fontSize=14"
													disabled={!canWriteUci}
													oninput={(e) => {
														const list = parseClientOptions(
															e.currentTarget.value,
														);
														uci.set(
															'ttyd',
															inst['.name'],
															'client_option',
															list.length > 0 ? list : undefined,
														);
													}}
												/>
											</div>
										</div>
										<div class="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-xs"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-xs"
													checked={String(inst.readonly ?? '0') === '1'}
													disabled={!canWriteUci}
													onchange={(e) =>
														setFlag(
															inst['.name'],
															'readonly',
															e.currentTarget.checked,
														)}
												/>
												<span>{t('app.ttyd.readonly')}</span>
											</label>
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-xs"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-xs"
													checked={String(inst.url_arg ?? '0') === '1'}
													disabled={!canWriteUci}
													onchange={(e) =>
														setFlag(
															inst['.name'],
															'url_arg',
															e.currentTarget.checked,
														)}
												/>
												<span>{t('app.ttyd.urlArg')}</span>
											</label>
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-xs"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-xs"
													checked={String(inst.check_origin ?? '0') ===
														'1'}
													disabled={!canWriteUci}
													onchange={(e) =>
														setFlag(
															inst['.name'],
															'check_origin',
															e.currentTarget.checked,
														)}
												/>
												<span>{t('app.ttyd.checkOrigin')}</span>
											</label>
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-xs"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-xs"
													checked={String(inst.once ?? '0') === '1'}
													disabled={!canWriteUci}
													onchange={(e) =>
														setFlag(
															inst['.name'],
															'once',
															e.currentTarget.checked,
														)}
												/>
												<span>{t('app.ttyd.once')}</span>
											</label>
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-xs"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-xs"
													checked={String(inst.ipv6 ?? '0') === '1'}
													disabled={!canWriteUci}
													onchange={(e) =>
														setFlag(
															inst['.name'],
															'ipv6',
															e.currentTarget.checked,
														)}
												/>
												<span>{t('app.ttyd.ipv6')}</span>
											</label>
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-xs"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-xs"
													checked={String(inst.ssl ?? '0') === '1'}
													disabled={!canWriteUci}
													onchange={(e) =>
														setFlag(
															inst['.name'],
															'ssl',
															e.currentTarget.checked,
														)}
												/>
												<span>{t('app.ttyd.ssl')}</span>
											</label>
										</div>
										{#if String(inst.ssl ?? '0') === '1'}
											<div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
												<div>
													<label
														for={`tt-cert-${inst['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.ttyd.sslCert')}
													</label>
													<input
														id={`tt-cert-${inst['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(inst.ssl_cert ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																inst['.name'],
																'ssl_cert',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`tt-key-${inst['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.ttyd.sslKey')}
													</label>
													<input
														id={`tt-key-${inst['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(inst.ssl_key ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																inst['.name'],
																'ssl_key',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`tt-ca-${inst['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.ttyd.sslCa')}
													</label>
													<input
														id={`tt-ca-${inst['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(inst.ssl_ca ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																inst['.name'],
																'ssl_ca',
																e.currentTarget.value,
															)}
													/>
												</div>
											</div>
										{/if}
									</div>
								{/each}
							</div>
						{/if}

						{#if canWriteUci}
							<button
								type="button"
								class="btn btn-sm btn-outline mt-3"
								onclick={addInstance}
								data-testid="ttyd-add-instance"
							>
								<Plus class="h-4 w-4" />
								{t('app.ttyd.addInstance')}
							</button>
						{/if}
					</Section>
				{:else}
					<Section title={t('app.ttyd.terminalTitle')}>
						{#if !status?.running}
							<p class="text-base-content/70 text-sm">
								{t('app.ttyd.notRunningHint')}
							</p>
						{:else if terminalTarget.reason === 'random_port'}
							<div role="alert" class="alert alert-warning text-sm">
								{t('app.ttyd.randomPortWarning')}
							</div>
						{:else if terminalTarget.reason === 'invalid_url'}
							<div role="alert" class="alert alert-warning text-sm">
								{t('app.ttyd.invalidUrlWarning')}
							</div>
						{:else if terminalTarget.url}
							<div class="mb-3 flex justify-end">
								<a
									href={terminalTarget.url}
									target="_blank"
									rel="noopener noreferrer"
									class="btn btn-xs btn-outline"
								>
									<ExternalLink class="h-3.5 w-3.5" />
									{t('app.ttyd.openExternal')}
								</a>
							</div>
							<iframe
								src={terminalTarget.url}
								title={t('app.ttyd.terminalTitle')}
								class="border-base-300 h-[500px] w-full rounded border"
								data-testid="ttyd-iframe"
							></iframe>
						{/if}
					</Section>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
