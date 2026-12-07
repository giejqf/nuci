<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, Plus, RefreshCw, RotateCw, ShieldCheck, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import {
		generateCert,
		getCertStatus,
		getStatus,
		runService,
		type WeechatAction,
		type WeechatCertInfo,
		type WeechatStatus,
	} from './api';
	import {
		DEFAULT_CERT_PATH,
		flagOpt,
		isManagedCertPath,
		strOpt,
		validPort,
		validSectionName,
	} from './weechat';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('weechat'));
	const canControl = $derived(host.hasAccess('nuci-app-weechat', 'write'));

	let activeTab = $state('relay');
	let status = $state<WeechatStatus | null>(null);
	let certInfo = $state<WeechatCertInfo | null>(null);
	let certCn = $state(
		typeof window !== 'undefined'
			? window.location.hostname.replace(/^\[(.*)\]$/, '$1')
			: 'OpenWrt',
	);
	let certSan = $state(
		typeof window !== 'undefined'
			? window.location.hostname.replace(/^\[(.*)\]$/, '$1')
			: 'OpenWrt',
	);
	let certNotice = $state<string | null>(null);
	let generatingCert = $state(false);
	let newServerName = $state('');
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const mainSec = $derived(uci.sections('weechat', 'weechat')[0] ?? null);
	const mainId = $derived(mainSec?.['.name'] ?? 'weechat');
	const servers = $derived(uci.sections('weechat', 'server'));

	const tabs = $derived([
		{ id: 'relay', label: t('app.weechat.tab_relay') },
		{ id: 'servers', label: t('app.weechat.tab_servers') },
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
			const [st] = await Promise.all([getStatus(host), uci.load('weechat')]);
			status = st;
			const certPath = strOpt(mainSec ?? undefined, 'relay_cert_key') || DEFAULT_CERT_PATH;
			certInfo = await getCertStatus(host, certPath);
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

	async function triggerService(action: WeechatAction): Promise<void> {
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
			error = t('app.weechat.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	async function handleGenerateCert(): Promise<void> {
		if (!canControl) return;
		generatingCert = true;
		certNotice = null;
		error = null;
		const path = strOpt(mainSec ?? undefined, 'relay_cert_key').trim() || DEFAULT_CERT_PATH;
		try {
			const res = await generateCert(host, certCn.trim() || 'OpenWrt', certSan.trim(), path);
			if (!res.ok) {
				error = t('app.weechat.error_cert', { error: res.error ?? 'error' });
			} else {
				if (res.cert) certInfo = res.cert;
				certNotice = t('app.weechat.cert_generated', { path: res.path ?? path });
			}
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			error = t('app.weechat.error_cert', { error: msg });
		} finally {
			generatingCert = false;
		}
	}

	function setOpt(section: string, key: string, value: string): void {
		if (!canWriteUci) return;
		const trimmed = value.trim();
		uci.set('weechat', section, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(section: string, key: string, value: boolean): void {
		if (!canWriteUci) return;
		uci.set('weechat', section, key, value ? '1' : '0');
	}

	function addServer(): void {
		if (!canWriteUci) return;
		const name = newServerName.trim();
		if (!validSectionName(name) || servers.some((s) => s['.name'] === name)) return;
		uci.add('weechat', 'server', name);
		uci.set('weechat', name, 'enabled', '0');
		uci.set('weechat', name, 'address', 'irc.libera.chat');
		uci.set('weechat', name, 'port', '6697');
		uci.set('weechat', name, 'ssl', '1');
		uci.set('weechat', name, 'ipv6', 'auto');
		uci.set('weechat', name, 'autoconnect', '1');
		uci.set('weechat', name, 'auth_method', 'none');
		newServerName = '';
	}

	function removeServer(section: string): void {
		if (!canWriteUci) return;
		uci.remove('weechat', section);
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
			<h1 class="text-2xl font-semibold">{t('app.weechat.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.weechat.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="weechat-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.weechat.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">
			{t('app.weechat.not_installed')}
		</div>
	{/if}

	{#if status}
		<Section title={t('app.weechat.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="weechat-state"
					>
						{status.running ? t('app.weechat.running') : t('app.weechat.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.weechat.boot_enabled')
							: t('app.weechat.boot_disabled')}
					</span>
					{#if status.version}
						<span
							class="badge badge-ghost font-mono text-xs"
							data-testid="weechat-version"
						>
							{t('app.weechat.version', { version: status.version })}
						</span>
					{/if}
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.weechat.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.weechat.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="weechat-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.weechat.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="weechat-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.weechat.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="weechat-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.weechat.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="weechat-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.weechat.disable_boot')
							: t('app.weechat.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Tabs {tabs} bind:active={activeTab}>
		{#snippet children(tab)}
			{#if tab === 'relay' && mainSec}
				{@const relayPort = strOpt(mainSec, 'relay_port', '9000')}
				{@const certPath = strOpt(mainSec, 'relay_cert_key')}
				<div class="space-y-6">
					<Section title={t('app.weechat.sec_relay')}>
						<div class="flex flex-wrap gap-6 mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid="weechat-enabled"
									disabled={!canWriteUci}
									checked={flagOpt(mainSec, 'enabled', false)}
									onchange={(e) =>
										setFlag(mainId, 'enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.weechat.enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid="weechat-relay-enabled"
									disabled={!canWriteUci}
									checked={flagOpt(mainSec, 'relay_enabled', false)}
									onchange={(e) =>
										setFlag(mainId, 'relay_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.weechat.relay_enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid="weechat-relay-tls"
									disabled={!canWriteUci}
									checked={flagOpt(mainSec, 'relay_tls', false)}
									onchange={(e) =>
										setFlag(mainId, 'relay_tls', e.currentTarget.checked)}
								/>
								<span>{t('app.weechat.relay_tls')}</span>
							</label>
						</div>

						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="wc-raddr">
									{t('app.weechat.relay_address')}
								</label>
								<input
									id="wc-raddr"
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid="weechat-relay-address"
									disabled={!canWriteUci}
									value={strOpt(mainSec, 'relay_address')}
									oninput={(e) =>
										setOpt(mainId, 'relay_address', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="wc-rport">
									{t('app.weechat.relay_port')}
								</label>
								<input
									id="wc-rport"
									type="text"
									class="input input-bordered input-sm w-full"
									data-testid="weechat-relay-port"
									disabled={!canWriteUci}
									placeholder="9000"
									value={relayPort}
									oninput={(e) =>
										setOpt(mainId, 'relay_port', e.currentTarget.value)}
								/>
								{#if !validPort(relayPort)}
									<p class="mt-1 text-xs text-error">
										{t('app.weechat.invalid_port')}
									</p>
								{/if}
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="wc-rpass">
									{t('app.weechat.relay_password')}
								</label>
								<input
									id="wc-rpass"
									type="password"
									class="input input-bordered input-sm w-full"
									data-testid="weechat-relay-password"
									autocomplete="new-password"
									disabled={!canWriteUci}
									value={strOpt(mainSec, 'relay_password')}
									oninput={(e) =>
										setOpt(mainId, 'relay_password', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>

					<Section title={t('app.weechat.sec_tls')}>
						<div class="space-y-4">
							<div class="grid gap-4 md:grid-cols-3">
								<div>
									<label class="mb-1 block text-sm font-medium" for="wc-certpath">
										{t('app.weechat.relay_cert_key')}
									</label>
									<input
										id="wc-certpath"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder={DEFAULT_CERT_PATH}
										value={certPath}
										oninput={(e) =>
											setOpt(mainId, 'relay_cert_key', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="wc-certcn">
										{t('app.weechat.cert_cn')}
									</label>
									<input
										id="wc-certcn"
										type="text"
										class="input input-bordered input-sm w-full"
										data-testid="weechat-cert-cn"
										disabled={!canControl}
										bind:value={certCn}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="wc-certsan">
										{t('app.weechat.cert_san')}
									</label>
									<input
										id="wc-certsan"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canControl}
										bind:value={certSan}
									/>
								</div>
							</div>

							<div class="flex flex-wrap items-center gap-3">
								{#if !isManagedCertPath(certPath)}
									<span class="text-sm text-base-content/70"
										>{t('app.weechat.cert_unmanaged')}</span
									>
								{:else if certInfo?.exists && certInfo.has_cert && certInfo.has_key}
									<span
										class="badge badge-success"
										data-testid="weechat-cert-badge"
									>
										{t('app.weechat.cert_present')}
									</span>
								{:else}
									<span
										class="badge badge-warning"
										data-testid="weechat-cert-badge"
									>
										{t('app.weechat.cert_missing')}
									</span>
								{/if}

								{#if isManagedCertPath(certPath)}
									<button
										type="button"
										class="btn btn-sm btn-outline gap-1"
										data-testid="weechat-generate-cert"
										disabled={!canControl ||
											generatingCert ||
											!status?.has_generator}
										onclick={() => void handleGenerateCert()}
									>
										<ShieldCheck class="h-3.5 w-3.5" />
										{t('app.weechat.generate_cert')}
									</button>
								{/if}
							</div>

							{#if certNotice}
								<div class="alert alert-success text-sm" role="status">
									{certNotice}
								</div>
							{/if}
						</div>
					</Section>

					<Section title={t('app.weechat.sec_log')}>
						<div class="space-y-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									disabled={!canWriteUci}
									checked={flagOpt(mainSec, 'log_enabled', false)}
									onchange={(e) =>
										setFlag(mainId, 'log_enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.weechat.log_enabled')}</span>
							</label>
							<div class="max-w-md">
								<label class="mb-1 block text-sm font-medium" for="wc-logdir">
									{t('app.weechat.log_dir')}
								</label>
								<input
									id="wc-logdir"
									type="text"
									class="input input-bordered input-sm w-full"
									disabled={!canWriteUci}
									placeholder="/var/log/weechat"
									value={strOpt(mainSec, 'log_dir', '/var/log/weechat')}
									oninput={(e) =>
										setOpt(mainId, 'log_dir', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>
				</div>
			{:else if tab === 'servers'}
				<Section title={t('app.weechat.servers_title')}>
					<div class="mb-4 flex flex-wrap items-end gap-2">
						<div>
							<label class="mb-1 block text-sm font-medium" for="wc-new-srv">
								{t('app.weechat.new_server_name')}
							</label>
							<input
								id="wc-new-srv"
								type="text"
								class="input input-bordered input-sm w-56"
								data-testid="weechat-new-server"
								disabled={!canWriteUci}
								placeholder="oftc"
								bind:value={newServerName}
							/>
						</div>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="weechat-add-server"
							disabled={!canWriteUci || !validSectionName(newServerName)}
							onclick={addServer}
						>
							<Plus class="h-3.5 w-3.5" />
							{t('app.weechat.add_server')}
						</button>
					</div>

					{#if servers.length === 0}
						<p class="text-sm text-base-content/70">{t('app.weechat.no_servers')}</p>
					{:else}
						<div class="space-y-4">
							{#each servers as srv (srv['.name'])}
								{@const sId = srv['.name']}
								{@const authMethod = strOpt(srv, 'auth_method', 'none')}
								<div
									class="rounded-box border border-base-300 bg-base-100 p-4 space-y-3"
								>
									<div class="flex flex-wrap items-center justify-between gap-2">
										<h3 class="font-semibold font-mono text-sm">{sId}</h3>
										<button
											type="button"
											class="btn btn-xs btn-ghost text-error gap-1"
											disabled={!canWriteUci}
											onclick={() => removeServer(sId)}
										>
											<Trash2 class="h-3.5 w-3.5" />
											{t('app.weechat.remove')}
										</button>
									</div>

									<div class="flex flex-wrap gap-6">
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												disabled={!canWriteUci}
												checked={flagOpt(srv, 'enabled', false)}
												onchange={(e) =>
													setFlag(
														sId,
														'enabled',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.weechat.srv_enabled')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												disabled={!canWriteUci}
												checked={flagOpt(srv, 'ssl', true)}
												onchange={(e) =>
													setFlag(sId, 'ssl', e.currentTarget.checked)}
											/>
											<span>{t('app.weechat.srv_ssl')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												disabled={!canWriteUci}
												checked={flagOpt(srv, 'autoconnect', true)}
												onchange={(e) =>
													setFlag(
														sId,
														'autoconnect',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.weechat.srv_autoconnect')}</span>
										</label>
									</div>

									<div class="grid gap-3 md:grid-cols-3">
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`s-addr-${sId}`}
											>
												{t('app.weechat.srv_address')}
											</label>
											<input
												id={`s-addr-${sId}`}
												type="text"
												class="input input-bordered input-sm w-full"
												disabled={!canWriteUci}
												value={strOpt(srv, 'address')}
												oninput={(e) =>
													setOpt(sId, 'address', e.currentTarget.value)}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`s-port-${sId}`}
											>
												{t('app.weechat.srv_port')}
											</label>
											<input
												id={`s-port-${sId}`}
												type="text"
												class="input input-bordered input-sm w-full"
												disabled={!canWriteUci}
												value={strOpt(srv, 'port', '6697')}
												oninput={(e) =>
													setOpt(sId, 'port', e.currentTarget.value)}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`s-ipv6-${sId}`}
											>
												{t('app.weechat.srv_ipv6')}
											</label>
											<select
												id={`s-ipv6-${sId}`}
												class="select select-bordered select-sm w-full"
												disabled={!canWriteUci}
												value={strOpt(srv, 'ipv6', 'auto')}
												onchange={(e) =>
													setOpt(sId, 'ipv6', e.currentTarget.value)}
											>
												<option value="auto">auto</option>
												<option value="force">force</option>
												<option value="disable">disable</option>
											</select>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`s-nicks-${sId}`}
											>
												{t('app.weechat.srv_nicks')}
											</label>
											<input
												id={`s-nicks-${sId}`}
												type="text"
												class="input input-bordered input-sm w-full"
												disabled={!canWriteUci}
												value={strOpt(srv, 'nicks')}
												oninput={(e) =>
													setOpt(sId, 'nicks', e.currentTarget.value)}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`s-user-${sId}`}
											>
												{t('app.weechat.srv_username')}
											</label>
											<input
												id={`s-user-${sId}`}
												type="text"
												class="input input-bordered input-sm w-full"
												disabled={!canWriteUci}
												value={strOpt(srv, 'username')}
												oninput={(e) =>
													setOpt(sId, 'username', e.currentTarget.value)}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`s-real-${sId}`}
											>
												{t('app.weechat.srv_realname')}
											</label>
											<input
												id={`s-real-${sId}`}
												type="text"
												class="input input-bordered input-sm w-full"
												disabled={!canWriteUci}
												value={strOpt(srv, 'realname')}
												oninput={(e) =>
													setOpt(sId, 'realname', e.currentTarget.value)}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`s-auth-${sId}`}
											>
												{t('app.weechat.srv_auth')}
											</label>
											<select
												id={`s-auth-${sId}`}
												class="select select-bordered select-sm w-full"
												disabled={!canWriteUci}
												value={authMethod}
												onchange={(e) =>
													setOpt(
														sId,
														'auth_method',
														e.currentTarget.value,
													)}
											>
												<option value="none">none</option>
												<option value="nickserv">nickserv</option>
												<option value="sasl_plain">sasl_plain</option>
												<option value="sasl_scram_sha_256"
													>sasl_scram_sha_256</option
												>
												<option value="sasl_scram_sha_512"
													>sasl_scram_sha_512</option
												>
											</select>
										</div>
										{#if authMethod.startsWith('sasl_')}
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`s-sasl-${sId}`}
												>
													{t('app.weechat.srv_sasl_user')}
												</label>
												<input
													id={`s-sasl-${sId}`}
													type="text"
													class="input input-bordered input-sm w-full"
													disabled={!canWriteUci}
													value={strOpt(srv, 'sasl_username')}
													oninput={(e) =>
														setOpt(
															sId,
															'sasl_username',
															e.currentTarget.value,
														)}
												/>
											</div>
										{/if}
										{#if authMethod !== 'none'}
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`s-pass-${sId}`}
												>
													{t('app.weechat.srv_password')}
												</label>
												<input
													id={`s-pass-${sId}`}
													type="password"
													class="input input-bordered input-sm w-full"
													autocomplete="new-password"
													disabled={!canWriteUci}
													value={strOpt(srv, 'password')}
													oninput={(e) =>
														setOpt(
															sId,
															'password',
															e.currentTarget.value,
														)}
												/>
											</div>
										{/if}
										<div class="md:col-span-2">
											<label
												class="mb-1 block text-sm font-medium"
												for={`s-join-${sId}`}
											>
												{t('app.weechat.srv_autojoin')}
											</label>
											<input
												id={`s-join-${sId}`}
												type="text"
												class="input input-bordered input-sm w-full"
												disabled={!canWriteUci}
												placeholder="#openwrt,#openwrt-devel"
												value={strOpt(srv, 'autojoin')}
												oninput={(e) =>
													setOpt(sId, 'autojoin', e.currentTarget.value)}
											/>
										</div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{/if}
		{/snippet}
	</Tabs>
</div>
