<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import { Play, Plus, Power, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { strongswanApi, type StrongSwanAction, type StrongSwanStatus } from './api';
	import {
		AEAD_ALGS,
		algLabel,
		DH_GROUPS,
		ENCRYPTION_ALGS,
		formatCsvList,
		HASH_ALGS,
		isAeadAlg,
		parseCsvList,
		PRF_ALGS,
		validateSectionName,
	} from './algorithms';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(strongswanApi(host));
	const canWriteUci = $derived(host.uci.canWrite('ipsec'));
	const canControl = $derived(host.hasAccess('nuci-app-strongswan-swanctl', 'write'));

	let status = $state<StrongSwanStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let activeTab = $state('status');

	let newRemoteName = $state('');
	let newTunnelName = $state('');
	let newProposalName = $state('');
	let nameError = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const generalSections = $derived(uci.sections('ipsec', 'ipsec'));
	const generalSec = $derived(generalSections[0] ?? null);
	const remotes = $derived(uci.sections('ipsec', 'remote'));
	const tunnels = $derived(uci.sections('ipsec', 'tunnel'));
	const proposals = $derived(uci.sections('ipsec', 'crypto_proposal'));
	const allNames = $derived([
		...remotes.map((s) => s['.name']),
		...tunnels.map((s) => s['.name']),
		...proposals.map((s) => s['.name']),
	]);

	const tabs = $derived([
		{ id: 'status', label: t('app.strongswan.tabStatus') },
		{ id: 'general', label: t('app.strongswan.tabGeneral') },
		{ id: 'remotes', label: t('app.strongswan.tabRemotes') },
		{ id: 'tunnels', label: t('app.strongswan.tabTunnels') },
		{ id: 'proposals', label: t('app.strongswan.tabProposals') },
	]);

	function setOpt(sec: string, key: string, val: string) {
		if (!canWriteUci) return;
		const trimmed = val.trim();
		uci.set('ipsec', sec, key, trimmed === '' ? undefined : trimmed);
	}

	function setList(sec: string, key: string, raw: string) {
		if (!canWriteUci) return;
		const items = parseCsvList(raw);
		uci.set('ipsec', sec, key, items.length > 0 ? items : undefined);
	}

	function setFlag(sec: string, key: string, checked: boolean) {
		if (!canWriteUci) return;
		uci.set('ipsec', sec, key, checked ? '1' : '0');
	}

	function initGeneral() {
		if (!canWriteUci || generalSec) return;
		const id = uci.add('ipsec', 'ipsec');
		uci.set('ipsec', id, 'debug', '0');
	}

	function addNamed(kind: 'remote' | 'tunnel' | 'crypto_proposal', raw: string) {
		if (!canWriteUci) return;
		const err = validateSectionName(raw, allNames);
		if (err === 'duplicate') {
			nameError = t('app.strongswan.nameDuplicate');
			return;
		}
		if (err) {
			nameError = t('app.strongswan.nameInvalid');
			return;
		}
		nameError = null;
		const name = raw.trim();
		uci.add('ipsec', kind, name);
		if (kind === 'remote') {
			uci.set('ipsec', name, 'enabled', '1');
			uci.set('ipsec', name, 'authentication_method', 'psk');
			uci.set('ipsec', name, 'keyexchange', 'ikev2');
			uci.set('ipsec', name, 'mobike', '1');
			newRemoteName = '';
		} else if (kind === 'tunnel') {
			uci.set('ipsec', name, 'mode', 'start');
			uci.set('ipsec', name, 'startaction', 'trap');
			newTunnelName = '';
		} else {
			uci.set('ipsec', name, 'is_esp', '0');
			uci.set('ipsec', name, 'encryption_algorithm', 'aes256gcm128');
			uci.set('ipsec', name, 'dh_group', 'modp3072');
			uci.set('ipsec', name, 'prf_algorithm', 'prfsha512');
			newProposalName = '';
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

	async function handleService(action: StrongSwanAction) {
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
			await uci.load('ipsec');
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
			<h1 class="text-2xl font-bold">{t('app.strongswan.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.strongswan.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status?.version?.version}
				<span class="badge badge-outline font-mono">v{status.version.version}</span>
			{/if}
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.strongswan.runningPid', { pid: String(status.pid ?? '') })}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.strongswan.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="strongswan-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.strongswan.refresh')}
			</button>
		</div>
	</div>

	{#if error}
		<div role="alert" class="alert alert-error text-sm">{error}</div>
	{/if}

	{#if loading && !status}
		<div class="flex items-center gap-3 py-8 text-sm">
			<span class="loading loading-spinner loading-md"></span>
			<span>{t('app.strongswan.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">
			{t('app.strongswan.notInstalled')}
		</div>
	{:else if status}
		<Section title={t('app.strongswan.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running
							? t('app.strongswan.statusRunning')
							: t('app.strongswan.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled
							? t('app.strongswan.bootEnabled')
							: t('app.strongswan.bootDisabled')}
					</span>
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.strongswan.jobRunning')}</span>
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
								data-testid="strongswan-reload"
							>
								<RefreshCw class="h-4 w-4" />
								{t('app.strongswan.reload')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-outline"
								onclick={() => void handleService('restart')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="strongswan-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.strongswan.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="strongswan-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.strongswan.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="strongswan-start"
							>
								<Play class="h-4 w-4" />
								{t('app.strongswan.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="strongswan-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled
								? t('app.strongswan.disableBoot')
								: t('app.strongswan.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm"
						>{t('app.strongswan.readOnlyNotice')}</span
					>
				{/if}
			</div>
		</Section>

		<Tabs {tabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'status'}
					<div class="space-y-6">
						<Section title={t('app.strongswan.statsTitle')}>
							{#if !status?.running}
								<p class="text-base-content/70 text-sm">
									{t('app.strongswan.daemonStoppedHint')}
								</p>
							{:else if (status?.swanmon_errors ?? []).length > 0}
								<div role="alert" class="alert alert-warning text-sm">
									{status?.swanmon_errors.join('; ')}
								</div>
							{:else}
								<dl
									class="grid grid-cols-2 gap-4 text-sm md:grid-cols-5"
									data-testid="strongswan-stats"
								>
									<div>
										<dt class="text-base-content/70 text-xs">
											{t('app.strongswan.daemon')}
										</dt>
										<dd class="font-mono font-medium">
											{status?.version?.daemon ?? '—'}
										</dd>
									</div>
									<div>
										<dt class="text-base-content/70 text-xs">
											{t('app.strongswan.version')}
										</dt>
										<dd class="font-mono font-medium">
											{status?.version?.version ?? '—'}
										</dd>
									</div>
									<div>
										<dt class="text-base-content/70 text-xs">
											{t('app.strongswan.uptime')}
										</dt>
										<dd class="font-mono font-medium">
											{status?.stats?.uptime_running ?? '—'}
										</dd>
									</div>
									<div>
										<dt class="text-base-content/70 text-xs">
											{t('app.strongswan.activeIke')}
										</dt>
										<dd class="font-mono font-medium">
											{status?.stats?.ikesas_total ?? 0}
										</dd>
									</div>
									<div>
										<dt class="text-base-content/70 text-xs">
											{t('app.strongswan.halfOpenIke')}
										</dt>
										<dd class="font-mono font-medium">
											{status?.stats?.ikesas_half_open ?? 0}
										</dd>
									</div>
								</dl>
							{/if}
						</Section>

						<Section title={t('app.strongswan.sasTitle')}>
							{#if !status?.running}
								<p class="text-base-content/70 text-sm">
									{t('app.strongswan.daemonStoppedHint')}
								</p>
							{:else if (status?.sas ?? []).length === 0}
								<p
									class="text-base-content/70 text-sm"
									data-testid="strongswan-no-sas"
								>
									{t('app.strongswan.noSas')}
								</p>
							{:else}
								<div class="space-y-3" data-testid="strongswan-sas">
									{#each status?.sas ?? [] as sa (sa.name)}
										<div class="border-base-300 rounded-box border p-4">
											<div
												class="flex flex-wrap items-center justify-between gap-2"
											>
												<span class="font-mono font-semibold"
													>{sa.name}</span
												>
												<span class="badge badge-success">{sa.state}</span>
											</div>
											<p class="text-base-content/70 mt-1 font-mono text-xs">
												{t('app.strongswan.saRemote')}: {sa.remote_host} · IKEv{sa.version}
											</p>
											{#if sa.children.length > 0}
												<details class="mt-2">
													<summary
														class="cursor-pointer text-xs font-medium"
													>
														{t('app.strongswan.childSas', {
															count: String(sa.children.length),
														})}
													</summary>
													<div class="mt-2 space-y-2 text-xs">
														{#each sa.children as ch (ch.name)}
															<div
																class="border-base-300 rounded border p-2 font-mono"
															>
																{ch.name} ({ch.protocol}/{ch.mode}, {ch.state})
																· {ch.local_ts.join(', ')} ↔ {ch.remote_ts.join(
																	', ',
																)} · {ch.encr_alg}
																{ch.encr_keysize}
															</div>
														{/each}
													</div>
												</details>
											{/if}
										</div>
									{/each}
								</div>
							{/if}
						</Section>
					</div>
				{:else if tab === 'general'}
					<Section title={t('app.strongswan.generalTitle')}>
						{#if !generalSec}
							<p class="text-base-content/70 mb-3 text-sm">
								{t('app.strongswan.noGeneral')}
							</p>
							{#if canWriteUci}
								<button
									type="button"
									class="btn btn-sm btn-primary"
									onclick={initGeneral}
									data-testid="strongswan-init-general"
								>
									<Plus class="h-4 w-4" />
									{t('app.strongswan.initGeneral')}
								</button>
							{/if}
						{:else}
							<div class="grid grid-cols-1 gap-4 md:grid-cols-3">
								<div>
									<label for="ss-zones" class="mb-1 block text-sm font-medium">
										{t('app.strongswan.zones')}
									</label>
									<input
										id="ss-zones"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={formatCsvList(generalSec.zone)}
										placeholder="lan"
										disabled={!canWriteUci}
										oninput={(e) =>
											setList(
												generalSec['.name'],
												'zone',
												e.currentTarget.value,
											)}
										data-testid="strongswan-zones"
									/>
								</div>
								<div>
									<label for="ss-listen" class="mb-1 block text-sm font-medium">
										{t('app.strongswan.listen')}
									</label>
									<input
										id="ss-listen"
										type="text"
										class="input input-sm input-bordered w-full font-mono"
										value={formatCsvList(generalSec.listen)}
										placeholder="wan"
										disabled={!canWriteUci}
										oninput={(e) =>
											setList(
												generalSec['.name'],
												'listen',
												e.currentTarget.value,
											)}
									/>
								</div>
								<div>
									<label for="ss-debug" class="mb-1 block text-sm font-medium">
										{t('app.strongswan.debugLevel')}
									</label>
									<select
										id="ss-debug"
										class="select select-sm select-bordered w-full"
										value={String(generalSec.debug ?? '0')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setOpt(
												generalSec['.name'],
												'debug',
												e.currentTarget.value,
											)}
										data-testid="strongswan-debug"
									>
										{#each ['0', '1', '2', '3', '4'] as lvl (lvl)}
											<option value={lvl}>{lvl}</option>
										{/each}
									</select>
								</div>
							</div>
						{/if}
					</Section>
				{:else if tab === 'remotes'}
					<Section title={t('app.strongswan.remotesTitle')}>
						{#if remotes.length === 0}
							<p class="text-base-content/70 mb-4 text-sm">
								{t('app.strongswan.noRemotes')}
							</p>
						{:else}
							<div class="space-y-4">
								{#each remotes as r (r['.name'])}
									<div class="border-base-300 rounded-box border p-4">
										<div class="mb-3 flex items-center justify-between gap-2">
											<div class="flex items-center gap-3">
												<h3 class="font-mono font-semibold">
													{r['.name']}
												</h3>
												<label
													class="inline-flex cursor-pointer items-center gap-1.5 text-xs"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-xs"
														checked={String(r.enabled ?? '0') === '1'}
														disabled={!canWriteUci}
														onchange={(e) =>
															setFlag(
																r['.name'],
																'enabled',
																e.currentTarget.checked,
															)}
													/>
													<span>{t('app.strongswan.enabled')}</span>
												</label>
											</div>
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-xs btn-error btn-outline"
													onclick={() => uci.remove('ipsec', r['.name'])}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.strongswan.remove')}
												</button>
											{/if}
										</div>
										<div class="grid grid-cols-1 gap-3 md:grid-cols-3">
											<div>
												<label
													for={`r-gw-${r['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.gateway')}
												</label>
												<input
													id={`r-gw-${r['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(r.gateway ?? '')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															r['.name'],
															'gateway',
															e.currentTarget.value,
														)}
													data-testid={`remote-gateway-${r['.name']}`}
												/>
											</div>
											<div>
												<label
													for={`r-auth-${r['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.authMethod')}
												</label>
												<select
													id={`r-auth-${r['.name']}`}
													class="select select-sm select-bordered w-full"
													value={String(r.authentication_method ?? 'psk')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															r['.name'],
															'authentication_method',
															e.currentTarget.value,
														)}
												>
													<option value="psk"
														>{t('app.strongswan.authPsk')}</option
													>
													<option value="pubkey"
														>{t('app.strongswan.authPubkey')}</option
													>
												</select>
											</div>
											<div>
												<label
													for={`r-prop-${r['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.ikeProposals')}
												</label>
												<input
													id={`r-prop-${r['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={formatCsvList(r.crypto_proposal)}
													disabled={!canWriteUci}
													oninput={(e) =>
														setList(
															r['.name'],
															'crypto_proposal',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`r-tun-${r['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.tunnelsRef')}
												</label>
												<input
													id={`r-tun-${r['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={formatCsvList(r.tunnel)}
													disabled={!canWriteUci}
													oninput={(e) =>
														setList(
															r['.name'],
															'tunnel',
															e.currentTarget.value,
														)}
												/>
											</div>
											{#if String(r.authentication_method ?? 'psk') === 'psk'}
												<div>
													<label
														for={`r-psk-${r['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.strongswan.psk')}
													</label>
													<input
														id={`r-psk-${r['.name']}`}
														type="password"
														class="input input-sm input-bordered w-full font-mono"
														value={String(r.pre_shared_key ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																r['.name'],
																'pre_shared_key',
																e.currentTarget.value,
															)}
													/>
												</div>
											{:else}
												<div>
													<label
														for={`r-cert-${r['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.strongswan.localCert')}
													</label>
													<input
														id={`r-cert-${r['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(r.local_cert ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																r['.name'],
																'local_cert',
																e.currentTarget.value,
															)}
													/>
												</div>
											{/if}
											<div>
												<label
													for={`r-lid-${r['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.localId')}
												</label>
												<input
													id={`r-lid-${r['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(r.local_identifier ?? '')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															r['.name'],
															'local_identifier',
															e.currentTarget.value,
														)}
												/>
											</div>
										</div>
										<details class="mt-3">
											<summary class="cursor-pointer text-xs font-medium">
												{t('app.strongswan.advanced')}
											</summary>
											<div class="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
												<div>
													<label
														for={`r-rid-${r['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.strongswan.remoteId')}
													</label>
													<input
														id={`r-rid-${r['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(r.remote_identifier ?? '')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																r['.name'],
																'remote_identifier',
																e.currentTarget.value,
															)}
													/>
												</div>
												<div>
													<label
														for={`r-ke-${r['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.strongswan.keyexchange')}
													</label>
													<select
														id={`r-ke-${r['.name']}`}
														class="select select-sm select-bordered w-full"
														value={String(r.keyexchange ?? 'ikev2')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																r['.name'],
																'keyexchange',
																e.currentTarget.value,
															)}
													>
														<option value="ikev2">IKEv2</option>
														<option value="ikev1">IKEv1</option>
														<option value="ike">IKEv1/IKEv2</option>
													</select>
												</div>
												<div>
													<label
														for={`r-dpd-${r['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.strongswan.dpddelay')}
													</label>
													<input
														id={`r-dpd-${r['.name']}`}
														type="text"
														class="input input-sm input-bordered w-full font-mono"
														value={String(r.dpddelay ?? '')}
														placeholder="30s"
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																r['.name'],
																'dpddelay',
																e.currentTarget.value,
															)}
													/>
												</div>
											</div>
										</details>
									</div>
								{/each}
							</div>
						{/if}

						{#if canWriteUci}
							<form
								class="border-base-300 mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
								onsubmit={(e) => {
									e.preventDefault();
									addNamed('remote', newRemoteName);
								}}
							>
								<div class="min-w-52 flex-1">
									<label
										for="ss-new-remote"
										class="mb-1 block text-sm font-medium"
									>
										{t('app.strongswan.newRemoteId')}
									</label>
									<input
										id="ss-new-remote"
										type="text"
										maxlength="15"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={newRemoteName}
										placeholder="hq_gw"
										data-testid="strongswan-new-remote"
									/>
								</div>
								<button
									type="submit"
									class="btn btn-sm btn-primary"
									data-testid="strongswan-add-remote"
								>
									<Plus class="h-4 w-4" />
									{t('app.strongswan.addRemote')}
								</button>
							</form>
							{#if nameError}
								<p class="text-error mt-1 text-xs">{nameError}</p>
							{/if}
						{/if}
					</Section>
				{:else if tab === 'tunnels'}
					<Section title={t('app.strongswan.tunnelsTitle')}>
						{#if tunnels.length === 0}
							<p class="text-base-content/70 mb-4 text-sm">
								{t('app.strongswan.noTunnels')}
							</p>
						{:else}
							<div class="space-y-4">
								{#each tunnels as tun (tun['.name'])}
									<div class="border-base-300 rounded-box border p-4">
										<div class="mb-3 flex items-center justify-between gap-2">
											<h3 class="font-mono font-semibold">{tun['.name']}</h3>
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-xs btn-error btn-outline"
													onclick={() =>
														uci.remove('ipsec', tun['.name'])}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.strongswan.remove')}
												</button>
											{/if}
										</div>
										<div class="grid grid-cols-1 gap-3 md:grid-cols-3">
											<div>
												<label
													for={`t-ls-${tun['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.localSubnets')}
												</label>
												<input
													id={`t-ls-${tun['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={formatCsvList(tun.local_subnet)}
													placeholder="192.168.1.0/24"
													disabled={!canWriteUci}
													oninput={(e) =>
														setList(
															tun['.name'],
															'local_subnet',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`t-rs-${tun['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.remoteSubnets')}
												</label>
												<input
													id={`t-rs-${tun['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={formatCsvList(tun.remote_subnet)}
													placeholder="10.0.0.0/24"
													disabled={!canWriteUci}
													oninput={(e) =>
														setList(
															tun['.name'],
															'remote_subnet',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`t-cp-${tun['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.espProposals')}
												</label>
												<input
													id={`t-cp-${tun['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={formatCsvList(tun.crypto_proposal)}
													disabled={!canWriteUci}
													oninput={(e) =>
														setList(
															tun['.name'],
															'crypto_proposal',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													for={`t-sa-${tun['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.startAction')}
												</label>
												<select
													id={`t-sa-${tun['.name']}`}
													class="select select-sm select-bordered w-full"
													value={String(tun.startaction ?? 'trap')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															tun['.name'],
															'startaction',
															e.currentTarget.value,
														)}
												>
													<option value="none">none</option>
													<option value="trap">trap</option>
													<option value="start">start</option>
												</select>
											</div>
											<div>
												<label
													for={`t-ca-${tun['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.closeAction')}
												</label>
												<select
													id={`t-ca-${tun['.name']}`}
													class="select select-sm select-bordered w-full"
													value={String(tun.closeaction ?? '')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															tun['.name'],
															'closeaction',
															e.currentTarget.value,
														)}
												>
													<option value="">default</option>
													<option value="none">none</option>
													<option value="trap">trap</option>
													<option value="start">start</option>
												</select>
											</div>
											<div>
												<label
													for={`t-lt-${tun['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.lifetime')}
												</label>
												<input
													id={`t-lt-${tun['.name']}`}
													type="text"
													class="input input-sm input-bordered w-full font-mono"
													value={String(tun.lifetime ?? '')}
													placeholder="1h"
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															tun['.name'],
															'lifetime',
															e.currentTarget.value,
														)}
												/>
											</div>
										</div>
									</div>
								{/each}
							</div>
						{/if}

						{#if canWriteUci}
							<form
								class="border-base-300 mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
								onsubmit={(e) => {
									e.preventDefault();
									addNamed('tunnel', newTunnelName);
								}}
							>
								<div class="min-w-52 flex-1">
									<label
										for="ss-new-tunnel"
										class="mb-1 block text-sm font-medium"
									>
										{t('app.strongswan.newTunnelId')}
									</label>
									<input
										id="ss-new-tunnel"
										type="text"
										maxlength="15"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={newTunnelName}
										placeholder="lan_net"
										data-testid="strongswan-new-tunnel"
									/>
								</div>
								<button
									type="submit"
									class="btn btn-sm btn-primary"
									data-testid="strongswan-add-tunnel"
								>
									<Plus class="h-4 w-4" />
									{t('app.strongswan.addTunnel')}
								</button>
							</form>
							{#if nameError}
								<p class="text-error mt-1 text-xs">{nameError}</p>
							{/if}
						{/if}
					</Section>
				{:else}
					<Section title={t('app.strongswan.proposalsTitle')}>
						<p class="text-base-content/70 mb-4 text-sm">
							{t('app.strongswan.proposalsHint')}
						</p>
						{#if proposals.length === 0}
							<p class="text-base-content/70 mb-4 text-sm">
								{t('app.strongswan.noProposals')}
							</p>
						{:else}
							<div class="space-y-4">
								{#each proposals as p (p['.name'])}
									{@const enc = String(p.encryption_algorithm ?? 'aes256gcm128')}
									{@const isEsp = String(p.is_esp ?? '0') === '1'}
									<div class="border-base-300 rounded-box border p-4">
										<div class="mb-3 flex items-center justify-between gap-2">
											<div class="flex items-center gap-3">
												<h3 class="font-mono font-semibold">
													{p['.name']}
												</h3>
												<label
													class="inline-flex cursor-pointer items-center gap-1.5 text-xs"
												>
													<input
														type="checkbox"
														class="checkbox checkbox-xs"
														checked={isEsp}
														disabled={!canWriteUci}
														onchange={(e) =>
															setFlag(
																p['.name'],
																'is_esp',
																e.currentTarget.checked,
															)}
													/>
													<span>{t('app.strongswan.isEsp')}</span>
												</label>
											</div>
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-xs btn-error btn-outline"
													onclick={() => uci.remove('ipsec', p['.name'])}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.strongswan.remove')}
												</button>
											{/if}
										</div>
										<div class="grid grid-cols-1 gap-3 md:grid-cols-4">
											<div>
												<label
													for={`p-enc-${p['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.encrAlg')}
												</label>
												<select
													id={`p-enc-${p['.name']}`}
													class="select select-sm select-bordered w-full font-mono"
													value={enc}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															p['.name'],
															'encryption_algorithm',
															e.currentTarget.value,
														)}
												>
													{#each [...AEAD_ALGS, ...ENCRYPTION_ALGS] as alg (alg)}
														<option value={alg}>{algLabel(alg)}</option>
													{/each}
												</select>
											</div>
											{#if !isAeadAlg(enc)}
												<div>
													<label
														for={`p-hash-${p['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.strongswan.hashAlg')}
													</label>
													<select
														id={`p-hash-${p['.name']}`}
														class="select select-sm select-bordered w-full font-mono"
														value={String(p.hash_algorithm ?? 'sha512')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																p['.name'],
																'hash_algorithm',
																e.currentTarget.value,
															)}
													>
														{#each HASH_ALGS as alg (alg)}
															<option value={alg}
																>{algLabel(alg)}</option
															>
														{/each}
													</select>
												</div>
											{/if}
											<div>
												<label
													for={`p-dh-${p['.name']}`}
													class="mb-1 block text-xs font-medium"
												>
													{t('app.strongswan.dhGroup')}
												</label>
												<select
													id={`p-dh-${p['.name']}`}
													class="select select-sm select-bordered w-full font-mono"
													value={String(p.dh_group ?? 'modp3072')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															p['.name'],
															'dh_group',
															e.currentTarget.value,
														)}
												>
													{#each DH_GROUPS as dh (dh)}
														<option value={dh}>{algLabel(dh)}</option>
													{/each}
												</select>
											</div>
											{#if !isEsp}
												<div>
													<label
														for={`p-prf-${p['.name']}`}
														class="mb-1 block text-xs font-medium"
													>
														{t('app.strongswan.prfAlg')}
													</label>
													<select
														id={`p-prf-${p['.name']}`}
														class="select select-sm select-bordered w-full font-mono"
														value={String(p.prf_algorithm ?? '')}
														disabled={!canWriteUci}
														onchange={(e) =>
															setOpt(
																p['.name'],
																'prf_algorithm',
																e.currentTarget.value,
															)}
													>
														<option value="">auto</option>
														{#each PRF_ALGS as prf (prf)}
															<option value={prf}
																>{algLabel(prf)}</option
															>
														{/each}
													</select>
												</div>
											{/if}
										</div>
									</div>
								{/each}
							</div>
						{/if}

						{#if canWriteUci}
							<form
								class="border-base-300 mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
								onsubmit={(e) => {
									e.preventDefault();
									addNamed('crypto_proposal', newProposalName);
								}}
							>
								<div class="min-w-52 flex-1">
									<label for="ss-new-prop" class="mb-1 block text-sm font-medium">
										{t('app.strongswan.newProposalId')}
									</label>
									<input
										id="ss-new-prop"
										type="text"
										maxlength="15"
										class="input input-sm input-bordered w-full font-mono"
										bind:value={newProposalName}
										placeholder="ike_modern"
										data-testid="strongswan-new-proposal"
									/>
								</div>
								<button
									type="submit"
									class="btn btn-sm btn-primary"
									data-testid="strongswan-add-proposal"
								>
									<Plus class="h-4 w-4" />
									{t('app.strongswan.addProposal')}
								</button>
							</form>
							{#if nameError}
								<p class="text-error mt-1 text-xs">{nameError}</p>
							{/if}
						{/if}
					</Section>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
