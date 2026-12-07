<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, Plus, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, toasts } from '@nuci/ui';
	import { getStatus, runService, type WatchcatAction, type WatchcatStatus } from './api';
	import { flagOpt, listStr, splitTokens, strOpt, validDuration } from './watchcat';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('watchcat'));
	const canControl = $derived(host.hasAccess('nuci-app-watchcat', 'write'));

	let status = $state<WatchcatStatus | null>(null);
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const rules = $derived(uci.sections('watchcat', 'watchcat'));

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
			const [st] = await Promise.all([getStatus(host), uci.load('watchcat')]);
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

	async function triggerService(action: WatchcatAction): Promise<void> {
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
			error = t('app.watchcat.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOpt(section: string, key: string, value: string): void {
		if (!canWriteUci) return;
		const trimmed = value.trim();
		uci.set('watchcat', section, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(section: string, key: string, value: boolean): void {
		if (!canWriteUci) return;
		uci.set('watchcat', section, key, value ? '1' : '0');
	}

	function setList(section: string, key: string, text: string): void {
		if (!canWriteUci) return;
		const items = splitTokens(text);
		uci.set('watchcat', section, key, items.length === 0 ? undefined : items);
	}

	function addRule(): void {
		if (!canWriteUci) return;
		const sec = uci.add('watchcat', 'watchcat');
		uci.set('watchcat', sec, 'mode', 'ping_reboot');
		uci.set('watchcat', sec, 'period', '6h');
		uci.set('watchcat', sec, 'pinghosts', ['8.8.8.8', '1.1.1.1']);
		uci.set('watchcat', sec, 'pingperiod', '30s');
		uci.set('watchcat', sec, 'pingsize', 'standard');
		uci.set('watchcat', sec, 'addressfamily', 'any');
		uci.set('watchcat', sec, 'forcedelay', '1m');
	}

	function removeRule(section: string): void {
		if (!canWriteUci) return;
		uci.remove('watchcat', section);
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
			<h1 class="text-2xl font-semibold">{t('app.watchcat.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.watchcat.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="watchcat-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.watchcat.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">
			{t('app.watchcat.not_installed')}
		</div>
	{/if}

	{#if status}
		<Section title={t('app.watchcat.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="watchcat-state"
					>
						{status.running ? t('app.watchcat.running') : t('app.watchcat.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.watchcat.boot_enabled')
							: t('app.watchcat.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.watchcat.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.watchcat.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="watchcat-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.watchcat.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="watchcat-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.watchcat.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="watchcat-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.watchcat.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="watchcat-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.watchcat.disable_boot')
							: t('app.watchcat.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Section title={t('app.watchcat.rules')}>
		{#snippet actions()}
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				data-testid="watchcat-add"
				disabled={!canWriteUci}
				onclick={addRule}
			>
				<Plus class="h-3.5 w-3.5" />
				{t('app.watchcat.add_rule')}
			</button>
		{/snippet}

		{#if rules.length === 0}
			<p class="text-sm text-base-content/70">{t('app.watchcat.no_rules')}</p>
		{:else}
			<div class="space-y-6">
				{#each rules as rule, idx (rule['.name'])}
					{@const secId = rule['.name']}
					{@const mode = strOpt(rule, 'mode', 'ping_reboot')}
					{@const period = strOpt(rule, 'period', '6h')}
					{@const pingperiod = strOpt(rule, 'pingperiod')}
					{@const isPingMode = mode !== 'periodic_reboot'}
					{@const isRebootMode = mode === 'ping_reboot' || mode === 'periodic_reboot'}
					<div class="rounded-box border border-base-300 bg-base-100 p-4 space-y-4">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h3 class="font-semibold text-base">
								{t('app.watchcat.rule_n', { n: String(idx + 1) })}
							</h3>
							<button
								type="button"
								class="btn btn-xs btn-ghost text-error gap-1"
								data-testid={`watchcat-remove-${idx}`}
								disabled={!canWriteUci}
								onclick={() => removeRule(secId)}
							>
								<Trash2 class="h-3.5 w-3.5" />
								{t('app.watchcat.remove')}
							</button>
						</div>

						<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`wc-mode-${idx}`}
								>
									{t('app.watchcat.mode')}
								</label>
								<select
									id={`wc-mode-${idx}`}
									class="select select-bordered select-sm w-full"
									data-testid={`watchcat-mode-${idx}`}
									disabled={!canWriteUci}
									value={mode}
									onchange={(e) => setOpt(secId, 'mode', e.currentTarget.value)}
								>
									<option value="ping_reboot"
										>{t('app.watchcat.mode_ping_reboot')}</option
									>
									<option value="periodic_reboot"
										>{t('app.watchcat.mode_periodic_reboot')}</option
									>
									<option value="restart_iface"
										>{t('app.watchcat.mode_restart_iface')}</option
									>
									<option value="run_script"
										>{t('app.watchcat.mode_run_script')}</option
									>
								</select>
							</div>

							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`wc-period-${idx}`}
								>
									{t('app.watchcat.period')}
								</label>
								<input
									id={`wc-period-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid={`watchcat-period-${idx}`}
									disabled={!canWriteUci}
									placeholder="6h"
									value={period}
									oninput={(e) => setOpt(secId, 'period', e.currentTarget.value)}
								/>
								{#if !validDuration(period)}
									<p class="mt-1 text-xs text-error">
										{t('app.watchcat.invalid_duration')}
									</p>
								{/if}
							</div>

							{#if isRebootMode}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`wc-force-${idx}`}
									>
										{t('app.watchcat.forcedelay')}
									</label>
									<input
										id={`wc-force-${idx}`}
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="1m"
										value={strOpt(rule, 'forcedelay', '1m')}
										oninput={(e) =>
											setOpt(secId, 'forcedelay', e.currentTarget.value)}
									/>
								</div>
							{/if}

							{#if isPingMode}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`wc-hosts-${idx}`}
									>
										{t('app.watchcat.pinghosts')}
									</label>
									<input
										id={`wc-hosts-${idx}`}
										type="text"
										class="input input-bordered input-sm w-full"
										data-testid={`watchcat-hosts-${idx}`}
										disabled={!canWriteUci}
										placeholder="8.8.8.8 1.1.1.1"
										value={listStr(rule, 'pinghosts')}
										oninput={(e) =>
											setList(secId, 'pinghosts', e.currentTarget.value)}
									/>
								</div>

								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`wc-pperiod-${idx}`}
									>
										{t('app.watchcat.pingperiod')}
									</label>
									<input
										id={`wc-pperiod-${idx}`}
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="30s"
										value={pingperiod}
										oninput={(e) =>
											setOpt(secId, 'pingperiod', e.currentTarget.value)}
									/>
									{#if !validDuration(pingperiod)}
										<p class="mt-1 text-xs text-error">
											{t('app.watchcat.invalid_duration')}
										</p>
									{/if}
								</div>

								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`wc-af-${idx}`}
									>
										{t('app.watchcat.addressfamily')}
									</label>
									<select
										id={`wc-af-${idx}`}
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(rule, 'addressfamily', 'any')}
										onchange={(e) =>
											setOpt(secId, 'addressfamily', e.currentTarget.value)}
									>
										<option value="any">{t('app.watchcat.af_any')}</option>
										<option value="ipv4">ipv4</option>
										<option value="ipv6">ipv6</option>
									</select>
								</div>

								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`wc-psize-${idx}`}
									>
										{t('app.watchcat.pingsize')}
									</label>
									<select
										id={`wc-psize-${idx}`}
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(rule, 'pingsize', 'standard')}
										onchange={(e) =>
											setOpt(secId, 'pingsize', e.currentTarget.value)}
									>
										<option value="small">{t('app.watchcat.size_small')}</option
										>
										<option value="windows"
											>{t('app.watchcat.size_windows')}</option
										>
										<option value="standard"
											>{t('app.watchcat.size_standard')}</option
										>
										<option value="big">{t('app.watchcat.size_big')}</option>
										<option value="huge">{t('app.watchcat.size_huge')}</option>
										<option value="jumbo">{t('app.watchcat.size_jumbo')}</option
										>
									</select>
								</div>

								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`wc-iface-${idx}`}
									>
										{t('app.watchcat.interface')}
									</label>
									<input
										id={`wc-iface-${idx}`}
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="wan"
										value={strOpt(rule, 'interface')}
										oninput={(e) =>
											setOpt(secId, 'interface', e.currentTarget.value)}
									/>
								</div>
							{/if}

							{#if mode === 'run_script'}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`wc-script-${idx}`}
									>
										{t('app.watchcat.script')}
									</label>
									<input
										id={`wc-script-${idx}`}
										type="text"
										class="input input-bordered input-sm w-full"
										data-testid={`watchcat-script-${idx}`}
										disabled={!canWriteUci}
										placeholder="/etc/watchcat.user.sh"
										value={strOpt(rule, 'script')}
										oninput={(e) =>
											setOpt(secId, 'script', e.currentTarget.value)}
									/>
								</div>
							{/if}

							{#if mode === 'restart_iface'}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`wc-mm-${idx}`}
									>
										{t('app.watchcat.mmifacename')}
									</label>
									<input
										id={`wc-mm-${idx}`}
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(rule, 'mmifacename')}
										oninput={(e) =>
											setOpt(secId, 'mmifacename', e.currentTarget.value)}
									/>
								</div>
								<div class="flex items-end pb-1">
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											disabled={!canWriteUci}
											checked={flagOpt(rule, 'unlockbands', false)}
											onchange={(e) =>
												setFlag(
													secId,
													'unlockbands',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.watchcat.unlockbands')}</span>
									</label>
								</div>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Section>
</div>
