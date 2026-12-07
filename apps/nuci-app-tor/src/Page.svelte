<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import { Play, Plus, Power, RefreshCw, RotateCw, Save, Square, Trash2 } from '@lucide/svelte';
	import { torApi, type TorAction, type TorStatus, type TorTarget } from './api';
	import { formatList, parseLinesOrCsv, validateHsName } from './tor';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(torApi(host));
	const canWriteTor = $derived(host.uci.canWrite('tor'));
	const canWriteHs = $derived(host.uci.canWrite('tor-hs'));
	const canControl = $derived(host.hasAccess('nuci-app-tor', 'write'));

	let status = $state<TorStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let activeTab = $state('hs');
	let newHsName = $state('');
	let hsNameError = $state<string | null>(null);
	let customDraft = $state('');
	let customLoaded = $state(false);
	let customSaving = $state(false);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const torConf = $derived(uci.getSection('tor', 'conf'));
	const hiddenServices = $derived(uci.sections('tor-hs', 'hidden-service'));
	const onionMap = $derived(
		new Map((status?.onion_services ?? []).map((s) => [s.name, s.hostname])),
	);

	const tabs = $derived([
		{ id: 'hs', label: t('app.tor.tabHs') },
		{ id: 'config', label: t('app.tor.tabConfig') },
	]);

	function addHiddenService(event: SubmitEvent) {
		event.preventDefault();
		if (!canWriteHs) return;
		const existing = hiddenServices.map((s) => s['.name']);
		const v = validateHsName(newHsName, existing);
		if (v === 'duplicate') {
			hsNameError = t('app.tor.nameDuplicate');
			return;
		}
		if (v) {
			hsNameError = t('app.tor.nameInvalid');
			return;
		}
		hsNameError = null;
		const name = newHsName.trim();
		uci.add('tor-hs', 'hidden-service', name);
		uci.set('tor-hs', name, 'Name', name);
		uci.set('tor-hs', name, 'Enabled', '1');
		uci.set('tor-hs', name, 'IPv4', '127.0.0.1');
		uci.set('tor-hs', name, 'PublicLocalPort', ['80']);
		newHsName = '';
	}

	function includeCustomInUci() {
		if (!canWriteTor) return;
		const cur = parseLinesOrCsv(formatList(torConf?.tail_include));
		if (!cur.includes('/etc/tor/torrc_custom')) {
			uci.set('tor', 'conf', 'tail_include', [...cur, '/etc/tor/torrc_custom']);
		}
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

	async function loadCustom() {
		try {
			const res = await api.getCustom();
			if (disposed) return;
			customDraft = res.content;
			customLoaded = true;
		} catch (err) {
			if (!disposed) error = err instanceof Error ? err.message : String(err);
		}
	}

	async function saveCustom() {
		if (!canControl || customSaving) return;
		customSaving = true;
		error = null;
		notice = null;
		try {
			const res = await api.writeCustom(customDraft);
			if (disposed) return;
			notice = t('app.tor.customSaved', { path: res.path, bytes: String(res.bytes) });
		} catch (err) {
			if (!disposed) error = err instanceof Error ? err.message : String(err);
		} finally {
			if (!disposed) customSaving = false;
		}
	}

	async function handleService(action: TorAction, target: TorTarget = 'tor') {
		if (!canControl || busyAction) return;
		busyAction = `${target}:${action}`;
		error = null;
		notice = null;
		try {
			await api.service(action, target);
			for (let i = 0; i < 8; i++) {
				await new Promise((r) => setTimeout(r, 700));
				await loadStatus(true);
				if (status?.job?.running) continue;
				if (target === 'tor' && action === 'start' && status?.running) break;
				if (target === 'tor' && action === 'stop' && !status?.running) break;
				if (target !== 'tor' || (action !== 'start' && action !== 'stop')) break;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	$effect(() => {
		if (activeTab === 'config' && !customLoaded) {
			void loadCustom();
		}
	});

	onMount(async () => {
		try {
			await Promise.all([uci.load('tor'), uci.load('tor-hs')]);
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
			<h1 class="text-2xl font-bold">{t('app.tor.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.tor.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.tor.runningPid', { pid: String(status.pid ?? '') })}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.tor.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="tor-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.tor.refresh')}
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
			<span>{t('app.tor.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">{t('app.tor.notInstalled')}</div>
	{:else if status}
		<Section title={t('app.tor.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running ? t('app.tor.statusRunning') : t('app.tor.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled ? t('app.tor.bootEnabled') : t('app.tor.bootDisabled')}
					</span>
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.tor.jobRunning')}</span>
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
								data-testid="tor-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.tor.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="tor-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.tor.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="tor-start"
							>
								<Play class="h-4 w-4" />
								{t('app.tor.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-outline"
							onclick={() => void handleService('restart', 'tor-hs')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="tor-sync-hs"
						>
							<RefreshCw class="h-4 w-4" />
							{t('app.tor.syncHs')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="tor-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled ? t('app.tor.disableBoot') : t('app.tor.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm">{t('app.tor.readOnlyNotice')}</span>
				{/if}
			</div>
		</Section>

		<Tabs {tabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'hs'}
					<Section title={t('app.tor.hsTitle')}>
						{#if hiddenServices.length === 0}
							<p class="text-base-content/70 mb-4 text-sm">{t('app.tor.noHs')}</p>
						{:else}
							<div class="space-y-4">
								{#each hiddenServices as hs (hs['.name'])}
									{@const hsName = String(hs.Name ?? hs['.name'])}
									{@const onion = onionMap.get(hsName) ?? ''}
									<div class="border-base-300 rounded-box border p-4">
										<div
											class="mb-3 flex flex-wrap items-center justify-between gap-2"
										>
											<div class="flex items-center gap-3">
												<h3 class="font-mono font-semibold">{hsName}</h3>
												<label
													class="inline-flex cursor-pointer items-center gap-1.5 text-xs"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-xs"
														checked={String(hs.Enabled ?? '0') === '1'}
														disabled={!canWriteHs}
														onchange={(e) => {
															uci.set(
																'tor-hs',
																hs['.name'],
																'Enabled',
																e.currentTarget.checked ? '1' : '0',
															);
															if (!hs.Name)
																uci.set(
																	'tor-hs',
																	hs['.name'],
																	'Name',
																	hs['.name'],
																);
														}}
														data-testid={`tor-hs-enable-${hs['.name']}`}
													/>
													<span>{t('app.tor.enabled')}</span>
												</label>
											</div>
											{#if canWriteHs}
												<button
													type="button"
													class="btn btn-xs btn-error btn-outline"
													onclick={() =>
														uci.remove('tor-hs', hs['.name'])}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.tor.remove')}
												</button>
											{/if}
										</div>
										<p class="text-base-content/70 mb-3 text-xs">
											{t('app.tor.onionAddress')}:
											<span
												class="font-mono font-medium"
												data-testid={`tor-onion-${hs['.name']}`}
											>
												{onion || t('app.tor.notGenerated')}
											</span>
										</p>
										<div class="grid grid-cols-1 gap-3 md:grid-cols-2">
											<div>
												<label
													for={`hs-desc-${hs['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.tor.description')}
												</label>
												<input
													id={`hs-desc-${hs['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full"
													value={String(hs.Description ?? '')}
													disabled={!canWriteHs}
													oninput={(e) =>
														uci.set(
															'tor-hs',
															hs['.name'],
															'Description',
															e.currentTarget.value.trim() ||
																undefined,
														)}
												/>
											</div>
											<div>
												<label
													for={`hs-ip-${hs['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.tor.destination')}
												</label>
												<input
													id={`hs-ip-${hs['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(hs.IPv4 ?? '127.0.0.1')}
													disabled={!canWriteHs}
													oninput={(e) =>
														uci.set(
															'tor-hs',
															hs['.name'],
															'IPv4',
															e.currentTarget.value.trim() ||
																undefined,
														)}
												/>
											</div>
											<div>
												<label
													for={`hs-ports-${hs['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.tor.ports')}
												</label>
												<input
													id={`hs-ports-${hs['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={formatList(hs.PublicLocalPort)}
													disabled={!canWriteHs}
													oninput={(e) => {
														const list = parseLinesOrCsv(
															e.currentTarget.value,
														);
														uci.set(
															'tor-hs',
															hs['.name'],
															'PublicLocalPort',
															list.length > 0 ? list : undefined,
														);
													}}
												/>
											</div>
											<div>
												<label
													for={`hs-hook-${hs['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.tor.hookScript')}
												</label>
												<input
													id={`hs-hook-${hs['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(hs.HookScript ?? '')}
													disabled={!canWriteHs}
													oninput={(e) =>
														uci.set(
															'tor-hs',
															hs['.name'],
															'HookScript',
															e.currentTarget.value.trim() ||
																undefined,
														)}
												/>
											</div>
										</div>
									</div>
								{/each}
							</div>
						{/if}

						{#if canWriteHs}
							<form
								class="border-base-300 mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
								onsubmit={addHiddenService}
							>
								<div class="min-w-52 flex-1">
									<label for="tor-new-hs" class="mb-1 block text-sm font-medium">
										{t('app.tor.newHsName')}
									</label>
									<input
										id="tor-new-hs"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={newHsName}
										placeholder="nuci_web"
										oninput={() => {
											hsNameError = null;
										}}
										data-testid="tor-new-hs-input"
									/>
									{#if hsNameError}
										<p class="text-error mt-1 text-xs">{hsNameError}</p>
									{/if}
								</div>
								<button
									type="submit"
									class="btn btn-sm btn-primary"
									data-testid="tor-add-hs"
								>
									<Plus class="h-4 w-4" />
									{t('app.tor.addHs')}
								</button>
							</form>
						{/if}
					</Section>
				{:else}
					<div class="space-y-6">
						<Section title={t('app.tor.confTitle')}>
							<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
								<div>
									<label for="tor-def" class="mb-1 block text-sm font-medium">
										{t('app.tor.defaultConf')}
									</label>
									<input
										id="tor-def"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(torConf?.default ?? '/etc/tor/torrc')}
										disabled={!canWriteTor}
										oninput={(e) =>
											uci.set(
												'tor',
												'conf',
												'default',
												e.currentTarget.value.trim() || undefined,
											)}
									/>
								</div>
								<div>
									<label for="tor-gen" class="mb-1 block text-sm font-medium">
										{t('app.tor.generatedConf')}
									</label>
									<input
										id="tor-gen"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={String(torConf?.generated ?? '/tmp/torrc')}
										disabled={!canWriteTor}
										oninput={(e) =>
											uci.set(
												'tor',
												'conf',
												'generated',
												e.currentTarget.value.trim() || undefined,
											)}
									/>
								</div>
								<div class="md:col-span-2">
									<label for="tor-tail" class="mb-1 block text-sm font-medium">
										{t('app.tor.tailInclude')}
									</label>
									<input
										id="tor-tail"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={formatList(torConf?.tail_include)}
										disabled={!canWriteTor}
										oninput={(e) => {
											const list = parseLinesOrCsv(e.currentTarget.value);
											uci.set(
												'tor',
												'conf',
												'tail_include',
												list.length > 0 ? list : undefined,
											);
										}}
										data-testid="tor-tail-include"
									/>
								</div>
							</div>
							{#if canWriteTor}
								<button
									type="button"
									class="btn btn-xs btn-outline mt-3"
									onclick={includeCustomInUci}
									data-testid="tor-include-custom"
								>
									<Plus class="h-3.5 w-3.5" />
									{t('app.tor.includeCustom')}
								</button>
							{/if}
						</Section>

						<Section title={t('app.tor.customTitle')}>
							<label
								for="tor-custom-editor"
								class="mb-1 block font-mono text-xs font-medium"
							>
								/etc/tor/torrc_custom
							</label>
							<textarea
								id="tor-custom-editor"
								class="textarea textarea-bordered w-full font-mono text-xs"
								rows="10"
								spellcheck="false"
								readonly={!canControl}
								bind:value={customDraft}
								data-testid="tor-custom-editor"></textarea>
							{#if canControl}
								<div class="mt-3 flex justify-end">
									<button
										type="button"
										class="btn btn-sm btn-primary"
										onclick={() => void saveCustom()}
										disabled={customSaving}
										data-testid="tor-custom-save"
									>
										<Save class="h-4 w-4" />
										{t('app.tor.saveCustom')}
									</button>
								</div>
							{/if}
						</Section>
					</div>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
