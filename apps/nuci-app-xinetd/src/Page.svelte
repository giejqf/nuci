<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, Plus, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, toasts } from '@nuci/ui';
	import { getStatus, runService, type XinetdAction, type XinetdStatus } from './api';
	import {
		isServiceEnabled,
		listArr,
		LOG_ON_FAILURE,
		LOG_ON_SUCCESS,
		splitTokens,
		strOpt,
		validPort,
		validServiceName,
	} from './xinetd';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('xinetd'));
	const canControl = $derived(host.hasAccess('nuci-app-xinetd', 'write'));

	let status = $state<XinetdStatus | null>(null);
	let newName = $state('');
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const services = $derived(uci.sections('xinetd', 'service'));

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
			const [st] = await Promise.all([getStatus(host), uci.load('xinetd')]);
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

	async function triggerService(action: XinetdAction): Promise<void> {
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
			error = t('app.xinetd.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOpt(section: string, key: string, value: string): void {
		if (!canWriteUci) return;
		const trimmed = value.trim();
		uci.set('xinetd', section, key, trimmed === '' ? undefined : trimmed);
	}

	function setList(section: string, key: string, text: string): void {
		if (!canWriteUci) return;
		const items = splitTokens(text);
		uci.set('xinetd', section, key, items.length === 0 ? undefined : items);
	}

	function toggleLogItem(section: string, key: string, current: string[], item: string): void {
		if (!canWriteUci) return;
		const next = current.includes(item)
			? current.filter((x) => x !== item)
			: [...current, item];
		uci.set('xinetd', section, key, next.length === 0 ? undefined : next);
	}

	function addService(): void {
		if (!canWriteUci) return;
		const name = newName.trim();
		if (!validServiceName(name)) return;
		const sec = uci.add('xinetd', 'service');
		uci.set('xinetd', sec, 'name', name);
		uci.set('xinetd', sec, 'disable', 'no');
		uci.set('xinetd', sec, 'type', 'UNLISTED');
		uci.set('xinetd', sec, 'protocol', 'tcp');
		uci.set('xinetd', sec, 'socket_type', 'stream');
		uci.set('xinetd', sec, 'wait', 'no');
		uci.set('xinetd', sec, 'user', 'root');
		newName = '';
	}

	function removeService(section: string): void {
		if (!canWriteUci) return;
		uci.remove('xinetd', section);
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
			<h1 class="text-2xl font-semibold">{t('app.xinetd.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.xinetd.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="xinetd-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.xinetd.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">{t('app.xinetd.not_installed')}</div>
	{/if}

	{#if status}
		<Section title={t('app.xinetd.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="xinetd-state"
					>
						{status.running ? t('app.xinetd.running') : t('app.xinetd.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.xinetd.boot_enabled')
							: t('app.xinetd.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.xinetd.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.xinetd.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="xinetd-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.xinetd.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="xinetd-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.xinetd.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="xinetd-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.xinetd.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="xinetd-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.xinetd.disable_boot')
							: t('app.xinetd.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Section title={t('app.xinetd.services')}>
		<div class="mb-4 flex flex-wrap items-end gap-2">
			<div>
				<label class="mb-1 block text-sm font-medium" for="xi-new-name">
					{t('app.xinetd.new_name')}
				</label>
				<input
					id="xi-new-name"
					type="text"
					class="input input-bordered input-sm w-56"
					data-testid="xinetd-new-name"
					disabled={!canWriteUci}
					placeholder="checkmk_agent"
					bind:value={newName}
				/>
			</div>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				data-testid="xinetd-add-service"
				disabled={!canWriteUci || !validServiceName(newName)}
				onclick={addService}
			>
				<Plus class="h-3.5 w-3.5" />
				{t('app.xinetd.add_service')}
			</button>
		</div>

		{#if services.length === 0}
			<p class="text-sm text-base-content/70">{t('app.xinetd.no_services')}</p>
		{:else}
			<div class="space-y-6">
				{#each services as srv, idx (srv['.name'])}
					{@const secId = srv['.name']}
					{@const svcType = strOpt(srv, 'type', 'UNLISTED')}
					{@const port = strOpt(srv, 'port')}
					{@const logSucc = listArr(srv, 'log_on_success')}
					{@const logFail = listArr(srv, 'log_on_failure')}
					<div class="rounded-box border border-base-300 bg-base-100 p-4 space-y-4">
						<div class="flex flex-wrap items-center justify-between gap-2">
							<h3 class="font-semibold font-mono text-sm">
								{strOpt(srv, 'name', secId)}
							</h3>
							<button
								type="button"
								class="btn btn-xs btn-ghost text-error gap-1"
								data-testid={`xinetd-remove-${idx}`}
								disabled={!canWriteUci}
								onclick={() => removeService(secId)}
							>
								<Trash2 class="h-3.5 w-3.5" />
								{t('app.xinetd.remove')}
							</button>
						</div>

						<div class="flex flex-wrap gap-6">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid={`xinetd-enabled-${idx}`}
									disabled={!canWriteUci}
									checked={isServiceEnabled(srv)}
									onchange={(e) =>
										setOpt(
											secId,
											'disable',
											e.currentTarget.checked ? 'no' : 'yes',
										)}
								/>
								<span>{t('app.xinetd.enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={strOpt(srv, 'flags') === 'IPv6'}
									onchange={(e) =>
										setOpt(
											secId,
											'flags',
											e.currentTarget.checked ? 'IPv6' : 'IPv4',
										)}
								/>
								<span>{t('app.xinetd.ipv6')}</span>
							</label>
						</div>

						<div class="grid gap-3 md:grid-cols-3">
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-name-${idx}`}
								>
									{t('app.xinetd.name')}
								</label>
								<input
									id={`xi-name-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid={`xinetd-name-${idx}`}
									disabled={!canWriteUci}
									value={strOpt(srv, 'name', secId)}
									oninput={(e) => setOpt(secId, 'name', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-type-${idx}`}
								>
									{t('app.xinetd.type')}
								</label>
								<select
									id={`xi-type-${idx}`}
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={svcType}
									onchange={(e) => setOpt(secId, 'type', e.currentTarget.value)}
								>
									<option value="UNLISTED">UNLISTED</option>
									<option value="INTERNAL">INTERNAL</option>
								</select>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-bind-${idx}`}
								>
									{t('app.xinetd.bind')}
								</label>
								<input
									id={`xi-bind-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid={`xinetd-bind-${idx}`}
									disabled={!canWriteUci}
									placeholder="127.0.0.1"
									value={strOpt(srv, 'bind')}
									oninput={(e) => setOpt(secId, 'bind', e.currentTarget.value)}
								/>
							</div>
							{#if svcType === 'INTERNAL'}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`xi-id-${idx}`}
									>
										{t('app.xinetd.id')}
									</label>
									<input
										id={`xi-id-${idx}`}
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="daytime-stream"
										value={strOpt(srv, 'id')}
										oninput={(e) => setOpt(secId, 'id', e.currentTarget.value)}
									/>
								</div>
							{:else}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for={`xi-port-${idx}`}
									>
										{t('app.xinetd.port')}
									</label>
									<input
										id={`xi-port-${idx}`}
										type="text"
										class="input input-bordered input-sm w-full"
										data-testid={`xinetd-port-${idx}`}
										disabled={!canWriteUci}
										placeholder="6556"
										value={port}
										oninput={(e) =>
											setOpt(secId, 'port', e.currentTarget.value)}
									/>
									{#if !validPort(port)}
										<p class="mt-1 text-xs text-error">
											{t('app.xinetd.invalid_port')}
										</p>
									{/if}
								</div>
							{/if}
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-proto-${idx}`}
								>
									{t('app.xinetd.protocol')}
								</label>
								<select
									id={`xi-proto-${idx}`}
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(srv, 'protocol', 'tcp')}
									onchange={(e) =>
										setOpt(secId, 'protocol', e.currentTarget.value)}
								>
									<option value="tcp">TCP</option>
									<option value="udp">UDP</option>
								</select>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-sock-${idx}`}
								>
									{t('app.xinetd.socket_type')}
								</label>
								<select
									id={`xi-sock-${idx}`}
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(srv, 'socket_type', 'stream')}
									onchange={(e) =>
										setOpt(secId, 'socket_type', e.currentTarget.value)}
								>
									<option value="stream">stream</option>
									<option value="dgram">dgram</option>
									<option value="raw">raw</option>
									<option value="seqpacket">seqpacket</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for={`xi-srv-${idx}`}>
									{t('app.xinetd.server')}
								</label>
								<input
									id={`xi-srv-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid={`xinetd-server-${idx}`}
									disabled={!canWriteUci}
									placeholder="/usr/bin/check_mk_agent"
									value={strOpt(srv, 'server')}
									oninput={(e) => setOpt(secId, 'server', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-args-${idx}`}
								>
									{t('app.xinetd.server_args')}
								</label>
								<input
									id={`xi-args-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid={`xinetd-args-${idx}`}
									disabled={!canWriteUci}
									value={strOpt(srv, 'server_args')}
									oninput={(e) =>
										setOpt(secId, 'server_args', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-redir-${idx}`}
								>
									{t('app.xinetd.redirect')}
								</label>
								<input
									id={`xi-redir-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="127.0.0.1:8080"
									value={strOpt(srv, 'redirect')}
									oninput={(e) =>
										setOpt(secId, 'redirect', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-user-${idx}`}
								>
									{t('app.xinetd.user')}
								</label>
								<input
									id={`xi-user-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="root"
									value={strOpt(srv, 'user', 'root')}
									oninput={(e) => setOpt(secId, 'user', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-wait-${idx}`}
								>
									{t('app.xinetd.wait')}
								</label>
								<select
									id={`xi-wait-${idx}`}
									class="select select-bordered select-sm w-full"
									disabled={!canWriteUci}
									value={strOpt(srv, 'wait', 'no')}
									onchange={(e) => setOpt(secId, 'wait', e.currentTarget.value)}
								>
									<option value="no">{t('app.xinetd.wait_no')}</option>
									<option value="yes">{t('app.xinetd.wait_yes')}</option>
								</select>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-only-${idx}`}
								>
									{t('app.xinetd.only_from')}
								</label>
								<input
									id={`xi-only-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="127.0.0.1"
									value={listArr(srv, 'only_from').join(' ')}
									oninput={(e) =>
										setList(secId, 'only_from', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-noacc-${idx}`}
								>
									{t('app.xinetd.no_access')}
								</label>
								<input
									id={`xi-noacc-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									value={listArr(srv, 'no_access').join(' ')}
									oninput={(e) =>
										setList(secId, 'no_access', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for={`xi-inst-${idx}`}
								>
									{t('app.xinetd.instances')}
								</label>
								<input
									id={`xi-inst-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="UNLIMITED"
									value={strOpt(srv, 'instances')}
									oninput={(e) =>
										setOpt(secId, 'instances', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for={`xi-cps-${idx}`}>
									{t('app.xinetd.cps')}
								</label>
								<input
									id={`xi-cps-${idx}`}
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="50 10"
									value={strOpt(srv, 'cps')}
									oninput={(e) => setOpt(secId, 'cps', e.currentTarget.value)}
								/>
							</div>
						</div>

						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<p class="mb-1 text-xs font-medium">
									{t('app.xinetd.log_on_success')}
								</p>
								<div class="flex flex-wrap gap-3">
									{#each LOG_ON_SUCCESS as flag (flag)}
										<label
											class="inline-flex cursor-pointer items-center gap-1 text-xs font-mono"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-xs"
												disabled={!canWriteUci}
												checked={logSucc.includes(flag)}
												onchange={() =>
													toggleLogItem(
														secId,
														'log_on_success',
														logSucc,
														flag,
													)}
											/>
											<span>{flag}</span>
										</label>
									{/each}
								</div>
							</div>
							<div>
								<p class="mb-1 text-xs font-medium">
									{t('app.xinetd.log_on_failure')}
								</p>
								<div class="flex flex-wrap gap-3">
									{#each LOG_ON_FAILURE as flag (flag)}
										<label
											class="inline-flex cursor-pointer items-center gap-1 text-xs font-mono"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-xs"
												disabled={!canWriteUci}
												checked={logFail.includes(flag)}
												onchange={() =>
													toggleLogItem(
														secId,
														'log_on_failure',
														logFail,
														flag,
													)}
											/>
											<span>{flag}</span>
										</label>
									{/each}
								</div>
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Section>
</div>
