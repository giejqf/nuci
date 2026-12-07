<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import { Copy, KeyRound, Play, Plus, Power, RefreshCw, RotateCw, Square } from '@lucide/svelte';
	import { onDestroy, onMount } from 'svelte';
	import { rustdeskApi, type RustdeskAction, type RustdeskLog, type RustdeskStatus } from './api';
	import {
		validateCidr4,
		validateHostEntry,
		validateKey,
		validatePort,
		validateUInt,
		validateUrl,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(rustdeskApi(host));
	const canWriteUci = $derived(host.uci.canWrite('rustdesk-server'));
	const canControl = $derived(host.hasAccess('nuci-app-rustdesk-server', 'write'));

	let status = $state<RustdeskStatus | null>(null);
	let logData = $state<RustdeskLog | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let tab = $state('hbbs');
	let copied = $state(false);
	let confirmRegen = $state(false);
	let newRelay = $state('');
	let relayErr = $state<string | null>(null);
	let newRendezvous = $state('');
	let rendezvousErr = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;

	const cfgSec = $derived(uci.sections('rustdesk-server', 'rustdesk-server')[0]?.['.name'] ?? '');

	function ensureSection(): string {
		if (cfgSec) return cfgSec;
		return uci.add('rustdesk-server', 'rustdesk-server', undefined, {
			enabled: '0',
			enabled_relay: '0',
		});
	}

	function opt(key: string, fallback = ''): string {
		if (!cfgSec) return fallback;
		const v = uci.get('rustdesk-server', cfgSec, key);
		return typeof v === 'string' ? v : fallback;
	}

	function optList(key: string): string[] {
		if (!cfgSec) return [];
		const v = uci.get('rustdesk-server', cfgSec, key);
		if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
		if (typeof v === 'string' && v.trim()) return v.trim().split(/\s+/);
		return [];
	}

	function optFlag(key: string, fallback = false): boolean {
		if (!cfgSec) return fallback;
		const v = uci.get('rustdesk-server', cfgSec, key);
		if (v === undefined || v === null || v === '') return fallback;
		return v === '1' || v === 'true';
	}

	function setOpt(key: string, value: string | string[]): void {
		if (!canWriteUci) return;
		const sid = ensureSection();
		if (typeof value === 'string' && value === '') {
			uci.set('rustdesk-server', sid, key, undefined);
		} else {
			uci.set('rustdesk-server', sid, key, value);
		}
	}

	function setFlag(key: string, enabled: boolean): void {
		setOpt(key, enabled ? '1' : '0');
	}

	const hbbsEnabled = $derived(optFlag('enabled', false));
	const hbbrEnabled = $derived(optFlag('enabled_relay', false));
	const anyRunning = $derived(!!(status?.hbbs.running || status?.hbbr.running));

	function addRelayServer(): void {
		const err = validateHostEntry(newRelay);
		if (err) {
			relayErr = t(err);
			return;
		}
		relayErr = null;
		const v = newRelay.trim();
		const cur = optList('server_relay_servers');
		if (!cur.includes(v)) setOpt('server_relay_servers', [...cur, v]);
		newRelay = '';
	}

	function removeRelayServer(item: string): void {
		setOpt(
			'server_relay_servers',
			optList('server_relay_servers').filter((x) => x !== item),
		);
	}

	function addRendezvousServer(): void {
		const err = validateHostEntry(newRendezvous);
		if (err) {
			rendezvousErr = t(err);
			return;
		}
		rendezvousErr = null;
		const v = newRendezvous.trim();
		const cur = optList('server_rendezvous_servers');
		if (!cur.includes(v)) setOpt('server_rendezvous_servers', [...cur, v]);
		newRendezvous = '';
	}

	function removeRendezvousServer(item: string): void {
		setOpt(
			'server_rendezvous_servers',
			optList('server_rendezvous_servers').filter((x) => x !== item),
		);
	}

	function clearPoll(): void {
		if (pollTimer) {
			clearTimeout(pollTimer);
			pollTimer = null;
		}
	}

	async function refresh(): Promise<void> {
		try {
			status = await api.status();
			error = null;
			if (status.job?.running) {
				clearPoll();
				pollTimer = setTimeout(() => void refresh(), 700);
			}
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function loadLogs(): Promise<void> {
		try {
			logData = await api.log();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function waitJob(): Promise<void> {
		for (let i = 0; i < 40; i++) {
			await new Promise((r) => setTimeout(r, 400));
			status = await api.status();
			if (!status.job?.running) break;
		}
	}

	async function runAction(action: RustdeskAction): Promise<void> {
		if (!canControl || busy) return;
		busy = action;
		error = null;
		try {
			await api.service(action);
			await waitJob();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			toasts.error(error);
		} finally {
			busy = null;
		}
	}

	async function doRegenerateKey(): Promise<void> {
		if (!canControl || busy) return;
		busy = 'regen';
		confirmRegen = false;
		error = null;
		try {
			await api.regenerateKey();
			await waitJob();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			toasts.error(error);
		} finally {
			busy = null;
		}
	}

	async function copyKey(): Promise<void> {
		const k = status?.key.public_key;
		if (!k || typeof navigator === 'undefined' || !navigator.clipboard) return;
		try {
			await navigator.clipboard.writeText(k);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			// Ignore clipboard failures in restricted contexts.
		}
	}

	$effect(() => {
		if (tab === 'logs' && !logData) {
			void loadLogs();
		}
	});

	onMount(async () => {
		try {
			await Promise.all([uci.load('rustdesk-server'), refresh()]);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	});

	onDestroy(clearPoll);
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold">{t('app.rustdesk.title')}</h1>
			<p class="mt-1 text-sm opacity-75">{t('app.rustdesk.subtitle')}</p>
		</div>
		<div class="flex items-center gap-2">
			{#if status}
				<span
					class="badge {anyRunning ? 'badge-success' : 'badge-neutral'}"
					data-testid="rustdesk-state"
				>
					{anyRunning ? t('app.rustdesk.state.running') : t('app.rustdesk.state.stopped')}
				</span>
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				aria-label={t('app.rustdesk.action.refresh')}
				onclick={() => void refresh()}
				disabled={!!busy}
				data-testid="rustdesk-refresh"
			>
				<RefreshCw class="h-4 w-4" />
			</button>
		</div>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">
			<span>{error}</span>
		</div>
	{/if}

	<div class="alert alert-info text-sm" role="status">
		<span>{t('app.rustdesk.firewallNote')}</span>
	</div>

	{#if loading}
		<div class="flex justify-center py-12">
			<span class="loading loading-spinner loading-md"></span>
		</div>
	{:else}
		<Section title={t('app.rustdesk.status.title')}>
			<div class="space-y-4">
				<div class="overflow-x-auto">
					<table class="table table-sm">
						<thead>
							<tr>
								<th>{t('app.rustdesk.status.component')}</th>
								<th>{t('app.rustdesk.status.service')}</th>
								<th>{t('app.rustdesk.status.binary')}</th>
								<th>{t('app.rustdesk.status.enabled')}</th>
							</tr>
						</thead>
						<tbody>
							<tr data-testid="rustdesk-row-hbbs">
								<td class="font-medium">{t('app.rustdesk.status.hbbs')}</td>
								<td>
									<span
										class="badge badge-sm {status?.hbbs.running
											? 'badge-success'
											: 'badge-neutral'}"
									>
										{status?.hbbs.running
											? `${t('app.rustdesk.state.running')} (PID ${status.hbbs.pid})`
											: t('app.rustdesk.state.stopped')}
									</span>
									{#if status?.hbbs.version}
										<span class="ml-2 font-mono text-xs opacity-75"
											>{status.hbbs.version}</span
										>
									{/if}
								</td>
								<td>
									<span
										class="badge badge-sm {status?.hbbs.exists
											? 'badge-success'
											: 'badge-warning'}"
									>
										{status?.hbbs.exists
											? t('app.rustdesk.state.found')
											: t('app.rustdesk.state.missing')}
									</span>
								</td>
								<td>
									{hbbsEnabled
										? t('app.rustdesk.state.yes')
										: t('app.rustdesk.state.no')}
								</td>
							</tr>
							<tr data-testid="rustdesk-row-hbbr">
								<td class="font-medium">{t('app.rustdesk.status.hbbr')}</td>
								<td>
									<span
										class="badge badge-sm {status?.hbbr.running
											? 'badge-success'
											: 'badge-neutral'}"
									>
										{status?.hbbr.running
											? `${t('app.rustdesk.state.running')} (PID ${status.hbbr.pid})`
											: t('app.rustdesk.state.stopped')}
									</span>
									{#if status?.hbbr.version}
										<span class="ml-2 font-mono text-xs opacity-75"
											>{status.hbbr.version}</span
										>
									{/if}
								</td>
								<td>
									<span
										class="badge badge-sm {status?.hbbr.exists
											? 'badge-success'
											: 'badge-warning'}"
									>
										{status?.hbbr.exists
											? t('app.rustdesk.state.found')
											: t('app.rustdesk.state.missing')}
									</span>
								</td>
								<td>
									{hbbrEnabled
										? t('app.rustdesk.state.yes')
										: t('app.rustdesk.state.no')}
								</td>
							</tr>
						</tbody>
					</table>
				</div>

				<div class="rounded-box border border-base-300 p-3">
					<p class="mb-1 text-sm font-medium">{t('app.rustdesk.key.label')}</p>
					{#if status?.key.exists && status.key.public_key}
						<div class="flex flex-wrap items-center gap-2">
							<code
								class="break-all rounded bg-base-200 px-2 py-1 font-mono text-xs"
								data-testid="rustdesk-pubkey"
							>
								{status.key.public_key}
							</code>
							<button
								type="button"
								class="btn btn-xs btn-outline gap-1"
								onclick={() => void copyKey()}
							>
								<Copy class="h-3.5 w-3.5" />
								{copied ? t('app.rustdesk.key.copied') : t('app.rustdesk.key.copy')}
							</button>
							{#if canControl}
								<button
									type="button"
									class="btn btn-xs btn-outline btn-error gap-1"
									disabled={!!busy}
									onclick={() => (confirmRegen = true)}
									data-testid="rustdesk-regen-btn"
								>
									<KeyRound class="h-3.5 w-3.5" />
									{t('app.rustdesk.key.regenerate')}
								</button>
							{/if}
						</div>
					{:else}
						<p class="text-sm opacity-75" data-testid="rustdesk-pubkey-missing">
							{t('app.rustdesk.key.missing')}
						</p>
					{/if}

					{#if confirmRegen}
						<div
							class="mt-3 flex flex-wrap items-center gap-2 rounded bg-warning/15 p-2 text-sm"
						>
							<span>{t('app.rustdesk.key.confirm')}</span>
							<button
								type="button"
								class="btn btn-xs btn-error"
								onclick={() => void doRegenerateKey()}
								data-testid="rustdesk-regen-confirm"
							>
								{t('app.rustdesk.key.confirmBtn')}
							</button>
							<button
								type="button"
								class="btn btn-xs btn-ghost"
								onclick={() => (confirmRegen = false)}
							>
								{t('app.rustdesk.key.cancel')}
							</button>
						</div>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					<button
						type="button"
						class="btn btn-sm btn-primary gap-1"
						disabled={!canControl || !!busy || (!hbbsEnabled && !hbbrEnabled)}
						onclick={() => void runAction('start')}
						data-testid="rustdesk-start"
					>
						<Play class="h-4 w-4" />
						{t('app.rustdesk.action.start')}
					</button>
					<button
						type="button"
						class="btn btn-sm btn-outline gap-1"
						disabled={!canControl || !!busy}
						onclick={() => void runAction('stop')}
						data-testid="rustdesk-stop"
					>
						<Square class="h-4 w-4" />
						{t('app.rustdesk.action.stop')}
					</button>
					<button
						type="button"
						class="btn btn-sm btn-outline gap-1"
						disabled={!canControl || !!busy}
						onclick={() => void runAction('restart')}
						data-testid="rustdesk-restart"
					>
						<RotateCw class="h-4 w-4" />
						{t('app.rustdesk.action.restart')}
					</button>
					<button
						type="button"
						class="btn btn-sm btn-outline gap-1"
						disabled={!canControl || !!busy}
						onclick={() => void runAction('reload')}
						data-testid="rustdesk-reload"
					>
						<RefreshCw class="h-4 w-4" />
						{t('app.rustdesk.action.reload')}
					</button>
					{#if status?.enabled}
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							disabled={!canControl || !!busy}
							onclick={() => void runAction('disable')}
							data-testid="rustdesk-disable"
						>
							<Power class="h-4 w-4" />
							{t('app.rustdesk.action.disable')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							disabled={!canControl || !!busy}
							onclick={() => void runAction('enable')}
							data-testid="rustdesk-enable"
						>
							<Power class="h-4 w-4" />
							{t('app.rustdesk.action.enable')}
						</button>
					{/if}
				</div>
			</div>
		</Section>

		<Tabs
			bind:active={tab}
			tabs={[
				{ id: 'hbbs', label: t('app.rustdesk.tab.hbbs') },
				{ id: 'hbbr', label: t('app.rustdesk.tab.hbbr') },
				{ id: 'logs', label: t('app.rustdesk.tab.logs') },
			]}
		>
			{#if tab === 'hbbs'}
				<Section title={t('app.rustdesk.hbbs.title')}>
					<div class="space-y-4">
						<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
							<input
								type="checkbox"
								class="toggle toggle-sm"
								checked={hbbsEnabled}
								disabled={!canWriteUci}
								onchange={(e) => setFlag('enabled', e.currentTarget.checked)}
								data-testid="rustdesk-hbbs-enabled"
							/>
							<span class="font-medium">{t('app.rustdesk.hbbs.enable')}</span>
						</label>

						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-srv-port">
									{t('app.rustdesk.hbbs.port')}
								</label>
								<input
									id="rd-srv-port"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('server_port')}
									disabled={!canWriteUci}
									placeholder="21116"
									oninput={(e) => setOpt('server_port', e.currentTarget.value)}
									data-testid="rustdesk-server-port"
								/>
								{#if validatePort(opt('server_port'))}
									<p class="mt-1 text-xs text-error">
										{t(validatePort(opt('server_port'))!)}
									</p>
								{/if}
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-srv-key">
									{t('app.rustdesk.hbbs.key')}
								</label>
								<input
									id="rd-srv-key"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('server_key')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('server_key', e.currentTarget.value)}
									data-testid="rustdesk-server-key"
								/>
								{#if validateKey(opt('server_key'))}
									<p class="mt-1 text-xs text-error">
										{t(validateKey(opt('server_key'))!)}
									</p>
								{/if}
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-srv-mask">
									{t('app.rustdesk.hbbs.mask')}
								</label>
								<input
									id="rd-srv-mask"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('server_mask')}
									disabled={!canWriteUci}
									placeholder="192.168.0.0/16"
									oninput={(e) => setOpt('server_mask', e.currentTarget.value)}
									data-testid="rustdesk-server-mask"
								/>
								{#if validateCidr4(opt('server_mask'))}
									<p class="mt-1 text-xs text-error">
										{t(validateCidr4(opt('server_mask'))!)}
									</p>
								{/if}
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-srv-log">
									{t('app.rustdesk.hbbs.rustLog')}
								</label>
								<select
									id="rd-srv-log"
									class="select select-bordered select-sm w-full"
									value={opt('server_env_rust_log')}
									disabled={!canWriteUci}
									onchange={(e) =>
										setOpt('server_env_rust_log', e.currentTarget.value)}
									data-testid="rustdesk-server-log"
								>
									<option value="">{t('app.rustdesk.logLevel.default')}</option>
									<option value="error">error</option>
									<option value="warn">warn</option>
									<option value="info">info</option>
									<option value="debug">debug</option>
									<option value="trace">trace</option>
								</select>
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-srv-rmem">
									{t('app.rustdesk.hbbs.rmem')}
								</label>
								<input
									id="rd-srv-rmem"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('server_rmem')}
									disabled={!canWriteUci}
									placeholder="0"
									oninput={(e) => setOpt('server_rmem', e.currentTarget.value)}
								/>
								{#if validateUInt(opt('server_rmem'))}
									<p class="mt-1 text-xs text-error">
										{t(validateUInt(opt('server_rmem'))!)}
									</p>
								{/if}
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-srv-serial">
									{t('app.rustdesk.hbbs.serial')}
								</label>
								<input
									id="rd-srv-serial"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('server_serial')}
									disabled={!canWriteUci}
									placeholder="0"
									oninput={(e) => setOpt('server_serial', e.currentTarget.value)}
								/>
								{#if validateUInt(opt('server_serial'))}
									<p class="mt-1 text-xs text-error">
										{t(validateUInt(opt('server_serial'))!)}
									</p>
								{/if}
							</div>

							<div class="md:col-span-2">
								<label class="mb-1 block text-sm font-medium" for="rd-srv-url">
									{t('app.rustdesk.hbbs.softwareUrl')}
								</label>
								<input
									id="rd-srv-url"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('server_software_url')}
									disabled={!canWriteUci}
									placeholder="https://example.com/rustdesk"
									oninput={(e) =>
										setOpt('server_software_url', e.currentTarget.value)}
								/>
								{#if validateUrl(opt('server_software_url'))}
									<p class="mt-1 text-xs text-error">
										{t(validateUrl(opt('server_software_url'))!)}
									</p>
								{/if}
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-relay-add">
									{t('app.rustdesk.hbbs.relayServers')}
								</label>
								<div class="mb-2 flex flex-wrap gap-2">
									{#each optList('server_relay_servers') as item (item)}
										<span
											class="badge badge-outline gap-1 py-3 font-mono text-xs"
										>
											{item}
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-ghost btn-xs px-1"
													aria-label={`Remove ${item}`}
													onclick={() => removeRelayServer(item)}
												>
													×
												</button>
											{/if}
										</span>
									{/each}
								</div>
								{#if canWriteUci}
									<div class="flex gap-2">
										<input
											id="rd-relay-add"
											type="text"
											class="input input-bordered input-sm w-full font-mono"
											placeholder="relay.example.com:21117"
											bind:value={newRelay}
										/>
										<button
											type="button"
											class="btn btn-sm btn-outline"
											onclick={addRelayServer}
										>
											<Plus class="h-4 w-4" />
											{t('app.rustdesk.hbbs.addServer')}
										</button>
									</div>
									{#if relayErr}
										<p class="mt-1 text-xs text-error">{relayErr}</p>
									{/if}
								{/if}
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rend-add">
									{t('app.rustdesk.hbbs.rendezvousServers')}
								</label>
								<div class="mb-2 flex flex-wrap gap-2">
									{#each optList('server_rendezvous_servers') as item (item)}
										<span
											class="badge badge-outline gap-1 py-3 font-mono text-xs"
										>
											{item}
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-ghost btn-xs px-1"
													aria-label={`Remove ${item}`}
													onclick={() => removeRendezvousServer(item)}
												>
													×
												</button>
											{/if}
										</span>
									{/each}
								</div>
								{#if canWriteUci}
									<div class="flex gap-2">
										<input
											id="rd-rend-add"
											type="text"
											class="input input-bordered input-sm w-full font-mono"
											placeholder="id.example.com:21116"
											bind:value={newRendezvous}
										/>
										<button
											type="button"
											class="btn btn-sm btn-outline"
											onclick={addRendezvousServer}
										>
											<Plus class="h-4 w-4" />
											{t('app.rustdesk.hbbs.addServer')}
										</button>
									</div>
									{#if rendezvousErr}
										<p class="mt-1 text-xs text-error">{rendezvousErr}</p>
									{/if}
								{/if}
							</div>
						</div>

						<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
							<input
								type="checkbox"
								class="checkbox checkbox-sm"
								checked={optFlag('server_env_always_use_relay', false)}
								disabled={!canWriteUci}
								onchange={(e) =>
									setFlag('server_env_always_use_relay', e.currentTarget.checked)}
							/>
							<span>{t('app.rustdesk.hbbs.alwaysUseRelay')}</span>
						</label>
					</div>
				</Section>
			{:else if tab === 'hbbr'}
				<Section title={t('app.rustdesk.hbbr.title')}>
					<div class="space-y-4">
						<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
							<input
								type="checkbox"
								class="toggle toggle-sm"
								checked={hbbrEnabled}
								disabled={!canWriteUci}
								onchange={(e) => setFlag('enabled_relay', e.currentTarget.checked)}
								data-testid="rustdesk-hbbr-enabled"
							/>
							<span class="font-medium">{t('app.rustdesk.hbbr.enable')}</span>
						</label>

						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rel-port">
									{t('app.rustdesk.hbbr.port')}
								</label>
								<input
									id="rd-rel-port"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('relay_port')}
									disabled={!canWriteUci}
									placeholder="21117"
									oninput={(e) => setOpt('relay_port', e.currentTarget.value)}
									data-testid="rustdesk-relay-port"
								/>
								{#if validatePort(opt('relay_port'))}
									<p class="mt-1 text-xs text-error">
										{t(validatePort(opt('relay_port'))!)}
									</p>
								{/if}
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rel-key">
									{t('app.rustdesk.hbbr.key')}
								</label>
								<input
									id="rd-rel-key"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('relay_key')}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('relay_key', e.currentTarget.value)}
								/>
								{#if validateKey(opt('relay_key'))}
									<p class="mt-1 text-xs text-error">
										{t(validateKey(opt('relay_key'))!)}
									</p>
								{/if}
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rel-log">
									{t('app.rustdesk.hbbr.rustLog')}
								</label>
								<select
									id="rd-rel-log"
									class="select select-bordered select-sm w-full"
									value={opt('relay_env_rust_log')}
									disabled={!canWriteUci}
									onchange={(e) =>
										setOpt('relay_env_rust_log', e.currentTarget.value)}
								>
									<option value="">{t('app.rustdesk.logLevel.default')}</option>
									<option value="error">error</option>
									<option value="warn">warn</option>
									<option value="info">info</option>
									<option value="debug">debug</option>
									<option value="trace">trace</option>
								</select>
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rel-speed">
									{t('app.rustdesk.hbbr.limitSpeed')}
								</label>
								<input
									id="rd-rel-speed"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('relay_env_limit_speed')}
									disabled={!canWriteUci}
									placeholder="0"
									oninput={(e) =>
										setOpt('relay_env_limit_speed', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rel-single">
									{t('app.rustdesk.hbbr.singleBandwidth')}
								</label>
								<input
									id="rd-rel-single"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('relay_env_single_bandwidth')}
									disabled={!canWriteUci}
									placeholder="0"
									oninput={(e) =>
										setOpt('relay_env_single_bandwidth', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rel-total">
									{t('app.rustdesk.hbbr.totalBandwidth')}
								</label>
								<input
									id="rd-rel-total"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('relay_env_total_bandwidth')}
									disabled={!canWriteUci}
									placeholder="0"
									oninput={(e) =>
										setOpt('relay_env_total_bandwidth', e.currentTarget.value)}
								/>
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rel-dg-th">
									{t('app.rustdesk.hbbr.downgradeThreshold')}
								</label>
								<input
									id="rd-rel-dg-th"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('relay_env_downgrade_threshold')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt(
											'relay_env_downgrade_threshold',
											e.currentTarget.value,
										)}
								/>
							</div>

							<div>
								<label class="mb-1 block text-sm font-medium" for="rd-rel-dg-sc">
									{t('app.rustdesk.hbbr.downgradeStartCheck')}
								</label>
								<input
									id="rd-rel-dg-sc"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('relay_env_downgrade_start_check')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt(
											'relay_env_downgrade_start_check',
											e.currentTarget.value,
										)}
								/>
							</div>
						</div>
					</div>
				</Section>
			{:else}
				<Section title={t('app.rustdesk.logs.title')}>
					<div class="mb-2 flex justify-end">
						<button
							type="button"
							class="btn btn-xs btn-outline gap-1"
							onclick={() => void loadLogs()}
							data-testid="rustdesk-logs-refresh"
						>
							<RefreshCw class="h-3.5 w-3.5" />
							{t('app.rustdesk.action.refresh')}
						</button>
					</div>
					{#if logData?.truncated}
						<p class="mb-2 text-xs opacity-75">{t('app.rustdesk.logs.truncated')}</p>
					{/if}
					{#if logData && logData.text.trim().length > 0}
						<pre
							class="max-h-96 overflow-auto rounded-box bg-base-200 p-3 font-mono text-xs"
							data-testid="rustdesk-logs-output">{logData.text}</pre>
					{:else}
						<p class="text-sm opacity-75">{t('app.rustdesk.logs.empty')}</p>
					{/if}
				</Section>
			{/if}
		</Tabs>
	{/if}
</div>
