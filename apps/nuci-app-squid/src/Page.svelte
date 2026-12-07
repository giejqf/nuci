<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs } from '@nuci/ui';
	import { Play, Power, RefreshCw, RotateCw, Save, Square } from '@lucide/svelte';
	import {
		squidApi,
		type SquidAction,
		type SquidFileContent,
		type SquidFileTarget,
		type SquidStatus,
	} from './api';
	import { validateDirPath, validatePort, validateSquidFilePath } from './squid';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(squidApi(host));
	const canWriteUci = $derived(host.uci.canWrite('squid'));
	const canControl = $derived(host.hasAccess('nuci-app-squid', 'write'));

	let status = $state<SquidStatus | null>(null);
	let loading = $state(true);
	let refreshing = $state(false);
	let busyAction = $state<string | null>(null);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let activeTab = $state('general');
	let activeFileTab = $state<SquidFileTarget>('config_file');
	let fileData = $state<Record<SquidFileTarget, SquidFileContent | null>>({
		config_file: null,
		mime_table: null,
	});
	let fileDraft = $state<Record<SquidFileTarget, string>>({
		config_file: '',
		mime_table: '',
	});
	let fileLoading = $state(false);
	let fileSaving = $state(false);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;
	let disposed = false;

	const sec = $derived(uci.getSection('squid', 'squid'));
	const configFileVal = $derived(String(sec?.config_file ?? '/etc/squid/squid.conf'));
	const mimeTableVal = $derived(String(sec?.mime_table ?? '/etc/squid/mime.conf'));
	const httpPortVal = $derived(String(sec?.http_port ?? '3128'));
	const httpPortOptionsVal = $derived(String(sec?.http_port_options ?? ''));
	const visibleHostnameVal = $derived(String(sec?.visible_hostname ?? 'OpenWrt'));
	const coredumpDirVal = $derived(String(sec?.coredump_dir ?? '/tmp/squid'));
	const ssldbVal = $derived(String(sec?.ssldb ?? ''));
	const ssldbOptionsVal = $derived(String(sec?.ssldb_options ?? ''));
	const pingerEnableVal = $derived(String(sec?.pinger_enable ?? 'off') === 'on');

	const configFileError = $derived(validateSquidFilePath(configFileVal));
	const mimeTableError = $derived(validateSquidFilePath(mimeTableVal));
	const portError = $derived(validatePort(httpPortVal));
	const coredumpError = $derived(validateDirPath(coredumpDirVal));
	const ssldbError = $derived(validateDirPath(ssldbVal));

	const mainTabs = $derived([
		{ id: 'general', label: t('app.squid.tabGeneral') },
		{ id: 'advanced', label: t('app.squid.tabAdvanced') },
	]);

	function setOpt(key: string, val: string) {
		if (!canWriteUci) return;
		const trimmed = val.trim();
		uci.set('squid', 'squid', key, trimmed === '' ? undefined : trimmed);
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

	async function loadFile(target: SquidFileTarget) {
		fileLoading = true;
		error = null;
		try {
			const res = await api.getFile(target);
			if (disposed) return;
			fileData = { ...fileData, [target]: res };
			fileDraft = { ...fileDraft, [target]: res.content };
		} catch (err) {
			if (!disposed) error = err instanceof Error ? err.message : String(err);
		} finally {
			if (!disposed) fileLoading = false;
		}
	}

	async function saveFile(target: SquidFileTarget) {
		if (!canControl || fileSaving) return;
		fileSaving = true;
		error = null;
		notice = null;
		try {
			const res = await api.writeFile(target, fileDraft[target]);
			if (disposed) return;
			notice = t('app.squid.fileSaved', { path: res.path, bytes: String(res.bytes) });
			await loadFile(target);
		} catch (err) {
			if (!disposed) error = err instanceof Error ? err.message : String(err);
		} finally {
			if (!disposed) fileSaving = false;
		}
	}

	async function handleService(action: SquidAction) {
		if (!canControl || busyAction) return;
		busyAction = action;
		error = null;
		notice = null;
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

	$effect(() => {
		if (activeTab === 'advanced' && !fileData[activeFileTab] && !fileLoading) {
			void loadFile(activeFileTab);
		}
	});

	function selectFileTab(target: SquidFileTarget) {
		activeFileTab = target;
		if (!fileData[target]) {
			void loadFile(target);
		}
	}

	onMount(async () => {
		try {
			await uci.load('squid');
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
			<h1 class="text-2xl font-bold">{t('app.squid.title')}</h1>
			<p class="text-base-content/70 mt-1 text-sm">{t('app.squid.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status?.version}
				<span class="badge badge-outline font-mono">v{status.version}</span>
			{/if}
			{#if status}
				{#if status.running}
					<span class="badge badge-success">
						{t('app.squid.runningPid', { pid: String(status.pid ?? '') })}
					</span>
				{:else}
					<span class="badge badge-ghost">{t('app.squid.stopped')}</span>
				{/if}
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				onclick={() => void loadStatus()}
				disabled={refreshing}
				data-testid="squid-refresh"
			>
				<RefreshCw class="h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
				{t('app.squid.refresh')}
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
			<span>{t('app.squid.loading')}</span>
		</div>
	{:else if status && !status.installed}
		<div role="alert" class="alert alert-warning text-sm">{t('app.squid.notInstalled')}</div>
	{:else if status}
		<Section title={t('app.squid.serviceSection')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span class="badge {status.running ? 'badge-success' : 'badge-ghost'}">
						{status.running ? t('app.squid.statusRunning') : t('app.squid.stopped')}
					</span>
					<span class="badge {status.enabled ? 'badge-info' : 'badge-ghost'}">
						{status.enabled ? t('app.squid.bootEnabled') : t('app.squid.bootDisabled')}
					</span>
					{#if status.has_ssl_crtd}
						<span class="badge badge-outline">SSL-CRTD</span>
					{/if}
					{#if status.has_icmp}
						<span class="badge badge-outline">ICMP</span>
					{/if}
					{#if status.job?.running}
						<span class="badge badge-warning">{t('app.squid.jobRunning')}</span>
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
								data-testid="squid-restart"
							>
								<RotateCw class="h-4 w-4" />
								{t('app.squid.restart')}
							</button>
							<button
								type="button"
								class="btn btn-sm btn-error btn-outline"
								onclick={() => void handleService('stop')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="squid-stop"
							>
								<Square class="h-4 w-4" />
								{t('app.squid.stop')}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-sm btn-primary"
								onclick={() => void handleService('start')}
								disabled={busyAction !== null || status.job?.running}
								data-testid="squid-start"
							>
								<Play class="h-4 w-4" />
								{t('app.squid.start')}
							</button>
						{/if}
						<button
							type="button"
							class="btn btn-sm btn-ghost"
							onclick={() =>
								void handleService(status?.enabled ? 'disable' : 'enable')}
							disabled={busyAction !== null || status.job?.running}
							data-testid="squid-boot-toggle"
						>
							<Power class="h-4 w-4" />
							{status.enabled
								? t('app.squid.disableBoot')
								: t('app.squid.enableBoot')}
						</button>
					</div>
				{:else}
					<span class="text-base-content/70 text-sm">{t('app.squid.readOnlyNotice')}</span
					>
				{/if}
			</div>
		</Section>

		<Tabs tabs={mainTabs} bind:active={activeTab}>
			{#snippet children(tab)}
				{#if tab === 'general'}
					<Section title={t('app.squid.generalSection')}>
						<div class="grid grid-cols-1 gap-4 md:grid-cols-2">
							<div>
								<label
									for="squid-config-file"
									class="mb-1 block text-sm font-medium"
								>
									{t('app.squid.configFile')}
								</label>
								<input
									id="squid-config-file"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={configFileVal}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('config_file', e.currentTarget.value)}
									data-testid="squid-config-file"
								/>
								{#if configFileError}
									<p class="text-error mt-1 text-xs">
										{t('app.squid.fileMustBeInEtcSquid')}
									</p>
								{/if}
							</div>

							<div>
								<label
									for="squid-mime-table"
									class="mb-1 block text-sm font-medium"
								>
									{t('app.squid.mimeTable')}
								</label>
								<input
									id="squid-mime-table"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={mimeTableVal}
									disabled={!canWriteUci}
									oninput={(e) => setOpt('mime_table', e.currentTarget.value)}
									data-testid="squid-mime-table"
								/>
								{#if mimeTableError}
									<p class="text-error mt-1 text-xs">
										{t('app.squid.fileMustBeInEtcSquid')}
									</p>
								{/if}
							</div>

							<div>
								<label for="squid-http-port" class="mb-1 block text-sm font-medium">
									{t('app.squid.httpPort')}
								</label>
								<input
									id="squid-http-port"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={httpPortVal}
									placeholder="3128"
									disabled={!canWriteUci}
									oninput={(e) => setOpt('http_port', e.currentTarget.value)}
									data-testid="squid-http-port"
								/>
								{#if portError}
									<p class="text-error mt-1 text-xs">
										{t('app.squid.portInvalid')}
									</p>
								{/if}
							</div>

							<div>
								<label
									for="squid-http-port-options"
									class="mb-1 block text-sm font-medium"
								>
									{t('app.squid.httpPortOptions')}
								</label>
								<input
									id="squid-http-port-options"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={httpPortOptionsVal}
									placeholder="intercept"
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt('http_port_options', e.currentTarget.value)}
									data-testid="squid-http-port-options"
								/>
							</div>

							<div>
								<label
									for="squid-visible-hostname"
									class="mb-1 block text-sm font-medium"
								>
									{t('app.squid.visibleHostname')}
								</label>
								<input
									id="squid-visible-hostname"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={visibleHostnameVal}
									placeholder="OpenWrt"
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt('visible_hostname', e.currentTarget.value)}
									data-testid="squid-visible-hostname"
								/>
							</div>

							<div>
								<label
									for="squid-coredump-dir"
									class="mb-1 block text-sm font-medium"
								>
									{t('app.squid.coredumpDir')}
								</label>
								<input
									id="squid-coredump-dir"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={coredumpDirVal}
									placeholder="/tmp/squid"
									disabled={!canWriteUci}
									oninput={(e) => setOpt('coredump_dir', e.currentTarget.value)}
									data-testid="squid-coredump-dir"
								/>
								{#if coredumpError}
									<p class="text-error mt-1 text-xs">
										{t('app.squid.dirInvalid')}
									</p>
								{/if}
							</div>

							<div>
								<label for="squid-ssldb" class="mb-1 block text-sm font-medium">
									{t('app.squid.ssldb')}
								</label>
								<input
									id="squid-ssldb"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={ssldbVal}
									placeholder="/tmp/squid/ssldb"
									disabled={!canWriteUci}
									oninput={(e) => setOpt('ssldb', e.currentTarget.value)}
									data-testid="squid-ssldb"
								/>
								{#if ssldbError}
									<p class="text-error mt-1 text-xs">
										{t('app.squid.dirInvalid')}
									</p>
								{/if}
							</div>

							<div>
								<label
									for="squid-ssldb-options"
									class="mb-1 block text-sm font-medium"
								>
									{t('app.squid.ssldbOptions')}
								</label>
								<input
									id="squid-ssldb-options"
									type="text"
									class="input input-sm input-bordered w-full font-mono"
									value={ssldbOptionsVal}
									placeholder="-M 4MB"
									disabled={!canWriteUci}
									oninput={(e) => setOpt('ssldb_options', e.currentTarget.value)}
									data-testid="squid-ssldb-options"
								/>
							</div>
						</div>

						<div class="border-base-300 mt-4 border-t pt-4">
							<label
								class="inline-flex cursor-pointer items-center gap-2 text-sm font-medium"
							>
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={pingerEnableVal}
									disabled={!canWriteUci || !status?.has_icmp}
									onchange={(e) =>
										uci.set(
											'squid',
											'squid',
											'pinger_enable',
											e.currentTarget.checked ? 'on' : 'off',
										)}
									data-testid="squid-pinger-enable"
								/>
								<span>{t('app.squid.pingerEnable')}</span>
							</label>
							{#if !status?.has_icmp}
								<p class="text-base-content/70 mt-1 text-xs">
									{t('app.squid.pingerDisabledHint')}
								</p>
							{/if}
						</div>
					</Section>
				{:else}
					<Section title={t('app.squid.advancedSection')}>
						<p class="text-base-content/70 mb-4 text-sm">
							{t('app.squid.advancedHint')}
						</p>
						<div class="mb-4 flex flex-wrap gap-2">
							<button
								type="button"
								class="btn btn-sm {activeFileTab === 'config_file'
									? 'btn-primary'
									: 'btn-outline'}"
								onclick={() => selectFileTab('config_file')}
								data-testid="squid-file-tab-config"
							>
								{t('app.squid.configFile')} ({status?.config_file ?? ''})
							</button>
							<button
								type="button"
								class="btn btn-sm {activeFileTab === 'mime_table'
									? 'btn-primary'
									: 'btn-outline'}"
								onclick={() => selectFileTab('mime_table')}
								data-testid="squid-file-tab-mime"
							>
								{t('app.squid.mimeTable')} ({status?.mime_table ?? ''})
							</button>
						</div>

						{#if fileLoading}
							<div class="flex items-center gap-2 py-4 text-sm">
								<span class="loading loading-spinner loading-sm"></span>
								<span>{t('app.squid.loadingFile')}</span>
							</div>
						{:else}
							<label
								for="squid-file-editor"
								class="mb-1 block font-mono text-xs font-medium"
							>
								{fileData[activeFileTab]?.path ?? status?.[activeFileTab] ?? ''}
							</label>
							<textarea
								id="squid-file-editor"
								class="textarea textarea-bordered w-full font-mono text-xs"
								rows="18"
								spellcheck="false"
								readonly={!canControl}
								value={fileDraft[activeFileTab]}
								oninput={(e) => {
									fileDraft = {
										...fileDraft,
										[activeFileTab]: e.currentTarget.value,
									};
								}}
								data-testid="squid-file-editor"></textarea>
							{#if canControl}
								<div class="mt-3 flex justify-end gap-2">
									<button
										type="button"
										class="btn btn-sm btn-ghost"
										onclick={() => void loadFile(activeFileTab)}
										disabled={fileSaving}
									>
										<RefreshCw class="h-4 w-4" />
										{t('app.squid.reloadFile')}
									</button>
									<button
										type="button"
										class="btn btn-sm btn-primary"
										onclick={() => void saveFile(activeFileTab)}
										disabled={fileSaving}
										data-testid="squid-file-save"
									>
										<Save class="h-4 w-4" />
										{t('app.squid.saveFile')}
									</button>
								</div>
							{/if}
						{/if}
					</Section>
				{/if}
			{/snippet}
		</Tabs>
	{/if}
</div>
