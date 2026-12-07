<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { Play, Plus, RefreshCw, RotateCw, Save, Square, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import {
		getStats,
		getStatus,
		readConfigFile,
		runService,
		writeConfigFile,
		type UnboundAction,
		type UnboundFileContent,
		type UnboundFileName,
		type UnboundStats,
		type UnboundStatus,
		type UnboundWritableFile,
	} from './api';
	import { flagOpt, listStr, splitTokens, strOpt, validPort, validSectionName } from './unbound';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const canWriteUci = $derived(host.uci.canWrite('unbound'));
	const canControl = $derived(host.hasAccess('nuci-app-unbound', 'write'));

	let activeTab = $state('settings');
	let status = $state<UnboundStatus | null>(null);
	let stats = $state<UnboundStats | null>(null);
	let newZoneName = $state('');

	let selectedFile = $state<UnboundFileName>('srv');
	let fileData = $state<UnboundFileContent | null>(null);
	let fileDraft = $state('');
	let savingFile = $state(false);
	let savedMessage = $state<string | null>(null);

	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	const mainSec = $derived(uci.sections('unbound', 'unbound')[0] ?? null);
	const mainId = $derived(mainSec?.['.name'] ?? 'ub_main');
	const zones = $derived(uci.sections('unbound', 'zone'));

	const tabs = $derived([
		{ id: 'settings', label: t('app.unbound.tab_settings') },
		{ id: 'zones', label: t('app.unbound.tab_zones') },
		{ id: 'files', label: t('app.unbound.tab_files') },
		{ id: 'status', label: t('app.unbound.tab_status') },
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
			const [st, , statsData, fileRes] = await Promise.all([
				getStatus(host),
				uci.load('unbound'),
				getStats(host),
				readConfigFile(host, selectedFile),
			]);
			status = st;
			stats = statsData;
			fileData = fileRes;
			fileDraft = fileRes.content;
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	async function refreshStatus(): Promise<void> {
		try {
			const [st, statsData] = await Promise.all([getStatus(host), getStats(host)]);
			status = st;
			stats = statsData;
			if (!st.job.running) stopPoll();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function triggerService(action: UnboundAction): Promise<void> {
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
			error = t('app.unbound.error_service', { error: msg });
			toasts.error(error);
		} finally {
			busy = false;
		}
	}

	function setOpt(section: string, key: string, value: string): void {
		if (!canWriteUci) return;
		const trimmed = value.trim();
		uci.set('unbound', section, key, trimmed === '' ? undefined : trimmed);
	}

	function setFlag(section: string, key: string, value: boolean): void {
		if (!canWriteUci) return;
		uci.set('unbound', section, key, value ? '1' : '0');
	}

	function setList(section: string, key: string, text: string): void {
		if (!canWriteUci) return;
		const items = splitTokens(text);
		uci.set('unbound', section, key, items.length === 0 ? undefined : items);
	}

	function addZone(): void {
		if (!canWriteUci) return;
		const name = newZoneName.trim();
		if (!validSectionName(name) || zones.some((z) => z['.name'] === name)) return;
		uci.add('unbound', 'zone', name);
		uci.set('unbound', name, 'enabled', '0');
		uci.set('unbound', name, 'fallback', '1');
		uci.set('unbound', name, 'zone_type', 'forward_zone');
		newZoneName = '';
	}

	function removeZone(section: string): void {
		if (!canWriteUci) return;
		uci.remove('unbound', section);
	}

	async function loadSelectedFile(name: UnboundFileName): Promise<void> {
		selectedFile = name;
		savedMessage = null;
		try {
			const res = await readConfigFile(host, name);
			fileData = res;
			fileDraft = res.content;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function saveFile(): Promise<void> {
		if (!canControl || selectedFile === 'generated') return;
		savingFile = true;
		savedMessage = null;
		error = null;
		try {
			const res = await writeConfigFile(host, selectedFile as UnboundWritableFile, fileDraft);
			savedMessage = t('app.unbound.saved_file', { path: res.path });
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			error = t('app.unbound.error_save', { error: msg });
			toasts.error(error);
		} finally {
			savingFile = false;
		}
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
			<h1 class="text-2xl font-semibold">{t('app.unbound.title')}</h1>
			<p class="text-sm text-base-content/70">{t('app.unbound.subtitle')}</p>
		</div>
		<button
			type="button"
			class="btn btn-sm btn-ghost gap-2"
			data-testid="unbound-refresh"
			disabled={loading}
			onclick={() => void loadAll()}
		>
			<RefreshCw class="h-4 w-4" />
			{t('app.unbound.refresh')}
		</button>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">{error}</div>
	{/if}

	{#if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">
			{t('app.unbound.not_installed')}
		</div>
	{/if}

	{#if status}
		<Section title={t('app.unbound.service')}>
			<div class="flex flex-wrap items-center justify-between gap-4">
				<div class="flex flex-wrap items-center gap-2">
					<span
						class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
						data-testid="unbound-state"
					>
						{status.running ? t('app.unbound.running') : t('app.unbound.stopped')}
					</span>
					<span class="badge badge-outline">
						{status.enabled
							? t('app.unbound.boot_enabled')
							: t('app.unbound.boot_disabled')}
					</span>
					{#each status.instances as inst (inst.name)}
						{#if inst.pid}
							<span class="badge badge-ghost font-mono text-xs">
								{t('app.unbound.pid', { pid: String(inst.pid) })}
							</span>
						{/if}
					{/each}
					{#if status.job.running}
						<span class="text-xs text-base-content/70"
							>{t('app.unbound.job_running')}</span
						>
					{/if}
				</div>

				<div class="flex flex-wrap gap-2">
					{#if status.running}
						<button
							type="button"
							class="btn btn-sm btn-warning gap-1"
							data-testid="unbound-stop"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('stop')}
						>
							<Square class="h-3.5 w-3.5" />
							{t('app.unbound.stop')}
						</button>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="unbound-restart"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('restart')}
						>
							<RotateCw class="h-3.5 w-3.5" />
							{t('app.unbound.restart')}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm btn-primary gap-1"
							data-testid="unbound-start"
							disabled={!canControl ||
								busy ||
								status.job.running ||
								!status.installed}
							onclick={() => void triggerService('start')}
						>
							<Play class="h-3.5 w-3.5" />
							{t('app.unbound.start')}
						</button>
					{/if}
					<button
						type="button"
						class="btn btn-sm btn-ghost"
						data-testid="unbound-boot"
						disabled={!canControl || busy || status.job.running || !status.installed}
						onclick={() => void triggerService(status?.enabled ? 'disable' : 'enable')}
					>
						{status.enabled
							? t('app.unbound.disable_boot')
							: t('app.unbound.enable_boot')}
					</button>
				</div>
			</div>
		</Section>
	{/if}

	<Tabs {tabs} bind:active={activeTab}>
		{#snippet children(tab)}
			{#if tab === 'settings' && mainSec}
				{@const manual = flagOpt(mainSec, 'manual_conf', false)}
				{@const validator = flagOpt(mainSec, 'validator', false)}
				{@const dns64 = flagOpt(mainSec, 'dns64', false)}
				{@const port = strOpt(mainSec, 'listen_port', '53')}
				<div class="space-y-6">
					<Section title={t('app.unbound.sec_basic')}>
						<div class="flex flex-wrap gap-6 mb-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid="unbound-enabled"
									disabled={!canWriteUci}
									checked={flagOpt(mainSec, 'enabled', false)}
									onchange={(e) =>
										setFlag(mainId, 'enabled', e.currentTarget.checked)}
								/>
								<span>{t('app.unbound.enabled')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									data-testid="unbound-manual"
									disabled={!canWriteUci}
									checked={manual}
									onchange={(e) =>
										setFlag(mainId, 'manual_conf', e.currentTarget.checked)}
								/>
								<span>{t('app.unbound.manual_conf')}</span>
							</label>
							{#if !manual}
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(mainSec, 'localservice', true)}
										onchange={(e) =>
											setFlag(
												mainId,
												'localservice',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.unbound.localservice')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={validator}
										onchange={(e) =>
											setFlag(mainId, 'validator', e.currentTarget.checked)}
									/>
									<span>{t('app.unbound.validator')}</span>
								</label>
								{#if validator}
									<label
										class="inline-flex cursor-pointer items-center gap-2 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-sm"
											disabled={!canWriteUci}
											checked={flagOpt(mainSec, 'validator_ntp', true)}
											onchange={(e) =>
												setFlag(
													mainId,
													'validator_ntp',
													e.currentTarget.checked,
												)}
										/>
										<span>{t('app.unbound.validator_ntp')}</span>
									</label>
								{/if}
							{/if}
						</div>

						{#if !manual}
							<div class="grid gap-4 md:grid-cols-3">
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-port">
										{t('app.unbound.listen_port')}
									</label>
									<input
										id="ub-port"
										type="text"
										class="input input-bordered input-sm w-full"
										data-testid="unbound-port"
										disabled={!canWriteUci}
										placeholder="53"
										value={port}
										oninput={(e) =>
											setOpt(mainId, 'listen_port', e.currentTarget.value)}
									/>
									{#if !validPort(port)}
										<p class="mt-1 text-xs text-error">
											{t('app.unbound.invalid_port')}
										</p>
									{/if}
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-ctl">
										{t('app.unbound.unbound_control')}
									</label>
									<select
										id="ub-ctl"
										class="select select-bordered select-sm w-full"
										data-testid="unbound-control"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'unbound_control', '0')}
										onchange={(e) =>
											setOpt(
												mainId,
												'unbound_control',
												e.currentTarget.value,
											)}
									>
										<option value="0">{t('app.unbound.ctl_0')}</option>
										<option value="1">{t('app.unbound.ctl_1')}</option>
										<option value="2">{t('app.unbound.ctl_2')}</option>
										<option value="3">{t('app.unbound.ctl_3')}</option>
										<option value="4">{t('app.unbound.ctl_4')}</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-verb">
										{t('app.unbound.verbosity')}
									</label>
									<select
										id="ub-verb"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'verbosity', '1')}
										onchange={(e) =>
											setOpt(mainId, 'verbosity', e.currentTarget.value)}
									>
										{#each ['0', '1', '2', '3', '4', '5'] as lvl (lvl)}
											<option value={lvl}>{lvl}</option>
										{/each}
									</select>
								</div>
							</div>
						{/if}
					</Section>

					{#if !manual}
						<Section title={t('app.unbound.sec_advanced')}>
							<div class="flex flex-wrap gap-6 mb-4">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(mainSec, 'rebind_localhost', false)}
										onchange={(e) =>
											setFlag(
												mainId,
												'rebind_localhost',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.unbound.rebind_localhost')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={dns64}
										onchange={(e) =>
											setFlag(mainId, 'dns64', e.currentTarget.checked)}
									/>
									<span>{t('app.unbound.dns64')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(mainSec, 'exclude_ipv6_ga', false)}
										onchange={(e) =>
											setFlag(
												mainId,
												'exclude_ipv6_ga',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.unbound.exclude_ipv6_ga')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(mainSec, 'hide_binddata', true)}
										onchange={(e) =>
											setFlag(
												mainId,
												'hide_binddata',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.unbound.hide_binddata')}</span>
								</label>
							</div>
							<div class="grid gap-4 md:grid-cols-3">
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-rebind">
										{t('app.unbound.rebind_protection')}
									</label>
									<select
										id="ub-rebind"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'rebind_protection', '1')}
										onchange={(e) =>
											setOpt(
												mainId,
												'rebind_protection',
												e.currentTarget.value,
											)}
									>
										<option value="0">{t('app.unbound.rebind_0')}</option>
										<option value="1">{t('app.unbound.rebind_1')}</option>
										<option value="2">{t('app.unbound.rebind_2')}</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-rootage">
										{t('app.unbound.root_age')}
									</label>
									<input
										id="ub-rootage"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'root_age', '9')}
										oninput={(e) =>
											setOpt(mainId, 'root_age', e.currentTarget.value)}
									/>
								</div>
								{#if dns64}
									<div>
										<label
											class="mb-1 block text-sm font-medium"
											for="ub-dns64"
										>
											{t('app.unbound.dns64_prefix')}
										</label>
										<input
											id="ub-dns64"
											type="text"
											class="input input-bordered input-sm w-full"
											disabled={!canWriteUci}
											value={strOpt(mainSec, 'dns64_prefix', '64:ff9b::/96')}
											oninput={(e) =>
												setOpt(
													mainId,
													'dns64_prefix',
													e.currentTarget.value,
												)}
										/>
									</div>
								{/if}
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-iflan">
										{t('app.unbound.iface_lan')}
									</label>
									<input
										id="ub-iflan"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="lan"
										value={listStr(mainSec, 'iface_lan')}
										oninput={(e) =>
											setList(mainId, 'iface_lan', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-ifwan">
										{t('app.unbound.iface_wan')}
									</label>
									<input
										id="ub-ifwan"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="wan"
										value={listStr(mainSec, 'iface_wan')}
										oninput={(e) =>
											setList(mainId, 'iface_wan', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-iftrig">
										{t('app.unbound.iface_trig')}
									</label>
									<input
										id="ub-iftrig"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="lan wan"
										value={listStr(mainSec, 'iface_trig')}
										oninput={(e) =>
											setList(mainId, 'iface_trig', e.currentTarget.value)}
									/>
								</div>
								<div class="md:col-span-3">
									<label class="mb-1 block text-sm font-medium" for="ub-insec">
										{t('app.unbound.domain_insecure')}
									</label>
									<input
										id="ub-insec"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="ntp.example.com"
										value={listStr(mainSec, 'domain_insecure')}
										oninput={(e) =>
											setList(
												mainId,
												'domain_insecure',
												e.currentTarget.value,
											)}
									/>
								</div>
							</div>
						</Section>

						<Section title={t('app.unbound.sec_dhcp')}>
							<div class="grid gap-4 md:grid-cols-3">
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-dhcpl">
										{t('app.unbound.dhcp_link')}
									</label>
									<select
										id="ub-dhcpl"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'dhcp_link', 'none')}
										onchange={(e) =>
											setOpt(mainId, 'dhcp_link', e.currentTarget.value)}
									>
										<option value="none">{t('app.unbound.dhcp_none')}</option>
										<option value="dnsmasq">dnsmasq</option>
										<option value="odhcpd">odhcpd</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-dom">
										{t('app.unbound.domain')}
									</label>
									<input
										id="ub-dom"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										placeholder="lan"
										value={strOpt(mainSec, 'domain', 'lan')}
										oninput={(e) =>
											setOpt(mainId, 'domain', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-domtype">
										{t('app.unbound.domain_type')}
									</label>
									<select
										id="ub-domtype"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'domain_type', 'static')}
										onchange={(e) =>
											setOpt(mainId, 'domain_type', e.currentTarget.value)}
									>
										<option value="static">static</option>
										<option value="transparent">transparent</option>
										<option value="deny">deny</option>
										<option value="refuse">refuse</option>
									</select>
								</div>
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for="ub-localfqdn"
									>
										{t('app.unbound.add_local_fqdn')}
									</label>
									<select
										id="ub-localfqdn"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'add_local_fqdn', '1')}
										onchange={(e) =>
											setOpt(mainId, 'add_local_fqdn', e.currentTarget.value)}
									>
										{#each ['0', '1', '2', '3', '4'] as v (v)}
											<option value={v}>{v}</option>
										{/each}
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-wanfqdn">
										{t('app.unbound.add_wan_fqdn')}
									</label>
									<select
										id="ub-wanfqdn"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'add_wan_fqdn', '0')}
										onchange={(e) =>
											setOpt(mainId, 'add_wan_fqdn', e.currentTarget.value)}
									>
										{#each ['0', '1', '2', '3', '4'] as v (v)}
											<option value={v}>{v}</option>
										{/each}
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-extradns">
										{t('app.unbound.add_extra_dns')}
									</label>
									<select
										id="ub-extradns"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'add_extra_dns', '0')}
										onchange={(e) =>
											setOpt(mainId, 'add_extra_dns', e.currentTarget.value)}
									>
										{#each ['0', '1', '2', '3'] as v (v)}
											<option value={v}>{v}</option>
										{/each}
									</select>
								</div>
							</div>
						</Section>

						<Section title={t('app.unbound.sec_resource')}>
							<div class="flex flex-wrap gap-6 mb-4">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(mainSec, 'query_minimize', false)}
										onchange={(e) =>
											setFlag(
												mainId,
												'query_minimize',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.unbound.query_minimize')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(mainSec, 'query_min_strict', false)}
										onchange={(e) =>
											setFlag(
												mainId,
												'query_min_strict',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.unbound.query_min_strict')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										disabled={!canWriteUci}
										checked={flagOpt(mainSec, 'extended_stats', false)}
										onchange={(e) =>
											setFlag(
												mainId,
												'extended_stats',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.unbound.extended_stats')}</span>
								</label>
							</div>
							<div class="grid gap-4 md:grid-cols-3">
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-proto">
										{t('app.unbound.protocol')}
									</label>
									<select
										id="ub-proto"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'protocol', 'default')}
										onchange={(e) =>
											setOpt(mainId, 'protocol', e.currentTarget.value)}
									>
										<option value="default">default</option>
										<option value="ip4_only">ip4_only</option>
										<option value="ip6_local">ip6_local</option>
										<option value="ip6_only">ip6_only</option>
										<option value="ip6_prefer">ip6_prefer</option>
										<option value="mixed">mixed</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-res">
										{t('app.unbound.resource')}
									</label>
									<select
										id="ub-res"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'resource', 'default')}
										onchange={(e) =>
											setOpt(mainId, 'resource', e.currentTarget.value)}
									>
										<option value="default">default</option>
										<option value="tiny">tiny</option>
										<option value="small">small</option>
										<option value="medium">medium</option>
										<option value="large">large</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-rec">
										{t('app.unbound.recursion')}
									</label>
									<select
										id="ub-rec"
										class="select select-bordered select-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'recursion', 'default')}
										onchange={(e) =>
											setOpt(mainId, 'recursion', e.currentTarget.value)}
									>
										<option value="default">default</option>
										<option value="passive">passive</option>
										<option value="aggressive">aggressive</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-edns">
										{t('app.unbound.edns_size')}
									</label>
									<input
										id="ub-edns"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'edns_size', '1232')}
										oninput={(e) =>
											setOpt(mainId, 'edns_size', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-ttlmin">
										{t('app.unbound.ttl_min')}
									</label>
									<input
										id="ub-ttlmin"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'ttl_min', '120')}
										oninput={(e) =>
											setOpt(mainId, 'ttl_min', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-ttlneg">
										{t('app.unbound.ttl_neg_max')}
									</label>
									<input
										id="ub-ttlneg"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'ttl_neg_max', '1000')}
										oninput={(e) =>
											setOpt(mainId, 'ttl_neg_max', e.currentTarget.value)}
									/>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="ub-rl">
										{t('app.unbound.rate_limit')}
									</label>
									<input
										id="ub-rl"
										type="text"
										class="input input-bordered input-sm w-full"
										disabled={!canWriteUci}
										value={strOpt(mainSec, 'rate_limit', '0')}
										oninput={(e) =>
											setOpt(mainId, 'rate_limit', e.currentTarget.value)}
									/>
								</div>
							</div>
						</Section>
					{/if}
				</div>
			{:else if tab === 'zones'}
				<Section title={t('app.unbound.zones_title')}>
					<div class="mb-4 flex flex-wrap items-end gap-2">
						<div>
							<label class="mb-1 block text-sm font-medium" for="ub-new-zone">
								{t('app.unbound.new_zone_name')}
							</label>
							<input
								id="ub-new-zone"
								type="text"
								class="input input-bordered input-sm w-56"
								data-testid="unbound-new-zone"
								disabled={!canWriteUci}
								placeholder="fwd_custom"
								bind:value={newZoneName}
							/>
						</div>
						<button
							type="button"
							class="btn btn-sm btn-outline gap-1"
							data-testid="unbound-add-zone"
							disabled={!canWriteUci || !validSectionName(newZoneName)}
							onclick={addZone}
						>
							<Plus class="h-3.5 w-3.5" />
							{t('app.unbound.add_zone')}
						</button>
					</div>

					{#if zones.length === 0}
						<p class="text-sm text-base-content/70">{t('app.unbound.no_zones')}</p>
					{:else}
						<div class="space-y-4">
							{#each zones as z (z['.name'])}
								{@const zId = z['.name']}
								{@const zType = strOpt(z, 'zone_type', 'forward_zone')}
								{@const zTls = flagOpt(z, 'tls_upstream', false)}
								<div
									class="rounded-box border border-base-300 bg-base-100 p-4 space-y-3"
								>
									<div class="flex flex-wrap items-center justify-between gap-2">
										<h3 class="font-semibold font-mono text-sm">{zId}</h3>
										<button
											type="button"
											class="btn btn-xs btn-ghost text-error gap-1"
											disabled={!canWriteUci}
											onclick={() => removeZone(zId)}
										>
											<Trash2 class="h-3.5 w-3.5" />
											{t('app.unbound.remove')}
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
												checked={flagOpt(z, 'enabled', false)}
												onchange={(e) =>
													setFlag(
														zId,
														'enabled',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.unbound.zone_enabled')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												disabled={!canWriteUci}
												checked={flagOpt(z, 'fallback', true)}
												onchange={(e) =>
													setFlag(
														zId,
														'fallback',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.unbound.zone_fallback')}</span>
										</label>
										{#if zType === 'forward_zone'}
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-sm"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-sm"
													disabled={!canWriteUci}
													checked={zTls}
													onchange={(e) =>
														setFlag(
															zId,
															'tls_upstream',
															e.currentTarget.checked,
														)}
												/>
												<span>{t('app.unbound.zone_tls')}</span>
											</label>
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-sm"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-sm"
													disabled={!canWriteUci}
													checked={flagOpt(z, 'resolv_conf', false)}
													onchange={(e) =>
														setFlag(
															zId,
															'resolv_conf',
															e.currentTarget.checked,
														)}
												/>
												<span>{t('app.unbound.zone_resolv_conf')}</span>
											</label>
										{/if}
									</div>

									<div class="grid gap-3 md:grid-cols-3">
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`z-type-${zId}`}
											>
												{t('app.unbound.zone_type')}
											</label>
											<select
												id={`z-type-${zId}`}
												class="select select-bordered select-sm w-full"
												disabled={!canWriteUci}
												value={zType}
												onchange={(e) =>
													setOpt(zId, 'zone_type', e.currentTarget.value)}
											>
												<option value="forward_zone"
													>{t('app.unbound.zone_forward')}</option
												>
												<option value="stub_zone"
													>{t('app.unbound.zone_stub')}</option
												>
												<option value="auth_zone"
													>{t('app.unbound.zone_auth')}</option
												>
											</select>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`z-names-${zId}`}
											>
												{t('app.unbound.zone_names')}
											</label>
											<input
												id={`z-names-${zId}`}
												type="text"
												class="input input-bordered input-sm w-full"
												disabled={!canWriteUci}
												placeholder="."
												value={listStr(z, 'zone_name')}
												oninput={(e) =>
													setList(
														zId,
														'zone_name',
														e.currentTarget.value,
													)}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`z-srvs-${zId}`}
											>
												{t('app.unbound.zone_servers')}
											</label>
											<input
												id={`z-srvs-${zId}`}
												type="text"
												class="input input-bordered input-sm w-full"
												disabled={!canWriteUci}
												placeholder="1.1.1.1 1.0.0.1"
												value={listStr(z, 'server')}
												oninput={(e) =>
													setList(zId, 'server', e.currentTarget.value)}
											/>
										</div>
										{#if zType === 'forward_zone' && zTls}
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`z-tlsidx-${zId}`}
												>
													{t('app.unbound.zone_tls_index')}
												</label>
												<input
													id={`z-tlsidx-${zId}`}
													type="text"
													class="input input-bordered input-sm w-full"
													disabled={!canWriteUci}
													placeholder="dns.example.net"
													value={strOpt(z, 'tls_index')}
													oninput={(e) =>
														setOpt(
															zId,
															'tls_index',
															e.currentTarget.value,
														)}
												/>
											</div>
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`z-tlsport-${zId}`}
												>
													{t('app.unbound.zone_tls_port')}
												</label>
												<input
													id={`z-tlsport-${zId}`}
													type="text"
													class="input input-bordered input-sm w-full"
													disabled={!canWriteUci}
													placeholder="853"
													value={strOpt(z, 'tls_port')}
													oninput={(e) =>
														setOpt(
															zId,
															'tls_port',
															e.currentTarget.value,
														)}
												/>
											</div>
										{:else if zType === 'auth_zone'}
											<div class="md:col-span-2">
												<label
													class="mb-1 block text-sm font-medium"
													for={`z-url-${zId}`}
												>
													{t('app.unbound.zone_url_dir')}
												</label>
												<input
													id={`z-url-${zId}`}
													type="text"
													class="input input-bordered input-sm w-full"
													disabled={!canWriteUci}
													placeholder="https://www.internic.net/domain/"
													value={strOpt(z, 'url_dir')}
													oninput={(e) =>
														setOpt(
															zId,
															'url_dir',
															e.currentTarget.value,
														)}
												/>
											</div>
										{:else}
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for={`z-port-${zId}`}
												>
													{t('app.unbound.zone_port')}
												</label>
												<input
													id={`z-port-${zId}`}
													type="text"
													class="input input-bordered input-sm w-full"
													disabled={!canWriteUci}
													placeholder="53"
													value={strOpt(z, 'port')}
													oninput={(e) =>
														setOpt(zId, 'port', e.currentTarget.value)}
												/>
											</div>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{:else if tab === 'files'}
				<Section title={t('app.unbound.file_select')}>
					<div class="space-y-4">
						<div class="flex flex-wrap items-center gap-3">
							<select
								class="select select-bordered select-sm max-w-md"
								aria-label={t('app.unbound.file_select')}
								data-testid="unbound-file-select"
								value={selectedFile}
								onchange={(e) =>
									void loadSelectedFile(e.currentTarget.value as UnboundFileName)}
							>
								<option value="srv">{t('app.unbound.file_srv')}</option>
								<option value="ext">{t('app.unbound.file_ext')}</option>
								<option value="manual">{t('app.unbound.file_manual')}</option>
								<option value="generated">{t('app.unbound.file_generated')}</option>
							</select>
							{#if fileData?.writable}
								<button
									type="button"
									class="btn btn-sm btn-primary gap-1"
									data-testid="unbound-file-save"
									disabled={!canControl || savingFile}
									onclick={() => void saveFile()}
								>
									<Save class="h-3.5 w-3.5" />
									{t('app.unbound.save_file')}
								</button>
							{:else}
								<span class="text-xs text-base-content/70"
									>{t('app.unbound.readonly_file')}</span
								>
							{/if}
						</div>

						{#if savedMessage}
							<div class="alert alert-success text-sm" role="status">
								{savedMessage}
							</div>
						{/if}

						<textarea
							class="textarea textarea-bordered w-full font-mono text-xs"
							rows="16"
							data-testid="unbound-file-editor"
							readonly={!fileData?.writable || !canControl}
							bind:value={fileDraft}></textarea>
					</div>
				</Section>
			{:else if tab === 'status'}
				<div class="space-y-6">
					<Section title={t('app.unbound.stats_title')}>
						{#if !status?.has_control}
							<p class="text-sm text-base-content/70">
								{t('app.unbound.no_control')}
							</p>
						{:else if stats?.stats}
							<pre
								class="max-h-72 overflow-auto rounded-box bg-base-200 p-3 font-mono text-xs"
								data-testid="unbound-stats-output">{stats.stats}</pre>
						{:else}
							<p class="text-sm text-base-content/70">{t('app.unbound.no_stats')}</p>
						{/if}
					</Section>

					{#if stats?.local_zones}
						<Section title={t('app.unbound.local_zones')}>
							<pre
								class="max-h-60 overflow-auto rounded-box bg-base-200 p-3 font-mono text-xs">{stats.local_zones}</pre>
						</Section>
					{/if}

					{#if stats?.local_data}
						<Section title={t('app.unbound.local_data')}>
							<pre
								class="max-h-60 overflow-auto rounded-box bg-base-200 p-3 font-mono text-xs">{stats.local_data}</pre>
						</Section>
					{/if}

					<Section title={t('app.unbound.syslog')}>
						{#if stats?.log}
							<pre
								class="max-h-72 overflow-auto rounded-box bg-base-200 p-3 font-mono text-xs">{stats.log}</pre>
						{:else}
							<p class="text-sm text-base-content/70">{t('app.unbound.no_log')}</p>
						{/if}
					</Section>
				</div>
			{/if}
		{/snippet}
	</Tabs>
</div>
