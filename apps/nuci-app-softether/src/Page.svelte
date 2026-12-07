<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section } from '@nuci/ui';
	import { Play, Plus, Power, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import {
		createNic,
		deleteNic,
		getStatus,
		runService,
		type ServiceAction,
		type SoftEtherStatus,
	} from './api';
	import { accountBadgeVariant, formatMac, validateNicName } from './softether';

	let { host }: { host: HostContext } = $props();

	let status = $state<SoftEtherStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let newNicName = $state('');
	let nicInputError = $state<'empty' | 'invalid' | null>(null);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const canControl = $derived(host.hasAccess('nuci-app-softether', 'write'));

	function badgeClass(variant: 'success' | 'warning' | 'neutral'): string {
		if (variant === 'success') return 'badge-success';
		if (variant === 'warning') return 'badge-warning';
		return 'badge-ghost';
	}

	function clearPoll() {
		if (pollTimer !== null) {
			clearTimeout(pollTimer);
			pollTimer = null;
		}
	}

	async function load(silent = false) {
		if (!silent) refreshing = true;
		try {
			const next = await getStatus(host);
			if (disposed) return;
			status = next;
			error = null;
			if (next.job?.running) {
				clearPoll();
				pollTimer = setTimeout(() => void load(true), 700);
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

	async function handleService(action: ServiceAction) {
		if (!canControl || busyAction) return;
		busyAction = action;
		error = null;
		notice = null;
		try {
			await runService(host, action);
			for (let i = 0; i < 6; i++) {
				await new Promise((r) => setTimeout(r, 700));
				await load(true);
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

	async function handleCreateNic(event: SubmitEvent) {
		event.preventDefault();
		if (!canControl || busyAction) return;
		const validation = validateNicName(newNicName);
		nicInputError = validation;
		if (validation) return;

		const name = newNicName.trim();
		busyAction = 'nic_create';
		error = null;
		notice = null;
		try {
			const res = await createNic(host, name);
			if (!res.ok) {
				error = res.error || t('app.softether.nicCreateFailed');
			} else {
				newNicName = '';
				notice = t('app.softether.nicCreated', { name });
				await load(true);
			}
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	async function handleDeleteNic(name: string) {
		if (!canControl || busyAction) return;
		busyAction = `nic_delete:${name}`;
		error = null;
		notice = null;
		try {
			const res = await deleteNic(host, name);
			if (!res.ok) {
				error = res.error || t('app.softether.nicDeleteFailed');
			} else {
				notice = t('app.softether.nicDeleted', { name });
				await load(true);
			}
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busyAction = null;
		}
	}

	onMount(() => {
		void load();
	});

	onDestroy(() => {
		disposed = true;
		clearPoll();
	});
</script>

<div class="space-y-6">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold">{t('app.softether.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.softether.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.softether.runningPid', { pid: String(status.pid ?? '') })}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.softether.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void load()}
				disabled={refreshing}
				data-testid="softether-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.softether.refresh')}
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
			<span>{t('app.softether.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">
			{t('app.softether.notInstalled')}
		</div>
	{:else if status}
		<Section title={t('app.softether.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running
							? t('app.softether.statusRunning')
							: t('app.softether.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled
							? t('app.softether.bootEnabled')
							: t('app.softether.bootDisabled')}
					</span>
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.softether.jobRunning')}</span>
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
								data-testid="softether-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.softether.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="softether-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.softether.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="softether-start"
							>
								<Play class="h-4 w-4" />
								{t('app.softether.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="softether-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled
								? t('app.softether.disableBoot')
								: t('app.softether.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm"
						>{t('app.softether.readOnlyNotice')}</span
					>
				{/if}
			</div>
		</Section>

		<Section title={t('app.softether.accountsTitle')}>
			{#if !status.running}
				<div class="py-4 text-sm">
					<p class="font-medium">{t('app.softether.daemonStoppedTitle')}</p>
					<p class="text-base-content/70 mt-1">{t('app.softether.daemonStoppedHint')}</p>
				</div>
			{:else if status.accounts.length === 0}
				<div class="py-4 text-sm">
					<p class="font-medium">{t('app.softether.noAccountsTitle')}</p>
					<p class="text-base-content/70 mt-1">{t('app.softether.noAccountsHint')}</p>
				</div>
			{:else}
				<div class="space-y-4" data-testid="softether-accounts">
					{#each status.accounts as account (account.name)}
						<div class="border-base-300 rounded-box border p-4">
							<div class="flex flex-wrap items-center justify-between gap-2">
								<h3 class="text-base font-semibold">{account.name}</h3>
								<span
									class="badge {badgeClass(accountBadgeVariant(account.status))}"
								>
									{account.status}
								</span>
							</div>
							<dl
								class="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3"
							>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.softether.colServer')}
									</dt>
									<dd class="font-mono break-all">{account.server}</dd>
								</div>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.softether.colHub')}
									</dt>
									<dd class="font-mono">{account.hub}</dd>
								</div>
								<div>
									<dt class="text-base-content/70 text-xs">
										{t('app.softether.colNic')}
									</dt>
									<dd class="font-mono">{account.nic}</dd>
								</div>
							</dl>
							{#if account.details.length > 0}
								<details class="mt-3">
									<summary class="cursor-pointer text-sm font-medium">
										{t('app.softether.sessionDetails', {
											count: String(account.details.length),
										})}
									</summary>
									<dl
										class="border-base-300 mt-2 grid grid-cols-1 gap-x-6 gap-y-1 border-t pt-2 text-xs sm:grid-cols-2"
									>
										{#each account.details as item (item.key)}
											<div class="flex justify-between gap-2">
												<dt class="text-base-content/70">{item.key}</dt>
												<dd class="text-right font-mono break-all">
													{item.value}
												</dd>
											</div>
										{/each}
									</dl>
								</details>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</Section>

		<Section title={t('app.softether.nicsTitle')}>
			{#if !status.running}
				<div class="py-4 text-sm">
					<p class="font-medium">{t('app.softether.daemonStoppedTitle')}</p>
					<p class="text-base-content/70 mt-1">{t('app.softether.nicsStoppedHint')}</p>
				</div>
			{:else}
				{#if status.nics.length === 0}
					<div class="py-4 text-sm">
						<p class="font-medium">{t('app.softether.noNicsTitle')}</p>
						<p class="text-base-content/70 mt-1">{t('app.softether.noNicsHint')}</p>
					</div>
				{:else}
					<div class="overflow-x-auto">
						<table class="table-sm table" data-testid="softether-nics-table">
							<thead>
								<tr>
									<th>{t('app.softether.nicName')}</th>
									<th>{t('app.softether.nicStatus')}</th>
									<th>{t('app.softether.nicMac')}</th>
									<th>{t('app.softether.nicVersion')}</th>
									{#if canControl}
										<th class="text-right">{t('app.softether.actions')}</th>
									{/if}
								</tr>
							</thead>
							<tbody>
								{#each status.nics as nic (nic.name)}
									<tr>
										<td class="font-mono font-medium">{nic.name}</td>
										<td>
											<span
												class="badge {nic.status.toLowerCase() === 'enabled'
													? 'badge-success'
													: 'badge-ghost'}"
											>
												{nic.status}
											</span>
										</td>
										<td class="font-mono text-xs">{formatMac(nic.mac)}</td>
										<td class="text-xs">{nic.version}</td>
										{#if canControl}
											<td class="text-right">
												<button
													type="button"
													class="btn btn-xs btn-error btn-outline"
													onclick={() => void handleDeleteNic(nic.name)}
													disabled={busyAction !== null}
													data-testid={`softether-nic-delete-${nic.name}`}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.softether.delete')}
												</button>
											</td>
										{/if}
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				{#if canControl}
					<form
						class="border-base-300 mt-4 flex flex-wrap items-end gap-3 border-t pt-4"
						onsubmit={handleCreateNic}
					>
						<div class="min-w-52 flex-1">
							<label for="softether-nic-name" class="mb-1 block text-sm font-medium">
								{t('app.softether.newNicLabel')}
							</label>
							<input
								id="softether-nic-name"
								type="text"
								class="input input-sm input-bordered w-full font-mono"
								bind:value={newNicName}
								placeholder="vpn0"
								maxlength="31"
								oninput={() => {
									nicInputError = null;
								}}
								data-testid="softether-nic-input"
							/>
							{#if nicInputError === 'empty'}
								<p class="text-error mt-1 text-xs">
									{t('app.softether.nicEmptyError')}
								</p>
							{:else if nicInputError === 'invalid'}
								<p class="text-error mt-1 text-xs">
									{t('app.softether.nicInvalidError')}
								</p>
							{/if}
						</div>
						<button
							type="submit"
							class="btn btn-sm btn-primary"
							disabled={busyAction !== null}
							data-testid="softether-nic-create"
						>
							<Plus class="h-4 w-4" />
							{t('app.softether.createNic')}
						</button>
					</form>
				{/if}
			{/if}
		</Section>
	{/if}
</div>
