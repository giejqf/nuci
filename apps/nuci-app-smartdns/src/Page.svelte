<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import {
		Download,
		Play,
		Plus,
		Power,
		RefreshCw,
		RotateCw,
		Save,
		Square,
		Trash2,
	} from '@lucide/svelte';
	import { onDestroy, onMount } from 'svelte';
	import {
		smartdnsApi,
		type SmartdnsAction,
		type SmartdnsFileName,
		type SmartdnsStatus,
	} from './api';
	import {
		validateDownloadUrl,
		validateIpset,
		validateNftset,
		validatePort,
		validateProxyUrl,
		validateSpeedCheck,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(smartdnsApi(host));
	const canWriteUci = $derived(host.uci.canWrite('smartdns'));
	const canControl = $derived(host.hasAccess('nuci-app-smartdns', 'write'));

	const FILE_NAMES: SmartdnsFileName[] = [
		'custom',
		'address',
		'blacklist',
		'forwarding',
		'block',
	];

	let status = $state<SmartdnsStatus | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let tab = $state('general');
	let activeFile = $state<SmartdnsFileName>('custom');
	let fileContent = $state('');
	let fileLoadedName = $state<SmartdnsFileName | null>(null);
	let fileSaving = $state(false);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;

	const mainSec = $derived(uci.sections('smartdns', 'smartdns')[0]?.['.name'] ?? '');
	const domainRuleSec = $derived(uci.sections('smartdns', 'domain-rule')[0]?.['.name'] ?? '');
	const servers = $derived(uci.sections('smartdns', 'server'));
	const ruleLists = $derived(uci.sections('smartdns', 'domain-rule-list'));
	const downloads = $derived(uci.sections('smartdns', 'download-file'));

	function ensureMain(): string {
		if (mainSec) return mainSec;
		return uci.add('smartdns', 'smartdns', undefined, { enabled: '0' });
	}

	function ensureDomainRule(): string {
		if (domainRuleSec) return domainRuleSec;
		return uci.add('smartdns', 'domain-rule');
	}

	function opt(sec: string, key: string, fallback = ''): string {
		if (!sec) return fallback;
		const v = uci.get('smartdns', sec, key);
		return typeof v === 'string' ? v : fallback;
	}

	function optBool(sec: string, key: string, fallback = false): boolean {
		if (!sec) return fallback;
		const v = uci.get('smartdns', sec, key);
		if (v === undefined || v === null || v === '') return fallback;
		return v === '1' || v === 'true';
	}

	function setOpt(sec: string, key: string, value: string): void {
		if (!canWriteUci) return;
		uci.set('smartdns', sec, key, value === '' ? undefined : value);
	}

	function setMain(key: string, value: string): void {
		setOpt(ensureMain(), key, value);
	}

	function setMainFlag(key: string, enabled: boolean): void {
		setMain(key, enabled ? '1' : '0');
	}

	function setRule(key: string, value: string): void {
		setOpt(ensureDomainRule(), key, value);
	}

	function addServer(): void {
		if (!canWriteUci) return;
		uci.add('smartdns', 'server', undefined, {
			enabled: '1',
			name: 'DNS',
			ip: '1.1.1.1',
			type: 'udp',
		});
	}

	function addRuleList(): void {
		if (!canWriteUci) return;
		uci.add('smartdns', 'domain-rule-list', undefined, {
			enabled: '1',
			name: 'custom-rule',
		});
	}

	function addDownload(): void {
		if (!canWriteUci) return;
		uci.add('smartdns', 'download-file', undefined, {
			name: 'domains.list',
			type: 'list',
		});
	}

	function removeSection(sid: string): void {
		if (!canWriteUci) return;
		uci.remove('smartdns', sid);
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

	async function loadFile(name: SmartdnsFileName): Promise<void> {
		try {
			const res = await api.getFile(name);
			fileContent = res.content;
			fileLoadedName = name;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function saveFile(): Promise<void> {
		if (!canControl || fileSaving) return;
		fileSaving = true;
		error = null;
		try {
			await api.writeFile(activeFile, fileContent);
			toasts.info(t('app.smartdns.files.saved'));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			toasts.error(error);
		} finally {
			fileSaving = false;
		}
	}

	async function runAction(action: SmartdnsAction): Promise<void> {
		if (!canControl || busy) return;
		busy = action;
		error = null;
		try {
			await api.service(action);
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

	$effect(() => {
		if (tab === 'files' && fileLoadedName !== activeFile) {
			void loadFile(activeFile);
		}
	});

	onMount(async () => {
		try {
			await Promise.all([uci.load('smartdns'), refresh()]);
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
			<h1 class="text-2xl font-semibold">{t('app.smartdns.title')}</h1>
			<p class="mt-1 text-sm opacity-75">{t('app.smartdns.subtitle')}</p>
		</div>
		<div class="flex items-center gap-2">
			{#if status}
				<span
					class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
					data-testid="smartdns-state"
				>
					{status.running
						? `${t('app.smartdns.state.running')}${status.pid ? ` (${status.pid})` : ''}`
						: t('app.smartdns.state.stopped')}
				</span>
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				aria-label={t('app.smartdns.action.refresh')}
				onclick={() => void refresh()}
				disabled={!!busy}
				data-testid="smartdns-refresh"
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
	{:else if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">
			<span>{t('app.smartdns.notInstalled')}</span>
		</div>
	{:else}
		{#if status?.running && status.dnsmasq_forwarded === false}
			<div class="alert alert-warning text-sm" role="status">
				<span>{t('app.smartdns.dnsmasqMismatch')}</span>
			</div>
		{/if}

		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm btn-primary gap-1"
				disabled={!canControl || !!busy || status?.running}
				onclick={() => void runAction('start')}
				data-testid="smartdns-start"
			>
				<Play class="h-4 w-4" />
				{t('app.smartdns.action.start')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('stop')}
				data-testid="smartdns-stop"
			>
				<Square class="h-4 w-4" />
				{t('app.smartdns.action.stop')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy}
				onclick={() => void runAction('restart')}
				data-testid="smartdns-restart"
			>
				<RotateCw class="h-4 w-4" />
				{t('app.smartdns.action.restart')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('reload')}
				data-testid="smartdns-reload"
			>
				<RefreshCw class="h-4 w-4" />
				{t('app.smartdns.action.reload')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy}
				onclick={() => void runAction('updatefiles')}
				data-testid="smartdns-updatefiles"
			>
				<Download class="h-4 w-4" />
				{t('app.smartdns.action.updatefiles')}
			</button>
			{#if status?.enabled}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('disable')}
					data-testid="smartdns-disable"
				>
					<Power class="h-4 w-4" />
					{t('app.smartdns.action.disable')}
				</button>
			{:else}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('enable')}
					data-testid="smartdns-enable"
				>
					<Power class="h-4 w-4" />
					{t('app.smartdns.action.enable')}
				</button>
			{/if}
		</div>

		<Tabs
			bind:active={tab}
			tabs={[
				{ id: 'general', label: t('app.smartdns.tab.general') },
				{ id: 'second', label: t('app.smartdns.tab.second') },
				{ id: 'upstreams', label: t('app.smartdns.tab.upstreams') },
				{ id: 'rules', label: t('app.smartdns.tab.rules') },
				{ id: 'files', label: t('app.smartdns.tab.files') },
			]}
		>
			{#if tab === 'general'}
				<div class="space-y-4">
					<Section title={t('app.smartdns.general.title')}>
						<div class="space-y-4">
							<div class="flex flex-wrap gap-6">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="toggle toggle-sm"
										checked={optBool(mainSec, 'enabled', false)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setMainFlag('enabled', e.currentTarget.checked)}
										data-testid="smartdns-enabled"
									/>
									<span class="font-medium"
										>{t('app.smartdns.general.enabled')}</span
									>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="toggle toggle-sm"
										checked={optBool(mainSec, 'auto_set_dnsmasq', true)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setMainFlag(
												'auto_set_dnsmasq',
												e.currentTarget.checked,
											)}
										data-testid="smartdns-auto-dnsmasq"
									/>
									<span class="font-medium"
										>{t('app.smartdns.general.autoDnsmasq')}</span
									>
								</label>
							</div>

							<div class="grid gap-4 md:grid-cols-2">
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-name">
										{t('app.smartdns.general.serverName')}
									</label>
									<input
										id="sd-name"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(mainSec, 'server_name')}
										disabled={!canWriteUci}
										placeholder="smartdns"
										oninput={(e) =>
											setMain('server_name', e.currentTarget.value)}
										data-testid="smartdns-server-name"
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-port">
										{t('app.smartdns.general.port')}
									</label>
									<input
										id="sd-port"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(mainSec, 'port')}
										disabled={!canWriteUci}
										placeholder="53"
										oninput={(e) => setMain('port', e.currentTarget.value)}
										data-testid="smartdns-port"
									/>
									{#if validatePort(opt(mainSec, 'port'))}
										<p class="mt-1 text-xs text-error">
											{t(validatePort(opt(mainSec, 'port'))!)}
										</p>
									{/if}
								</div>
							</div>
						</div>
					</Section>

					<Section title={t('app.smartdns.advanced.title')}>
						<div class="space-y-4">
							<div class="grid gap-4 md:grid-cols-3">
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-speed">
										{t('app.smartdns.advanced.speedCheck')}
									</label>
									<input
										id="sd-speed"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(mainSec, 'speed_check_mode')}
										disabled={!canWriteUci}
										placeholder="ping,tcp:80,tcp:443"
										oninput={(e) =>
											setMain('speed_check_mode', e.currentTarget.value)}
									/>
									{#if validateSpeedCheck(opt(mainSec, 'speed_check_mode'))}
										<p class="mt-1 text-xs text-error">
											{t(
												validateSpeedCheck(
													opt(mainSec, 'speed_check_mode'),
												)!,
											)}
										</p>
									{/if}
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-resp">
										{t('app.smartdns.advanced.responseMode')}
									</label>
									<select
										id="sd-resp"
										class="select select-bordered select-sm w-full"
										value={opt(mainSec, 'response_mode')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setMain('response_mode', e.currentTarget.value)}
									>
										<option value=""
											>{t('app.smartdns.advanced.default')}</option
										>
										<option value="first-ping">first-ping</option>
										<option value="fastest-ip">fastest-ip</option>
										<option value="fastest-response">fastest-response</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-cache">
										{t('app.smartdns.advanced.cacheSize')}
									</label>
									<input
										id="sd-cache"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(mainSec, 'cache_size')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setMain('cache_size', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-bind-dev">
										{t('app.smartdns.advanced.bindDeviceName')}
									</label>
									<input
										id="sd-bind-dev"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(mainSec, 'bind_device_name')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setMain('bind_device_name', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-dns64">
										{t('app.smartdns.advanced.dns64')}
									</label>
									<input
										id="sd-dns64"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(mainSec, 'dns64')}
										disabled={!canWriteUci}
										placeholder="64:ff9b::/96"
										oninput={(e) => setMain('dns64', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-proxy">
										{t('app.smartdns.advanced.proxyServer')}
									</label>
									<input
										id="sd-proxy"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(mainSec, 'proxy_server')}
										disabled={!canWriteUci}
										placeholder="socks5://127.0.0.1:1080"
										oninput={(e) =>
											setMain('proxy_server', e.currentTarget.value)}
									/>
									{#if validateProxyUrl(opt(mainSec, 'proxy_server'))}
										<p class="mt-1 text-xs text-error">
											{t(validateProxyUrl(opt(mainSec, 'proxy_server'))!)}
										</p>
									{/if}
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-ttl">
										{t('app.smartdns.advanced.rrTtl')}
									</label>
									<input
										id="sd-ttl"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(mainSec, 'rr_ttl')}
										disabled={!canWriteUci}
										oninput={(e) => setMain('rr_ttl', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-ttl-min">
										{t('app.smartdns.advanced.rrTtlMin')}
									</label>
									<input
										id="sd-ttl-min"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(mainSec, 'rr_ttl_min')}
										disabled={!canWriteUci}
										placeholder="600"
										oninput={(e) =>
											setMain('rr_ttl_min', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-ttl-max">
										{t('app.smartdns.advanced.rrTtlMax')}
									</label>
									<input
										id="sd-ttl-max"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(mainSec, 'rr_ttl_max')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setMain('rr_ttl_max', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-ipset">
										{t('app.smartdns.advanced.ipsetNoSpeed')}
									</label>
									<input
										id="sd-ipset"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(mainSec, 'ipset_no_speed')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setMain('ipset_no_speed', e.currentTarget.value)}
									/>
									{#if validateIpset(opt(mainSec, 'ipset_no_speed'))}
										<p class="mt-1 text-xs text-error">
											{t(validateIpset(opt(mainSec, 'ipset_no_speed'))!)}
										</p>
									{/if}
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-nftset">
										{t('app.smartdns.advanced.nftsetNoSpeed')}
									</label>
									<input
										id="sd-nftset"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(mainSec, 'nftset_no_speed')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setMain('nftset_no_speed', e.currentTarget.value)}
									/>
									{#if validateNftset(opt(mainSec, 'nftset_no_speed'))}
										<p class="mt-1 text-xs text-error">
											{t(validateNftset(opt(mainSec, 'nftset_no_speed'))!)}
										</p>
									{/if}
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-loglevel">
										{t('app.smartdns.advanced.logLevel')}
									</label>
									<select
										id="sd-loglevel"
										class="select select-bordered select-sm w-full"
										value={opt(mainSec, 'log_level')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setMain('log_level', e.currentTarget.value)}
									>
										<option value=""
											>{t('app.smartdns.advanced.default')}</option
										>
										<option value="debug">debug</option>
										<option value="info">info</option>
										<option value="notice">notice</option>
										<option value="warn">warn</option>
										<option value="error">error</option>
										<option value="fatal">fatal</option>
										<option value="off">off</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-logsize">
										{t('app.smartdns.advanced.logSize')}
									</label>
									<input
										id="sd-logsize"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(mainSec, 'log_size')}
										disabled={!canWriteUci}
										oninput={(e) => setMain('log_size', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-lognum">
										{t('app.smartdns.advanced.logNum')}
									</label>
									<input
										id="sd-lognum"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(mainSec, 'log_num')}
										disabled={!canWriteUci}
										oninput={(e) => setMain('log_num', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sd-logfile">
										{t('app.smartdns.advanced.logFile')}
									</label>
									<input
										id="sd-logfile"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(mainSec, 'log_file')}
										disabled={!canWriteUci}
										placeholder="/var/log/smartdns/smartdns.log"
										oninput={(e) => setMain('log_file', e.currentTarget.value)}
									/>
								</div>
								<div class="md:col-span-3">
									<label class="mb-1 block text-sm font-medium" for="sd-flags">
										{t('app.smartdns.advanced.serverFlags')}
									</label>
									<input
										id="sd-flags"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(mainSec, 'server_flags')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setMain('server_flags', e.currentTarget.value)}
									/>
								</div>
							</div>

							<div class="grid gap-3 md:grid-cols-3">
								{#each [['tcp_server', 'app.smartdns.advanced.tcpServer', true], ['ipv6_server', 'app.smartdns.advanced.ipv6Server', true], ['bind_device', 'app.smartdns.advanced.bindDevice', true], ['dualstack_ip_selection', 'app.smartdns.advanced.dualstack', true], ['prefetch_domain', 'app.smartdns.advanced.prefetch', false], ['serve_expired', 'app.smartdns.advanced.serveExpired', true], ['cache_persist', 'app.smartdns.advanced.cachePersist', true], ['resolve_local_hostnames', 'app.smartdns.advanced.localHostnames', true], ['force_aaaa_soa', 'app.smartdns.advanced.forceAaaaSoa', false], ['force_https_soa', 'app.smartdns.advanced.forceHttpsSoa', true], ['coredump', 'app.smartdns.advanced.coredump', false]] as [key, labelKey, def] (key)}
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											checked={optBool(
												mainSec,
												key as string,
												def as boolean,
											)}
											disabled={!canWriteUci}
											onchange={(e) =>
												setMainFlag(key as string, e.currentTarget.checked)}
										/>
										<span>{t(labelKey as string)}</span>
									</label>
								{/each}
							</div>
						</div>
					</Section>
				</div>
			{:else if tab === 'second'}
				<Section title={t('app.smartdns.second.title')}>
					<div class="space-y-4">
						<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
							<input
								type="checkbox"
								class="toggle toggle-sm"
								checked={optBool(mainSec, 'seconddns_enabled', false)}
								disabled={!canWriteUci}
								onchange={(e) =>
									setMainFlag('seconddns_enabled', e.currentTarget.checked)}
								data-testid="smartdns-second-enabled"
							/>
							<span class="font-medium">{t('app.smartdns.second.enabled')}</span>
						</label>

						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="sd2-port">
									{t('app.smartdns.second.port')}
								</label>
								<input
									id="sd2-port"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(mainSec, 'seconddns_port')}
									disabled={!canWriteUci}
									placeholder="6553"
									oninput={(e) =>
										setMain('seconddns_port', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="sd2-grp">
									{t('app.smartdns.second.group')}
								</label>
								<input
									id="sd2-grp"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(mainSec, 'seconddns_server_group')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setMain('seconddns_server_group', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="sd2-flags">
									{t('app.smartdns.second.flags')}
								</label>
								<input
									id="sd2-flags"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt(mainSec, 'seconddns_server_flags')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setMain('seconddns_server_flags', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="sd2-ipset">
									{t('app.smartdns.second.ipset')}
								</label>
								<input
									id="sd2-ipset"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt(mainSec, 'seconddns_ipset_name')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setMain('seconddns_ipset_name', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="sd2-nftset">
									{t('app.smartdns.second.nftset')}
								</label>
								<input
									id="sd2-nftset"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt(mainSec, 'seconddns_nftset_name')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setMain('seconddns_nftset_name', e.currentTarget.value)}
								/>
							</div>
						</div>

						<div class="grid gap-3 md:grid-cols-3">
							{#each [['seconddns_tcp_server', 'app.smartdns.second.tcp', true], ['seconddns_no_speed_check', 'app.smartdns.second.noSpeed', false], ['seconddns_no_rule_addr', 'app.smartdns.second.noAddr', false], ['seconddns_no_rule_nameserver', 'app.smartdns.second.noNs', false], ['seconddns_no_rule_ipset', 'app.smartdns.second.noIpset', false], ['seconddns_no_rule_soa', 'app.smartdns.second.noSoa', false], ['seconddns_no_dualstack_selection', 'app.smartdns.second.noDual', false], ['seconddns_no_cache', 'app.smartdns.second.noCache', false], ['seconddns_force_aaaa_soa', 'app.smartdns.second.forceAaaa', false]] as [key, labelKey, def] (key)}
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={optBool(mainSec, key as string, def as boolean)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setMainFlag(key as string, e.currentTarget.checked)}
									/>
									<span>{t(labelKey as string)}</span>
								</label>
							{/each}
						</div>
					</div>
				</Section>
			{:else if tab === 'upstreams'}
				<Section title={t('app.smartdns.upstreams.title')}>
					{#if canWriteUci}
						<div class="mb-4 flex justify-end">
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								onclick={addServer}
								data-testid="smartdns-server-add"
							>
								<Plus class="h-4 w-4" />
								{t('app.smartdns.upstreams.add')}
							</button>
						</div>
					{/if}

					{#if servers.length === 0}
						<p class="text-sm opacity-75">{t('app.smartdns.upstreams.empty')}</p>
					{:else}
						<div class="space-y-4">
							{#each servers as sec, idx (sec['.name'])}
								{@const sid = sec['.name']}
								{@const stype = opt(sid, 'type', 'udp')}
								<div
									class="rounded-box border border-base-300 p-4"
									data-testid={`smartdns-upstream-card-${idx}`}
								>
									<div class="mb-3 flex items-center justify-between gap-2">
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="toggle toggle-sm"
												checked={optBool(sid, 'enabled', true)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setOpt(
														sid,
														'enabled',
														e.currentTarget.checked ? '1' : '0',
													)}
											/>
											<span class="font-semibold">
												{opt(sid, 'name') || `#${idx + 1}`}
											</span>
										</label>
										{#if canWriteUci}
											<button
												type="button"
												class="btn btn-ghost btn-xs text-error"
												onclick={() => removeSection(sid)}
											>
												<Trash2 class="h-3.5 w-3.5" />
												{t('app.smartdns.delete')}
											</button>
										{/if}
									</div>

									<div class="grid gap-3 md:grid-cols-4">
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`up-name-${sid}`}
											>
												{t('app.smartdns.upstreams.name')}
											</label>
											<input
												id={`up-name-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'name')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(sid, 'name', e.currentTarget.value)}
												data-testid={`smartdns-upstream-name-${idx}`}
											/>
										</div>
										<div class="md:col-span-2">
											<label
												class="mb-1 block text-sm font-medium"
												for={`up-ip-${sid}`}
											>
												{t('app.smartdns.upstreams.ip')}
											</label>
											<input
												id={`up-ip-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												value={opt(sid, 'ip')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(sid, 'ip', e.currentTarget.value)}
												data-testid={`smartdns-upstream-ip-${idx}`}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`up-type-${sid}`}
											>
												{t('app.smartdns.upstreams.type')}
											</label>
											<select
												id={`up-type-${sid}`}
												class="select select-bordered select-sm w-full"
												value={stype}
												disabled={!canWriteUci}
												onchange={(e) =>
													setOpt(sid, 'type', e.currentTarget.value)}
												data-testid={`smartdns-upstream-type-${idx}`}
											>
												<option value="udp">udp</option>
												<option value="tcp">tcp</option>
												<option value="tls">tls</option>
												<option value="https">https</option>
											</select>
										</div>
										{#if stype !== 'https'}
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`up-port-${sid}`}
												>
													{t('app.smartdns.upstreams.port')}
												</label>
												<input
													id={`up-port-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full"
													value={opt(sid, 'port')}
													disabled={!canWriteUci}
													placeholder="53"
													oninput={(e) =>
														setOpt(sid, 'port', e.currentTarget.value)}
													data-testid={`smartdns-upstream-port-${idx}`}
												/>
											</div>
										{/if}
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`up-grp-${sid}`}
											>
												{t('app.smartdns.upstreams.group')}
											</label>
											<input
												id={`up-grp-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'server_group')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(
														sid,
														'server_group',
														e.currentTarget.value,
													)}
											/>
										</div>
										{#if stype === 'tls' || stype === 'https'}
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`up-sni-${sid}`}
												>
													{t('app.smartdns.upstreams.sni')}
												</label>
												<input
													id={`up-sni-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full font-mono"
													value={opt(sid, 'host_name')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															sid,
															'host_name',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`up-verify-${sid}`}
												>
													{t('app.smartdns.upstreams.tlsHostVerify')}
												</label>
												<input
													id={`up-verify-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full font-mono"
													value={opt(sid, 'tls_host_verify')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															sid,
															'tls_host_verify',
															e.currentTarget.value,
														)}
												/>
											</div>
										{/if}
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`up-arg-${sid}`}
											>
												{t('app.smartdns.upstreams.extraArg')}
											</label>
											<input
												id={`up-arg-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												value={opt(sid, 'addition_arg')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(
														sid,
														'addition_arg',
														e.currentTarget.value,
													)}
											/>
										</div>
									</div>

									<div class="mt-3 flex flex-wrap gap-4">
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optBool(
													sid,
													'exclude_default_group',
													false,
												)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setOpt(
														sid,
														'exclude_default_group',
														e.currentTarget.checked ? '1' : '0',
													)}
											/>
											<span>{t('app.smartdns.upstreams.excludeDefault')}</span
											>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optBool(sid, 'blacklist_ip', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setOpt(
														sid,
														'blacklist_ip',
														e.currentTarget.checked ? '1' : '0',
													)}
											/>
											<span>{t('app.smartdns.upstreams.blacklistIp')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optBool(sid, 'use_proxy', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setOpt(
														sid,
														'use_proxy',
														e.currentTarget.checked ? '1' : '0',
													)}
											/>
											<span>{t('app.smartdns.upstreams.useProxy')}</span>
										</label>
										{#if stype === 'tls' || stype === 'https'}
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-sm"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-sm"
													checked={optBool(
														sid,
														'no_check_certificate',
														false,
													)}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															sid,
															'no_check_certificate',
															e.currentTarget.checked ? '1' : '0',
														)}
												/>
												<span
													>{t('app.smartdns.upstreams.noCheckCert')}</span
												>
											</label>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{:else if tab === 'rules'}
				<div class="space-y-4">
					<Section title={t('app.smartdns.rules.forwarding')}>
						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="dr-grp">
									{t('app.smartdns.second.group')}
								</label>
								<input
									id="dr-grp"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(domainRuleSec, 'server_group')}
									disabled={!canWriteUci}
									oninput={(e) => setRule('server_group', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="dr-ipset">
									{t('app.smartdns.second.ipset')}
								</label>
								<input
									id="dr-ipset"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt(domainRuleSec, 'ipset_name')}
									disabled={!canWriteUci}
									oninput={(e) => setRule('ipset_name', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="dr-nftset">
									{t('app.smartdns.second.nftset')}
								</label>
								<input
									id="dr-nftset"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt(domainRuleSec, 'nftset_name')}
									disabled={!canWriteUci}
									oninput={(e) => setRule('nftset_name', e.currentTarget.value)}
								/>
							</div>
						</div>
						<div class="mt-3 flex flex-wrap gap-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={optBool(domainRuleSec, 'no_speed_check', false)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setRule(
											'no_speed_check',
											e.currentTarget.checked ? '1' : '0',
										)}
								/>
								<span>{t('app.smartdns.second.noSpeed')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={optBool(domainRuleSec, 'force_aaaa_soa', false)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setRule(
											'force_aaaa_soa',
											e.currentTarget.checked ? '1' : '0',
										)}
								/>
								<span>{t('app.smartdns.second.forceAaaa')}</span>
							</label>
						</div>
					</Section>

					<Section title={t('app.smartdns.rules.listTitle')}>
						{#if canWriteUci}
							<div class="mb-3 flex justify-end">
								<button
									type="button"
									class="btn btn-sm btn-primary gap-1"
									onclick={addRuleList}
								>
									<Plus class="h-4 w-4" />
									{t('app.smartdns.rules.listAdd')}
								</button>
							</div>
						{/if}
						{#if ruleLists.length === 0}
							<p class="text-sm opacity-75">{t('app.smartdns.rules.listEmpty')}</p>
						{:else}
							<div class="space-y-3">
								{#each ruleLists as sec (sec['.name'])}
									{@const sid = sec['.name']}
									<div class="rounded-box border border-base-300 p-3">
										<div class="mb-2 flex items-center justify-between">
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-sm"
											>
												<input
													type="checkbox"
													class="toggle toggle-xs"
													checked={optBool(sid, 'enabled', true)}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															sid,
															'enabled',
															e.currentTarget.checked ? '1' : '0',
														)}
												/>
												<span class="font-medium"
													>{opt(sid, 'name') || sid}</span
												>
											</label>
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-ghost btn-xs text-error"
													onclick={() => removeSection(sid)}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.smartdns.delete')}
												</button>
											{/if}
										</div>
										<div class="grid gap-3 md:grid-cols-3">
											<input
												type="text"
												class="input input-bordered input-sm w-full"
												aria-label={t('app.smartdns.upstreams.name')}
												placeholder={t('app.smartdns.upstreams.name')}
												value={opt(sid, 'name')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(sid, 'name', e.currentTarget.value)}
											/>
											<input
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												aria-label={t('app.smartdns.rules.listFile')}
												placeholder="/etc/smartdns/domain-set/list.txt"
												value={opt(sid, 'domain_list_file')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(
														sid,
														'domain_list_file',
														e.currentTarget.value,
													)}
											/>
											<select
												class="select select-bordered select-sm w-full"
												aria-label={t('app.smartdns.rules.blockType')}
												value={opt(sid, 'block_domain_type')}
												disabled={!canWriteUci}
												onchange={(e) =>
													setOpt(
														sid,
														'block_domain_type',
														e.currentTarget.value,
													)}
											>
												<option value="none">none</option>
												<option value="all">all</option>
												<option value="ipv4">ipv4</option>
												<option value="ipv6">ipv6</option>
											</select>
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</Section>

					<Section title={t('app.smartdns.rules.downloadsTitle')}>
						<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={optBool(mainSec, 'enable_auto_update', false)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setMainFlag('enable_auto_update', e.currentTarget.checked)}
								/>
								<span>{t('app.smartdns.rules.autoUpdate')}</span>
							</label>
							{#if canWriteUci}
								<button
									type="button"
									class="btn btn-sm btn-primary gap-1"
									onclick={addDownload}
								>
									<Plus class="h-4 w-4" />
									{t('app.smartdns.rules.downloadAdd')}
								</button>
							{/if}
						</div>
						{#if downloads.length === 0}
							<p class="text-sm opacity-75">
								{t('app.smartdns.rules.downloadEmpty')}
							</p>
						{:else}
							<div class="space-y-3">
								{#each downloads as sec (sec['.name'])}
									{@const sid = sec['.name']}
									<div class="rounded-box border border-base-300 p-3">
										<div class="mb-2 flex justify-end">
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-ghost btn-xs text-error"
													onclick={() => removeSection(sid)}
												>
													<Trash2 class="h-3.5 w-3.5" />
													{t('app.smartdns.delete')}
												</button>
											{/if}
										</div>
										<div class="grid gap-3 md:grid-cols-3">
											<input
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												aria-label={t('app.smartdns.rules.fileName')}
												placeholder={t('app.smartdns.rules.fileName')}
												value={opt(sid, 'name')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(sid, 'name', e.currentTarget.value)}
											/>
											<input
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												aria-label={t('app.smartdns.rules.url')}
												placeholder="https://..."
												value={opt(sid, 'url')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(sid, 'url', e.currentTarget.value)}
											/>
											<select
												class="select select-bordered select-sm w-full"
												aria-label={t('app.smartdns.rules.fileType')}
												value={opt(sid, 'type', 'list')}
												disabled={!canWriteUci}
												onchange={(e) =>
													setOpt(sid, 'type', e.currentTarget.value)}
											>
												<option value="list">list</option>
												<option value="config">config</option>
												<option value="ip-set">ip-set</option>
											</select>
										</div>
										{#if validateDownloadUrl(opt(sid, 'url'))}
											<p class="mt-1 text-xs text-error">
												{t(validateDownloadUrl(opt(sid, 'url'))!)}
											</p>
										{/if}
									</div>
								{/each}
							</div>
						{/if}
					</Section>
				</div>
			{:else}
				<Section title={t('app.smartdns.files.title')}>
					<div class="mb-3 flex flex-wrap gap-2">
						{#each FILE_NAMES as fname (fname)}
							<button
								type="button"
								class="btn btn-xs {activeFile === fname
									? 'btn-primary'
									: 'btn-outline'}"
								onclick={() => (activeFile = fname)}
								data-testid={`smartdns-file-tab-${fname}`}
							>
								{t(`app.smartdns.files.${fname}`)}
							</button>
						{/each}
					</div>
					<textarea
						class="textarea textarea-bordered w-full font-mono text-xs"
						rows="16"
						aria-label={t(`app.smartdns.files.${activeFile}`)}
						bind:value={fileContent}
						disabled={!canControl}
						data-testid="smartdns-file-editor"></textarea>
					{#if canControl}
						<div class="mt-3 flex justify-end">
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								disabled={fileSaving}
								onclick={() => void saveFile()}
								data-testid="smartdns-file-save"
							>
								<Save class="h-4 w-4" />
								{t('app.smartdns.files.save')}
							</button>
						</div>
					{/if}
				</Section>
			{/if}
		</Tabs>
	{/if}
</div>
