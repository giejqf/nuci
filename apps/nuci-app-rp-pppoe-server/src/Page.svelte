<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import { Play, Plus, Power, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { onDestroy, onMount } from 'svelte';
	import { pppoeApi, type PppoeAction, type PppoeStatus, type PppoeTarget } from './api';
	import { validateIpv4, validatePath, validateRange, validateUInt } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(pppoeApi(host));
	const canWriteUci = $derived(host.uci.canWrite('pppoe'));
	const canControl = $derived(host.hasAccess('nuci-app-rp-pppoe-server', 'write'));

	let status = $state<PppoeStatus | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let tab = $state('server');
	let newServiceName = $state<Record<string, string>>({});
	let pollTimer: ReturnType<typeof setTimeout> | null = null;

	const servers = $derived(uci.sections('pppoe', 'pppoe_server'));
	const relays = $derived(uci.sections('pppoe', 'pppoe_relay'));
	const networks = $derived(status?.networks ?? []);

	function opt(section: string, key: string, fallback = ''): string {
		const v = uci.get('pppoe', section, key);
		return typeof v === 'string' ? v : fallback;
	}

	function optList(section: string, key: string): string[] {
		const v = uci.get('pppoe', section, key);
		if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
		if (typeof v === 'string' && v.trim()) return [v.trim()];
		return [];
	}

	function optFlag(section: string, key: string, fallback = false): boolean {
		const v = uci.get('pppoe', section, key);
		if (v === undefined || v === null || v === '') return fallback;
		return v === '1' || v === 'true';
	}

	function setOpt(section: string, key: string, value: string | string[]): void {
		if (!canWriteUci) return;
		if (typeof value === 'string' && value === '') {
			uci.set('pppoe', section, key, undefined);
		} else {
			uci.set('pppoe', section, key, value);
		}
	}

	function setFlag(section: string, key: string, value: boolean): void {
		setOpt(section, key, value ? '1' : '0');
	}

	function toggleListItem(section: string, key: string, item: string, checked: boolean): void {
		const cur = optList(section, key);
		const next = checked
			? cur.includes(item)
				? cur
				: [...cur, item]
			: cur.filter((x) => x !== item);
		setOpt(section, key, next);
	}

	function addServiceName(secId: string): void {
		const val = (newServiceName[secId] ?? '').trim();
		if (!val) return;
		const cur = optList(secId, 'service_name');
		if (!cur.includes(val)) {
			setOpt(secId, 'service_name', [...cur, val]);
		}
		newServiceName = { ...newServiceName, [secId]: '' };
	}

	function removeServiceName(secId: string, item: string): void {
		setOpt(
			secId,
			'service_name',
			optList(secId, 'service_name').filter((x) => x !== item),
		);
	}

	function addServer(): void {
		if (!canWriteUci) return;
		uci.add('pppoe', 'pppoe_server', undefined, {
			enabled: '1',
			interface: networks[0] ?? 'lan',
			localip: '10.0.0.1',
			firstremoteip: '10.67.15.1',
			maxsessions: '64',
			optionsfile: '/etc/ppp/pppoe-server-options',
		});
	}

	function addRelay(): void {
		if (!canWriteUci) return;
		uci.add('pppoe', 'pppoe_relay', undefined, {
			enabled: '0',
			maxsessions: '5000',
			timeout: '600',
		});
	}

	function removeSection(secId: string): void {
		if (!canWriteUci) return;
		uci.remove('pppoe', secId);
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

	async function runAction(target: PppoeTarget, action: PppoeAction): Promise<void> {
		if (!canControl || busy) return;
		busy = `${target}:${action}`;
		error = null;
		try {
			await api.service(target, action);
			for (let i = 0; i < 40; i++) {
				await new Promise((r) => setTimeout(r, 400));
				status = await api.status();
				if (!status.job?.running) break;
			}
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			toasts.error(error);
		} finally {
			busy = null;
		}
	}

	onMount(async () => {
		try {
			await Promise.all([uci.load('pppoe'), refresh()]);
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
			<h1 class="text-2xl font-semibold">{t('app.pppoe.title')}</h1>
			<p class="mt-1 text-sm opacity-75">{t('app.pppoe.subtitle')}</p>
		</div>
		<div class="flex items-center gap-2">
			{#if status}
				<span
					class="badge {status.server.running ? 'badge-success' : 'badge-neutral'}"
					data-testid="pppoe-server-state"
				>
					{status.server.running
						? `${t('app.pppoe.state.running')} (${status.server.instances})`
						: t('app.pppoe.state.stopped')}
				</span>
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				aria-label={t('app.pppoe.action.refresh')}
				onclick={() => void refresh()}
				disabled={!!busy}
				data-testid="pppoe-refresh"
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

	{#if loading}
		<div class="flex justify-center py-12">
			<span class="loading loading-spinner loading-md"></span>
		</div>
	{:else if status && !status.server.installed}
		<div class="alert alert-warning text-sm" role="status">
			<span>{t('app.pppoe.notInstalled')}</span>
		</div>
	{:else}
		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm btn-primary gap-1"
				disabled={!canControl || !!busy || status?.server.running}
				onclick={() => void runAction('server', 'start')}
				data-testid="pppoe-start"
			>
				<Play class="h-4 w-4" />
				{t('app.pppoe.action.start')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.server.running}
				onclick={() => void runAction('server', 'stop')}
				data-testid="pppoe-stop"
			>
				<Square class="h-4 w-4" />
				{t('app.pppoe.action.stop')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy}
				onclick={() => void runAction('server', 'restart')}
				data-testid="pppoe-restart"
			>
				<RotateCw class="h-4 w-4" />
				{t('app.pppoe.action.restart')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.server.running}
				onclick={() => void runAction('server', 'reload')}
				data-testid="pppoe-reload"
			>
				<RefreshCw class="h-4 w-4" />
				{t('app.pppoe.action.reload')}
			</button>
			{#if status?.server.enabled}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('server', 'disable')}
					data-testid="pppoe-disable"
				>
					<Power class="h-4 w-4" />
					{t('app.pppoe.action.disable')}
				</button>
			{:else}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('server', 'enable')}
					data-testid="pppoe-enable"
				>
					<Power class="h-4 w-4" />
					{t('app.pppoe.action.enable')}
				</button>
			{/if}
		</div>

		<Tabs
			bind:active={tab}
			tabs={[
				{ id: 'server', label: t('app.pppoe.tab.server') },
				{ id: 'relay', label: t('app.pppoe.tab.relay') },
			]}
		>
			{#if tab === 'server'}
				<Section title={t('app.pppoe.server.title')}>
					{#if canWriteUci}
						<div class="mb-4 flex justify-end">
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								onclick={addServer}
								data-testid="pppoe-server-add"
							>
								<Plus class="h-4 w-4" />
								{t('app.pppoe.server.add')}
							</button>
						</div>
					{/if}

					{#if servers.length === 0}
						<p class="text-sm opacity-75">{t('app.pppoe.server.empty')}</p>
					{:else}
						<div class="space-y-4">
							{#each servers as sec, idx (sec['.name'])}
								{@const sid = sec['.name']}
								{@const enabled = optFlag(sid, 'enabled', true)}
								<div
									class="rounded-box border border-base-300 p-4"
									data-testid={`pppoe-server-card-${idx}`}
								>
									<div class="mb-3 flex items-center justify-between gap-2">
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="toggle toggle-sm"
												checked={enabled}
												disabled={!canWriteUci}
												onchange={(e) =>
													setFlag(
														sid,
														'enabled',
														e.currentTarget.checked,
													)}
												data-testid={`pppoe-server-enabled-${idx}`}
											/>
											<span class="font-semibold">
												{t('app.pppoe.server.instance')} #{idx + 1}
											</span>
										</label>
										{#if canWriteUci}
											<button
												type="button"
												class="btn btn-ghost btn-xs text-error"
												onclick={() => removeSection(sid)}
												data-testid={`pppoe-server-del-${idx}`}
											>
												<Trash2 class="h-3.5 w-3.5" />
												{t('app.pppoe.delete')}
											</button>
										{/if}
									</div>

									{#if enabled}
										<div class="grid gap-4 md:grid-cols-2">
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-if-${sid}`}
												>
													{t('app.pppoe.server.interface')}
												</label>
												<select
													id={`srv-if-${sid}`}
													class="select select-bordered select-sm w-full"
													value={opt(sid, 'interface')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															sid,
															'interface',
															e.currentTarget.value,
														)}
													data-testid={`pppoe-server-iface-${idx}`}
												>
													<option value=""
														>{t(
															'app.pppoe.server.selectInterface',
														)}</option
													>
													{#each networks as net (net)}
														<option value={net}>{net}</option>
													{/each}
												</select>
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-ac-${sid}`}
												>
													{t('app.pppoe.server.acName')}
												</label>
												<input
													id={`srv-ac-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'ac_name')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															sid,
															'ac_name',
															e.currentTarget.value,
														)}
													data-testid={`pppoe-server-ac-${idx}`}
												/>
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-lip-${sid}`}
												>
													{t('app.pppoe.server.localip')}
												</label>
												<input
													id={`srv-lip-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full font-mono"
													value={opt(sid, 'localip')}
													disabled={!canWriteUci}
													placeholder="10.0.0.1"
													oninput={(e) =>
														setOpt(
															sid,
															'localip',
															e.currentTarget.value,
														)}
													data-testid={`pppoe-server-localip-${idx}`}
												/>
												{#if validateIpv4(opt(sid, 'localip'))}
													<p class="mt-1 text-xs text-error">
														{t(validateIpv4(opt(sid, 'localip'))!)}
													</p>
												{/if}
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-rip-${sid}`}
												>
													{t('app.pppoe.server.firstremoteip')}
												</label>
												<input
													id={`srv-rip-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full font-mono"
													value={opt(sid, 'firstremoteip')}
													disabled={!canWriteUci}
													placeholder="10.67.15.1"
													oninput={(e) =>
														setOpt(
															sid,
															'firstremoteip',
															e.currentTarget.value,
														)}
													data-testid={`pppoe-server-remoteip-${idx}`}
												/>
												{#if validateIpv4(opt(sid, 'firstremoteip'))}
													<p class="mt-1 text-xs text-error">
														{t(
															validateIpv4(
																opt(sid, 'firstremoteip'),
															)!,
														)}
													</p>
												{/if}
											</div>

											<div class="md:col-span-2">
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-svc-${sid}`}
												>
													{t('app.pppoe.server.serviceName')}
												</label>
												<div class="mb-2 flex flex-wrap gap-2">
													{#each optList(sid, 'service_name') as item (item)}
														<span
															class="badge badge-outline gap-1 py-3 font-mono text-xs"
														>
															{item}
															{#if canWriteUci}
																<button
																	type="button"
																	class="btn btn-ghost btn-xs px-1"
																	aria-label={`Remove ${item}`}
																	onclick={() =>
																		removeServiceName(
																			sid,
																			item,
																		)}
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
															id={`srv-svc-${sid}`}
															type="text"
															class="input input-bordered input-sm w-full max-w-xs"
															value={newServiceName[sid] ?? ''}
															oninput={(e) =>
																(newServiceName = {
																	...newServiceName,
																	[sid]: e.currentTarget.value,
																})}
															data-testid={`pppoe-server-svc-input-${idx}`}
														/>
														<button
															type="button"
															class="btn btn-sm btn-outline"
															onclick={() => addServiceName(sid)}
															data-testid={`pppoe-server-svc-add-${idx}`}
														>
															{t('app.pppoe.server.serviceNameAdd')}
														</button>
													</div>
												{/if}
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-maxs-${sid}`}
												>
													{t('app.pppoe.server.maxsessions')}
												</label>
												<input
													id={`srv-maxs-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'maxsessions')}
													disabled={!canWriteUci}
													placeholder="64"
													oninput={(e) =>
														setOpt(
															sid,
															'maxsessions',
															e.currentTarget.value,
														)}
													data-testid={`pppoe-server-maxsessions-${idx}`}
												/>
												{#if validateRange(opt(sid, 'maxsessions'), 1, 65534)}
													<p class="mt-1 text-xs text-error">
														{t(
															validateRange(
																opt(sid, 'maxsessions'),
																1,
																65534,
															)!,
														)}
													</p>
												{/if}
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-maxp-${sid}`}
												>
													{t('app.pppoe.server.maxsessionsperpeer')}
												</label>
												<input
													id={`srv-maxp-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'maxsessionsperpeer')}
													disabled={!canWriteUci}
													placeholder="0"
													oninput={(e) =>
														setOpt(
															sid,
															'maxsessionsperpeer',
															e.currentTarget.value,
														)}
												/>
												{#if validateRange(opt(sid, 'maxsessionsperpeer'), 0, 65534)}
													<p class="mt-1 text-xs text-error">
														{t(
															validateRange(
																opt(sid, 'maxsessionsperpeer'),
																0,
																65534,
															)!,
														)}
													</p>
												{/if}
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-opt-${sid}`}
												>
													{t('app.pppoe.server.optionsfile')}
												</label>
												<input
													id={`srv-opt-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full font-mono"
													value={opt(sid, 'optionsfile')}
													disabled={!canWriteUci}
													placeholder="/etc/ppp/pppoe-server-options"
													oninput={(e) =>
														setOpt(
															sid,
															'optionsfile',
															e.currentTarget.value,
														)}
												/>
												{#if validatePath(opt(sid, 'optionsfile'))}
													<p class="mt-1 text-xs text-error">
														{t(validatePath(opt(sid, 'optionsfile'))!)}
													</p>
												{/if}
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-mss-${sid}`}
												>
													{t('app.pppoe.server.mss')}
												</label>
												<input
													id={`srv-mss-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'mss')}
													disabled={!canWriteUci}
													placeholder="1468"
													oninput={(e) =>
														setOpt(sid, 'mss', e.currentTarget.value)}
													data-testid={`pppoe-server-mss-${idx}`}
												/>
												{#if validateUInt(opt(sid, 'mss'))}
													<p class="mt-1 text-xs text-error">
														{t(validateUInt(opt(sid, 'mss'))!)}
													</p>
												{/if}
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-off-${sid}`}
												>
													{t('app.pppoe.server.offset')}
												</label>
												<input
													id={`srv-off-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'offset')}
													disabled={!canWriteUci}
													placeholder="0"
													oninput={(e) =>
														setOpt(
															sid,
															'offset',
															e.currentTarget.value,
														)}
												/>
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`srv-to-${sid}`}
												>
													{t('app.pppoe.server.timeout')}
												</label>
												<input
													id={`srv-to-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'timeout')}
													disabled={!canWriteUci}
													placeholder="60"
													oninput={(e) =>
														setOpt(
															sid,
															'timeout',
															e.currentTarget.value,
														)}
												/>
											</div>

											<div class="flex flex-wrap gap-4 md:col-span-2">
												<label
													class="inline-flex cursor-pointer items-center gap-2 text-sm"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-sm"
														checked={optFlag(
															sid,
															'randomsessions',
															true,
														)}
														disabled={!canWriteUci}
														onchange={(e) =>
															setFlag(
																sid,
																'randomsessions',
																e.currentTarget.checked,
															)}
													/>
													<span
														>{t(
															'app.pppoe.server.randomsessions',
														)}</span
													>
												</label>
												<label
													class="inline-flex cursor-pointer items-center gap-2 text-sm"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-sm"
														checked={optFlag(sid, 'unit', false)}
														disabled={!canWriteUci}
														onchange={(e) =>
															setFlag(
																sid,
																'unit',
																e.currentTarget.checked,
															)}
													/>
													<span>{t('app.pppoe.server.unit')}</span>
												</label>
												<label
													class="inline-flex cursor-pointer items-center gap-2 text-sm"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-sm"
														checked={optFlag(sid, 'sync', false)}
														disabled={!canWriteUci}
														onchange={(e) =>
															setFlag(
																sid,
																'sync',
																e.currentTarget.checked,
															)}
													/>
													<span>{t('app.pppoe.server.sync')}</span>
												</label>
												<label
													class="inline-flex cursor-pointer items-center gap-2 text-sm"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-sm"
														checked={optFlag(
															sid,
															'use_non_uci_config',
															false,
														)}
														disabled={!canWriteUci}
														onchange={(e) =>
															setFlag(
																sid,
																'use_non_uci_config',
																e.currentTarget.checked,
															)}
													/>
													<span>{t('app.pppoe.server.useNonUci')}</span>
												</label>
											</div>
										</div>
									{/if}
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{:else}
				<Section title={t('app.pppoe.relay.title')}>
					{#if status && !status.relay.installed}
						<div class="alert alert-info mb-4 text-sm" role="status">
							<span>{t('app.pppoe.relayNotInstalled')}</span>
						</div>
					{:else if status?.relay.installed}
						<div class="mb-4 flex flex-wrap gap-2">
							<button
								type="button"
								class="btn btn-sm btn-primary"
								disabled={!canControl || !!busy || status.relay.running}
								onclick={() => void runAction('relay', 'start')}
							>
								{t('app.pppoe.action.start')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-outline"
								disabled={!canControl || !!busy || !status.relay.running}
								onclick={() => void runAction('relay', 'stop')}
							>
								{t('app.pppoe.action.stop')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-outline"
								disabled={!canControl || !!busy}
								onclick={() => void runAction('relay', 'restart')}
							>
								{t('app.pppoe.action.restart')}
							</button>
						</div>
					{/if}

					{#if canWriteUci}
						<div class="mb-4 flex justify-end">
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								onclick={addRelay}
								data-testid="pppoe-relay-add"
							>
								<Plus class="h-4 w-4" />
								{t('app.pppoe.relay.add')}
							</button>
						</div>
					{/if}

					{#if relays.length === 0}
						<p class="text-sm opacity-75">{t('app.pppoe.relay.empty')}</p>
					{:else}
						<div class="space-y-4">
							{#each relays as sec, idx (sec['.name'])}
								{@const sid = sec['.name']}
								{@const enabled = optFlag(sid, 'enabled', false)}
								<div
									class="rounded-box border border-base-300 p-4"
									data-testid={`pppoe-relay-card-${idx}`}
								>
									<div class="mb-3 flex items-center justify-between gap-2">
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="toggle toggle-sm"
												checked={enabled}
												disabled={!canWriteUci}
												onchange={(e) =>
													setFlag(
														sid,
														'enabled',
														e.currentTarget.checked,
													)}
												data-testid={`pppoe-relay-enabled-${idx}`}
											/>
											<span class="font-semibold">
												{t('app.pppoe.relay.instance')} #{idx + 1}
											</span>
										</label>
										{#if canWriteUci}
											<button
												type="button"
												class="btn btn-ghost btn-xs text-error"
												onclick={() => removeSection(sid)}
											>
												<Trash2 class="h-3.5 w-3.5" />
												{t('app.pppoe.delete')}
											</button>
										{/if}
									</div>

									{#if enabled}
										<div class="grid gap-4 md:grid-cols-2">
											<div>
												<p class="mb-1 text-sm font-medium">
													{t('app.pppoe.relay.serverIfaces')}
												</p>
												<div class="flex flex-wrap gap-3">
													{#each networks as net (net)}
														<label
															class="inline-flex cursor-pointer items-center gap-1.5 text-sm"
														>
															<input
																type="checkbox"
																class="checkbox checkbox-xs"
																checked={optList(
																	sid,
																	'server_interface',
																).includes(net)}
																disabled={!canWriteUci}
																onchange={(e) =>
																	toggleListItem(
																		sid,
																		'server_interface',
																		net,
																		e.currentTarget.checked,
																	)}
															/>
															<span>{net}</span>
														</label>
													{/each}
												</div>
											</div>

											<div>
												<p class="mb-1 text-sm font-medium">
													{t('app.pppoe.relay.clientIfaces')}
												</p>
												<div class="flex flex-wrap gap-3">
													{#each networks as net (net)}
														<label
															class="inline-flex cursor-pointer items-center gap-1.5 text-sm"
														>
															<input
																type="checkbox"
																class="checkbox checkbox-xs"
																checked={optList(
																	sid,
																	'client_interface',
																).includes(net)}
																disabled={!canWriteUci}
																onchange={(e) =>
																	toggleListItem(
																		sid,
																		'client_interface',
																		net,
																		e.currentTarget.checked,
																	)}
															/>
															<span>{net}</span>
														</label>
													{/each}
												</div>
											</div>

											<div class="md:col-span-2">
												<p class="mb-1 text-sm font-medium">
													{t('app.pppoe.relay.bothIfaces')}
												</p>
												<div class="flex flex-wrap gap-3">
													{#each networks as net (net)}
														<label
															class="inline-flex cursor-pointer items-center gap-1.5 text-sm"
														>
															<input
																type="checkbox"
																class="checkbox checkbox-xs"
																checked={optList(
																	sid,
																	'both_interface',
																).includes(net)}
																disabled={!canWriteUci}
																onchange={(e) =>
																	toggleListItem(
																		sid,
																		'both_interface',
																		net,
																		e.currentTarget.checked,
																	)}
															/>
															<span>{net}</span>
														</label>
													{/each}
												</div>
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`rel-max-${sid}`}
												>
													{t('app.pppoe.relay.maxsessions')}
												</label>
												<input
													id={`rel-max-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'maxsessions')}
													disabled={!canWriteUci}
													placeholder="5000"
													oninput={(e) =>
														setOpt(
															sid,
															'maxsessions',
															e.currentTarget.value,
														)}
													data-testid={`pppoe-relay-maxsessions-${idx}`}
												/>
											</div>

											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`rel-to-${sid}`}
												>
													{t('app.pppoe.relay.timeout')}
												</label>
												<input
													id={`rel-to-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'timeout')}
													disabled={!canWriteUci}
													placeholder="600"
													oninput={(e) =>
														setOpt(
															sid,
															'timeout',
															e.currentTarget.value,
														)}
												/>
											</div>

											<div class="md:col-span-2">
												<label
													class="inline-flex cursor-pointer items-center gap-2 text-sm"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-sm"
														checked={optFlag(
															sid,
															'use_non_uci_config',
															false,
														)}
														disabled={!canWriteUci}
														onchange={(e) =>
															setFlag(
																sid,
																'use_non_uci_config',
																e.currentTarget.checked,
															)}
													/>
													<span>{t('app.pppoe.relay.useNonUci')}</span>
												</label>
											</div>
										</div>
									{/if}
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{/if}
		</Tabs>
	{/if}
</div>
