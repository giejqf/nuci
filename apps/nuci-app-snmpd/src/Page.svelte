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
		Square,
		Trash2,
	} from '@lucide/svelte';
	import { onDestroy, onMount } from 'svelte';
	import { snmpdApi, type SnmpdAction, type SnmpdStatus } from './api';
	import {
		buildAgentAddress,
		parseAgentAddress,
		validatePassphrase,
		validatePort,
		type IpProtocol,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(snmpdApi(host));
	const canWriteUci = $derived(host.uci.canWrite('snmpd'));
	const canControl = $derived(host.hasAccess('nuci-app-snmpd', 'write'));

	let status = $state<SnmpdStatus | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let tab = $state('general');
	let pollTimer: ReturnType<typeof setTimeout> | null = null;

	const generalSec = $derived(uci.sections('snmpd', 'snmpd')[0]?.['.name'] ?? '');
	const agentSec = $derived(uci.sections('snmpd', 'agent')[0]?.['.name'] ?? '');
	const agentxSec = $derived(uci.sections('snmpd', 'agentx')[0]?.['.name'] ?? '');
	const systemSec = $derived(uci.sections('snmpd', 'system')[0]?.['.name'] ?? '');

	const accessDefault = $derived(uci.sections('snmpd', 'access_default'));
	const accessHost = $derived(uci.sections('snmpd', 'access_HostName'));
	const accessIp = $derived(uci.sections('snmpd', 'access_HostIP'));
	const v3Users = $derived(uci.sections('snmpd', 'v3'));
	const trapHost = $derived(uci.sections('snmpd', 'trap_HostName'));
	const trapIp = $derived(uci.sections('snmpd', 'trap_HostIP'));
	const com2secs = $derived(uci.sections('snmpd', 'com2sec'));
	const groups = $derived(uci.sections('snmpd', 'group'));
	const accesses = $derived(uci.sections('snmpd', 'access'));
	const logs = $derived(uci.sections('snmpd', 'log'));

	function opt(sec: string, key: string, fallback = ''): string {
		if (!sec) return fallback;
		const v = uci.get('snmpd', sec, key);
		return typeof v === 'string' ? v : fallback;
	}

	function optBool(sec: string, key: string, fallback = false): boolean {
		if (!sec) return fallback;
		const v = uci.get('snmpd', sec, key);
		if (v === undefined || v === null || v === '') return fallback;
		return v === '1' || v === 'true';
	}

	function ensureSingleton(typeName: string, current: string, named?: string): string {
		if (current) return current;
		return uci.add('snmpd', typeName, named);
	}

	function setOpt(sec: string, key: string, value: string): void {
		if (!canWriteUci) return;
		uci.set('snmpd', sec, key, value === '' ? undefined : value);
	}

	const parsedAgent = $derived(
		parseAgentAddress(opt(agentSec, 'agentaddress', 'UDP:161,UDP6:161')),
	);
	const ipProtocol = $derived(
		(opt(generalSec, 'ip_protocol') || parsedAgent.protocol) as IpProtocol,
	);
	const snmpPort = $derived(opt(generalSec, 'snmp_port') || parsedAgent.port);

	function updateEndpoint(protocol: IpProtocol, port: string): void {
		if (!canWriteUci) return;
		const gsid = ensureSingleton('snmpd', generalSec, 'general');
		const asid = ensureSingleton('agent', agentSec);
		uci.set('snmpd', gsid, 'ip_protocol', protocol);
		uci.set('snmpd', gsid, 'snmp_port', port);
		if (!validatePort(port)) {
			uci.set('snmpd', asid, 'agentaddress', buildAgentAddress(protocol, port));
		}
	}

	function setAgentxSocket(val: string): void {
		if (!canWriteUci) return;
		if (!val.trim()) {
			if (agentxSec) uci.remove('snmpd', agentxSec);
		} else {
			const sid = ensureSingleton('agentx', agentxSec);
			uci.set('snmpd', sid, 'agentxsocket', val);
		}
	}

	function setSystem(key: string, val: string): void {
		if (!canWriteUci) return;
		const sid = ensureSingleton('system', systemSec);
		setOpt(sid, key, val);
	}

	function setGeneral(key: string, val: string): void {
		if (!canWriteUci) return;
		const sid = ensureSingleton('snmpd', generalSec, 'general');
		setOpt(sid, key, val);
	}

	function addV12(kind: 'access_default' | 'access_HostName' | 'access_HostIP'): void {
		if (!canWriteUci) return;
		const vals: Record<string, string> = {
			Mode: 'rocommunity',
			CommunityName: 'public',
			RestrictOID: 'no',
		};
		if (kind === 'access_HostName') vals.HostName = 'localhost';
		if (kind === 'access_HostIP') {
			vals.HostIP = '127.0.0.1';
			vals.IPMask = '32';
		}
		uci.add('snmpd', kind, undefined, vals);
	}

	function addV3(): void {
		if (!canWriteUci) return;
		uci.add('snmpd', 'v3', undefined, {
			username: 'snmpuser',
			allow_write: '0',
			auth_type: 'SHA',
			privacy_type: 'AES',
			RestrictOID: 'no',
		});
	}

	function addTrap(kind: 'trap_HostName' | 'trap_HostIP'): void {
		if (!canWriteUci) return;
		const vals: Record<string, string> = {
			Port: '162',
			Community: 'public',
			Type: 'trap2sink',
		};
		if (kind === 'trap_HostName') vals.HostName = 'nms.example.com';
		else vals.HostIP = '192.168.1.10';
		uci.add('snmpd', kind, undefined, vals);
	}

	function addCom2sec(): void {
		if (!canWriteUci) return;
		uci.add('snmpd', 'com2sec', undefined, {
			secname: 'ro',
			source: 'default',
			community: 'public',
		});
	}

	function addGroup(): void {
		if (!canWriteUci) return;
		uci.add('snmpd', 'group', undefined, {
			group: 'public',
			version: 'v2c',
			secname: 'ro',
		});
	}

	function addAccess(): void {
		if (!canWriteUci) return;
		uci.add('snmpd', 'access', undefined, {
			group: 'public',
			context: 'none',
			version: 'any',
			level: 'noauth',
			prefix: 'exact',
			read: 'all',
			write: 'none',
			notify: 'none',
		});
	}

	function addLog(): void {
		if (!canWriteUci) return;
		uci.add('snmpd', 'log', undefined, {
			file: '0',
			log_file: '/var/log/snmpd.log',
			log_file_priority: 'i',
			log_syslog: '1',
			log_syslog_facility: 'd',
		});
	}

	function removeSection(sid: string): void {
		if (!canWriteUci) return;
		uci.remove('snmpd', sid);
	}

	async function downloadMib(name: string): Promise<void> {
		try {
			const res = await api.mib(name);
			const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' });
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = res.name;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			URL.revokeObjectURL(url);
		} catch (e) {
			toasts.error(e instanceof Error ? e.message : String(e));
		}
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

	async function runAction(action: SnmpdAction): Promise<void> {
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

	onMount(async () => {
		try {
			await Promise.all([uci.load('snmpd'), refresh()]);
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
			<h1 class="text-2xl font-semibold">{t('app.snmpd.title')}</h1>
			<p class="mt-1 text-sm opacity-75">{t('app.snmpd.subtitle')}</p>
		</div>
		<div class="flex items-center gap-2">
			{#if status}
				<span
					class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
					data-testid="snmpd-state"
				>
					{status.running
						? `${t('app.snmpd.state.running')}${status.pid ? ` (${status.pid})` : ''}`
						: t('app.snmpd.state.stopped')}
				</span>
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				aria-label={t('app.snmpd.action.refresh')}
				onclick={() => void refresh()}
				disabled={!!busy}
				data-testid="snmpd-refresh"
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
			<span>{t('app.snmpd.notInstalled')}</span>
		</div>
	{:else}
		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm btn-primary gap-1"
				disabled={!canControl || !!busy || status?.running}
				onclick={() => void runAction('start')}
				data-testid="snmpd-start"
			>
				<Play class="h-4 w-4" />
				{t('app.snmpd.action.start')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('stop')}
				data-testid="snmpd-stop"
			>
				<Square class="h-4 w-4" />
				{t('app.snmpd.action.stop')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy}
				onclick={() => void runAction('restart')}
				data-testid="snmpd-restart"
			>
				<RotateCw class="h-4 w-4" />
				{t('app.snmpd.action.restart')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('reload')}
				data-testid="snmpd-reload"
			>
				<RefreshCw class="h-4 w-4" />
				{t('app.snmpd.action.reload')}
			</button>
			{#if status?.enabled}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('disable')}
					data-testid="snmpd-disable"
				>
					<Power class="h-4 w-4" />
					{t('app.snmpd.action.disable')}
				</button>
			{:else}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('enable')}
					data-testid="snmpd-enable"
				>
					<Power class="h-4 w-4" />
					{t('app.snmpd.action.enable')}
				</button>
			{/if}
		</div>

		<Tabs
			bind:active={tab}
			tabs={[
				{ id: 'general', label: t('app.snmpd.tab.general') },
				{ id: 'v12', label: t('app.snmpd.tab.v12') },
				{ id: 'v3', label: t('app.snmpd.tab.v3') },
				{ id: 'traps', label: t('app.snmpd.tab.traps') },
				{ id: 'advanced', label: t('app.snmpd.tab.advanced') },
				{ id: 'mibs', label: t('app.snmpd.tab.mibs') },
			]}
		>
			{#if tab === 'general'}
				<div class="space-y-4">
					<Section title={t('app.snmpd.general.agent')}>
						<div class="space-y-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="toggle toggle-sm"
									checked={optBool(generalSec, 'enabled', true)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGeneral('enabled', e.currentTarget.checked ? '1' : '0')}
									data-testid="snmpd-enabled"
								/>
								<span class="font-medium">{t('app.snmpd.general.enabled')}</span>
							</label>

							<div class="grid gap-4 md:grid-cols-2">
								<div>
									<label class="mb-1 block text-sm font-medium" for="sn-ipproto">
										{t('app.snmpd.general.ipProto')}
									</label>
									<select
										id="sn-ipproto"
										class="select select-bordered select-sm w-full"
										value={ipProtocol}
										disabled={!canWriteUci}
										onchange={(e) =>
											updateEndpoint(
												e.currentTarget.value as IpProtocol,
												snmpPort,
											)}
										data-testid="snmpd-ip-protocol"
									>
										<option value="ipv4">{t('app.snmpd.general.ipv4')}</option>
										<option value="ipv6">{t('app.snmpd.general.ipv6')}</option>
										<option value="ipv4/ipv6"
											>{t('app.snmpd.general.ipv46')}</option
										>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sn-port">
										{t('app.snmpd.general.port')}
									</label>
									<input
										id="sn-port"
										type="text"
										class="input input-bordered input-sm w-full"
										value={snmpPort}
										disabled={!canWriteUci}
										oninput={(e) =>
											updateEndpoint(ipProtocol, e.currentTarget.value)}
										data-testid="snmpd-port"
									/>
									{#if validatePort(snmpPort)}
										<p class="mt-1 text-xs text-error">
											{t(validatePort(snmpPort)!)}
										</p>
									{/if}
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sn-ver">
										{t('app.snmpd.general.version')}
									</label>
									<select
										id="sn-ver"
										class="select select-bordered select-sm w-full"
										value={opt(generalSec, 'snmp_version', 'v1/v2c')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setGeneral('snmp_version', e.currentTarget.value)}
									>
										<option value="v1/v2c">SNMPv1 / SNMPv2c</option>
										{#if status?.has_ssl_v3}
											<option value="v1/v2c/v3"
												>SNMPv1 / SNMPv2c / SNMPv3</option
											>
											<option value="v3">SNMPv3</option>
										{/if}
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="sn-agentx">
										{t('app.snmpd.general.agentx')}
									</label>
									<input
										id="sn-agentx"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(agentxSec, 'agentxsocket')}
										disabled={!canWriteUci}
										placeholder="/var/run/agentx.sock"
										oninput={(e) => setAgentxSocket(e.currentTarget.value)}
									/>
								</div>
							</div>
						</div>
					</Section>

					<Section title={t('app.snmpd.general.system')}>
						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="sn-sysname">
									{t('app.snmpd.general.sysName')}
								</label>
								<input
									id="sn-sysname"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(systemSec, 'sysName')}
									disabled={!canWriteUci}
									oninput={(e) => setSystem('sysName', e.currentTarget.value)}
									data-testid="snmpd-sysname"
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="sn-syscontact">
									{t('app.snmpd.general.sysContact')}
								</label>
								<input
									id="sn-syscontact"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(systemSec, 'sysContact')}
									disabled={!canWriteUci}
									oninput={(e) => setSystem('sysContact', e.currentTarget.value)}
									data-testid="snmpd-syscontact"
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="sn-sysloc">
									{t('app.snmpd.general.sysLocation')}
								</label>
								<input
									id="sn-sysloc"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(systemSec, 'sysLocation')}
									disabled={!canWriteUci}
									oninput={(e) => setSystem('sysLocation', e.currentTarget.value)}
									data-testid="snmpd-syslocation"
								/>
							</div>
						</div>
					</Section>
				</div>
			{:else if tab === 'v12'}
				<div class="space-y-4">
					{#each [{ kind: 'access_default' as const, title: t('app.snmpd.v12.defaultTitle'), rows: accessDefault, srcKey: null }, { kind: 'access_HostName' as const, title: t('app.snmpd.v12.hostTitle'), rows: accessHost, srcKey: 'HostName' }, { kind: 'access_HostIP' as const, title: t('app.snmpd.v12.ipTitle'), rows: accessIp, srcKey: 'HostIP' }] as grp (grp.kind)}
						<Section title={grp.title}>
							{#if canWriteUci}
								<div class="mb-3 flex justify-end">
									<button
										type="button"
										class="btn btn-sm btn-primary gap-1"
										onclick={() => addV12(grp.kind)}
										data-testid={`snmpd-add-${grp.kind}`}
									>
										<Plus class="h-4 w-4" />
										{t('app.snmpd.v12.add')}
									</button>
								</div>
							{/if}
							{#if grp.rows.length === 0}
								<p class="text-sm opacity-75">{t('app.snmpd.v12.empty')}</p>
							{:else}
								<div class="space-y-3">
									{#each grp.rows as sec (sec['.name'])}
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
														{t('app.snmpd.delete')}
													</button>
												{/if}
											</div>
											<div class="grid gap-3 md:grid-cols-4">
												<select
													class="select select-bordered select-sm w-full"
													aria-label={t('app.snmpd.v12.mode')}
													value={opt(sid, 'Mode', 'rocommunity')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(sid, 'Mode', e.currentTarget.value)}
												>
													<option value="rocommunity"
														>{t('app.snmpd.v12.ro')}</option
													>
													<option value="rwcommunity"
														>{t('app.snmpd.v12.rw')}</option
													>
												</select>
												<input
													type="text"
													class="input input-bordered input-sm w-full font-mono"
													aria-label={t('app.snmpd.v12.community')}
													placeholder={t('app.snmpd.v12.community')}
													value={opt(sid, 'CommunityName')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															sid,
															'CommunityName',
															e.currentTarget.value,
														)}
												/>
												{#if grp.srcKey}
													<input
														type="text"
														class="input input-bordered input-sm w-full font-mono"
														aria-label={t('app.snmpd.v12.source')}
														placeholder={t('app.snmpd.v12.source')}
														value={opt(sid, grp.srcKey)}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																sid,
																grp.srcKey,
																e.currentTarget.value,
															)}
													/>
												{/if}
												{#if grp.kind === 'access_HostIP'}
													<input
														type="text"
														class="input input-bordered input-sm w-full font-mono"
														aria-label={t('app.snmpd.v12.mask')}
														placeholder="32"
														value={opt(sid, 'IPMask')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																sid,
																'IPMask',
																e.currentTarget.value,
															)}
													/>
												{/if}
												<select
													class="select select-bordered select-sm w-full"
													aria-label={t('app.snmpd.v12.restrictOid')}
													value={opt(sid, 'RestrictOID', 'no')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															sid,
															'RestrictOID',
															e.currentTarget.value,
														)}
												>
													<option value="no"
														>{t('app.snmpd.v12.restrictOid')}: no</option
													>
													<option value="yes"
														>{t('app.snmpd.v12.restrictOid')}: yes</option
													>
												</select>
												{#if opt(sid, 'RestrictOID') === 'yes'}
													<input
														type="text"
														class="input input-bordered input-sm w-full font-mono"
														aria-label={t('app.snmpd.v12.oid')}
														placeholder="1.3.6.1.2.1.1"
														value={opt(sid, 'RestrictedOID')}
														disabled={!canWriteUci}
														oninput={(e) =>
															setOpt(
																sid,
																'RestrictedOID',
																e.currentTarget.value,
															)}
													/>
												{/if}
											</div>
										</div>
									{/each}
								</div>
							{/if}
						</Section>
					{/each}
				</div>
			{:else if tab === 'v3'}
				<Section title={t('app.snmpd.v3.title')}>
					{#if status && !status.has_ssl_v3}
						<div class="alert alert-info mb-4 text-sm" role="status">
							<span>{t('app.snmpd.noSsl')}</span>
						</div>
					{/if}
					{#if canWriteUci}
						<div class="mb-3 flex justify-end">
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								onclick={addV3}
							>
								<Plus class="h-4 w-4" />
								{t('app.snmpd.v3.add')}
							</button>
						</div>
					{/if}
					{#if v3Users.length === 0}
						<p class="text-sm opacity-75">{t('app.snmpd.v3.empty')}</p>
					{:else}
						<div class="space-y-3">
							{#each v3Users as sec (sec['.name'])}
								{@const sid = sec['.name']}
								{@const authType = opt(sid, 'auth_type', 'SHA')}
								{@const privType = opt(sid, 'privacy_type', 'AES')}
								<div class="rounded-box border border-base-300 p-4">
									<div class="mb-2 flex items-center justify-between">
										<span class="font-mono font-semibold"
											>{opt(sid, 'username') || sid}</span
										>
										{#if canWriteUci}
											<button
												type="button"
												class="btn btn-ghost btn-xs text-error"
												onclick={() => removeSection(sid)}
											>
												<Trash2 class="h-3.5 w-3.5" />
												{t('app.snmpd.delete')}
											</button>
										{/if}
									</div>
									<div class="grid gap-3 md:grid-cols-3">
										<input
											type="text"
											class="input input-bordered input-sm w-full"
											aria-label={t('app.snmpd.v3.username')}
											placeholder={t('app.snmpd.v3.username')}
											value={opt(sid, 'username')}
											disabled={!canWriteUci}
											oninput={(e) =>
												setOpt(sid, 'username', e.currentTarget.value)}
										/>
										<select
											class="select select-bordered select-sm w-full"
											aria-label={t('app.snmpd.v3.authType')}
											value={authType}
											disabled={!canWriteUci}
											onchange={(e) =>
												setOpt(sid, 'auth_type', e.currentTarget.value)}
										>
											<option value="">none</option>
											<option value="SHA">SHA</option>
											<option value="MD5">MD5</option>
										</select>
										{#if authType}
											<div>
												<input
													type="password"
													class="input input-bordered input-sm w-full"
													aria-label={t('app.snmpd.v3.authPass')}
													placeholder={t('app.snmpd.v3.authPass')}
													value={opt(sid, 'auth_pass')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															sid,
															'auth_pass',
															e.currentTarget.value,
														)}
												/>
												{#if validatePassphrase(opt(sid, 'auth_pass'), true)}
													<p class="mt-1 text-xs text-error">
														{t(
															validatePassphrase(
																opt(sid, 'auth_pass'),
																true,
															)!,
														)}
													</p>
												{/if}
											</div>
										{/if}
										<select
											class="select select-bordered select-sm w-full"
											aria-label={t('app.snmpd.v3.privType')}
											value={privType}
											disabled={!canWriteUci}
											onchange={(e) =>
												setOpt(sid, 'privacy_type', e.currentTarget.value)}
										>
											<option value="">none</option>
											<option value="AES">AES</option>
											<option value="DES">DES</option>
										</select>
										{#if privType}
											<div>
												<input
													type="password"
													class="input input-bordered input-sm w-full"
													aria-label={t('app.snmpd.v3.privPass')}
													placeholder={t('app.snmpd.v3.privPass')}
													value={opt(sid, 'privacy_pass')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															sid,
															'privacy_pass',
															e.currentTarget.value,
														)}
												/>
												{#if validatePassphrase(opt(sid, 'privacy_pass'), true)}
													<p class="mt-1 text-xs text-error">
														{t(
															validatePassphrase(
																opt(sid, 'privacy_pass'),
																true,
															)!,
														)}
													</p>
												{/if}
											</div>
										{/if}
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optBool(sid, 'allow_write', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setOpt(
														sid,
														'allow_write',
														e.currentTarget.checked ? '1' : '0',
													)}
											/>
											<span>{t('app.snmpd.v3.allowWrite')}</span>
										</label>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{:else if tab === 'traps'}
				<div class="space-y-4">
					{#each [{ kind: 'trap_HostName' as const, title: t('app.snmpd.traps.hostTitle'), rows: trapHost, key: 'HostName' }, { kind: 'trap_HostIP' as const, title: t('app.snmpd.traps.ipTitle'), rows: trapIp, key: 'HostIP' }] as grp (grp.kind)}
						<Section title={grp.title}>
							{#if canWriteUci}
								<div class="mb-3 flex justify-end">
									<button
										type="button"
										class="btn btn-sm btn-primary gap-1"
										onclick={() => addTrap(grp.kind)}
									>
										<Plus class="h-4 w-4" />
										{t('app.snmpd.traps.add')}
									</button>
								</div>
							{/if}
							{#if grp.rows.length === 0}
								<p class="text-sm opacity-75">{t('app.snmpd.traps.empty')}</p>
							{:else}
								<div class="space-y-3">
									{#each grp.rows as sec (sec['.name'])}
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
														{t('app.snmpd.delete')}
													</button>
												{/if}
											</div>
											<div class="grid gap-3 md:grid-cols-4">
												<input
													type="text"
													class="input input-bordered input-sm w-full font-mono"
													aria-label={t('app.snmpd.traps.target')}
													value={opt(sid, grp.key)}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(sid, grp.key, e.currentTarget.value)}
												/>
												<input
													type="text"
													class="input input-bordered input-sm w-full"
													aria-label={t('app.snmpd.traps.port')}
													value={opt(sid, 'Port', '162')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(sid, 'Port', e.currentTarget.value)}
												/>
												<input
													type="text"
													class="input input-bordered input-sm w-full font-mono"
													aria-label={t('app.snmpd.traps.community')}
													value={opt(sid, 'Community')}
													disabled={!canWriteUci}
													oninput={(e) =>
														setOpt(
															sid,
															'Community',
															e.currentTarget.value,
														)}
												/>
												<select
													class="select select-bordered select-sm w-full"
													aria-label={t('app.snmpd.traps.type')}
													value={opt(sid, 'Type', 'trapsink')}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(sid, 'Type', e.currentTarget.value)}
												>
													<option value="trapsink">trapsink (v1)</option>
													<option value="trap2sink"
														>trap2sink (v2c)</option
													>
													<option value="informsink"
														>informsink (v2c)</option
													>
												</select>
											</div>
										</div>
									{/each}
								</div>
							{/if}
						</Section>
					{/each}
				</div>
			{:else if tab === 'advanced'}
				<div class="space-y-4">
					<Section title={t('app.snmpd.adv.com2sec')}>
						{#if canWriteUci}
							<div class="mb-3 flex justify-end">
								<button
									type="button"
									class="btn btn-xs btn-primary gap-1"
									onclick={addCom2sec}
								>
									<Plus class="h-3.5 w-3.5" />
									{t('app.snmpd.adv.add')}
								</button>
							</div>
						{/if}
						<div class="space-y-2">
							{#each com2secs as sec (sec['.name'])}
								{@const sid = sec['.name']}
								<div class="grid items-center gap-2 md:grid-cols-4">
									<input
										type="text"
										class="input input-bordered input-xs w-full font-mono"
										aria-label={t('app.snmpd.adv.secname')}
										value={opt(sid, 'secname')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt(sid, 'secname', e.currentTarget.value)}
									/>
									<input
										type="text"
										class="input input-bordered input-xs w-full font-mono"
										aria-label={t('app.snmpd.adv.source')}
										value={opt(sid, 'source')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt(sid, 'source', e.currentTarget.value)}
									/>
									<input
										type="text"
										class="input input-bordered input-xs w-full font-mono"
										aria-label={t('app.snmpd.v12.community')}
										value={opt(sid, 'community')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt(sid, 'community', e.currentTarget.value)}
									/>
									{#if canWriteUci}
										<button
											type="button"
											class="btn btn-ghost btn-xs text-error"
											onclick={() => removeSection(sid)}
										>
											{t('app.snmpd.delete')}
										</button>
									{/if}
								</div>
							{/each}
						</div>
					</Section>

					<Section title={t('app.snmpd.adv.group')}>
						{#if canWriteUci}
							<div class="mb-3 flex justify-end">
								<button
									type="button"
									class="btn btn-xs btn-primary gap-1"
									onclick={addGroup}
								>
									<Plus class="h-3.5 w-3.5" />
									{t('app.snmpd.adv.add')}
								</button>
							</div>
						{/if}
						<div class="space-y-2">
							{#each groups as sec (sec['.name'])}
								{@const sid = sec['.name']}
								<div class="grid items-center gap-2 md:grid-cols-4">
									<input
										type="text"
										class="input input-bordered input-xs w-full font-mono"
										aria-label={t('app.snmpd.adv.groupName')}
										value={opt(sid, 'group')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt(sid, 'group', e.currentTarget.value)}
									/>
									<select
										class="select select-bordered select-xs w-full"
										aria-label={t('app.snmpd.adv.version')}
										value={opt(sid, 'version', 'v2c')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setOpt(sid, 'version', e.currentTarget.value)}
									>
										<option value="v1">v1</option>
										<option value="v2c">v2c</option>
										<option value="usm">usm</option>
									</select>
									<input
										type="text"
										class="input input-bordered input-xs w-full font-mono"
										aria-label={t('app.snmpd.adv.secname')}
										value={opt(sid, 'secname')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt(sid, 'secname', e.currentTarget.value)}
									/>
									{#if canWriteUci}
										<button
											type="button"
											class="btn btn-ghost btn-xs text-error"
											onclick={() => removeSection(sid)}
										>
											{t('app.snmpd.delete')}
										</button>
									{/if}
								</div>
							{/each}
						</div>
					</Section>

					<Section title={t('app.snmpd.adv.access')}>
						{#if canWriteUci}
							<div class="mb-3 flex justify-end">
								<button
									type="button"
									class="btn btn-xs btn-primary gap-1"
									onclick={addAccess}
								>
									<Plus class="h-3.5 w-3.5" />
									{t('app.snmpd.adv.add')}
								</button>
							</div>
						{/if}
						<div class="space-y-2">
							{#each accesses as sec (sec['.name'])}
								{@const sid = sec['.name']}
								<div class="grid items-center gap-2 md:grid-cols-6">
									<input
										type="text"
										class="input input-bordered input-xs w-full font-mono"
										aria-label={t('app.snmpd.adv.groupName')}
										value={opt(sid, 'group')}
										disabled={!canWriteUci}
										oninput={(e) => setOpt(sid, 'group', e.currentTarget.value)}
									/>
									<select
										class="select select-bordered select-xs w-full"
										aria-label={t('app.snmpd.adv.version')}
										value={opt(sid, 'version', 'any')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setOpt(sid, 'version', e.currentTarget.value)}
									>
										<option value="any">any</option>
										<option value="v1">v1</option>
										<option value="v2c">v2c</option>
										<option value="usm">usm</option>
									</select>
									<select
										class="select select-bordered select-xs w-full"
										aria-label={t('app.snmpd.adv.read')}
										value={opt(sid, 'read', 'all')}
										disabled={!canWriteUci}
										onchange={(e) => setOpt(sid, 'read', e.currentTarget.value)}
									>
										<option value="all">read: all</option>
										<option value="none">read: none</option>
									</select>
									<select
										class="select select-bordered select-xs w-full"
										aria-label={t('app.snmpd.adv.write')}
										value={opt(sid, 'write', 'none')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setOpt(sid, 'write', e.currentTarget.value)}
									>
										<option value="all">write: all</option>
										<option value="none">write: none</option>
									</select>
									<select
										class="select select-bordered select-xs w-full"
										aria-label={t('app.snmpd.adv.notify')}
										value={opt(sid, 'notify', 'none')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setOpt(sid, 'notify', e.currentTarget.value)}
									>
										<option value="all">notify: all</option>
										<option value="none">notify: none</option>
									</select>
									{#if canWriteUci}
										<button
											type="button"
											class="btn btn-ghost btn-xs text-error"
											onclick={() => removeSection(sid)}
										>
											{t('app.snmpd.delete')}
										</button>
									{/if}
								</div>
							{/each}
						</div>
					</Section>

					<Section title={t('app.snmpd.log.title')}>
						{#if canWriteUci}
							<div class="mb-3 flex justify-end">
								<button
									type="button"
									class="btn btn-xs btn-primary gap-1"
									onclick={addLog}
								>
									<Plus class="h-3.5 w-3.5" />
									{t('app.snmpd.log.add')}
								</button>
							</div>
						{/if}
						{#if logs.length === 0}
							<p class="text-sm opacity-75">{t('app.snmpd.log.empty')}</p>
						{:else}
							<div class="space-y-3">
								{#each logs as sec (sec['.name'])}
									{@const sid = sec['.name']}
									<div class="rounded-box border border-base-300 p-3">
										<div class="mb-2 flex justify-end">
											{#if canWriteUci}
												<button
													type="button"
													class="btn btn-ghost btn-xs text-error"
													onclick={() => removeSection(sid)}
												>
													{t('app.snmpd.delete')}
												</button>
											{/if}
										</div>
										<div class="grid gap-3 md:grid-cols-3">
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-sm"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-sm"
													checked={optBool(sid, 'file', false)}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															sid,
															'file',
															e.currentTarget.checked ? '1' : '0',
														)}
												/>
												<span>{t('app.snmpd.log.fileEnable')}</span>
											</label>
											<input
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												aria-label={t('app.snmpd.log.filePath')}
												value={opt(sid, 'log_file', '/var/log/snmpd.log')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setOpt(sid, 'log_file', e.currentTarget.value)}
											/>
											<label
												class="inline-flex cursor-pointer items-center gap-2 text-sm"
											>
												<input
													type="checkbox"
													class="checkbox checkbox-sm"
													checked={optBool(sid, 'log_syslog', false)}
													disabled={!canWriteUci}
													onchange={(e) =>
														setOpt(
															sid,
															'log_syslog',
															e.currentTarget.checked ? '1' : '0',
														)}
												/>
												<span>{t('app.snmpd.log.syslogEnable')}</span>
											</label>
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</Section>
				</div>
			{:else}
				<Section title={t('app.snmpd.mibs.title')}>
					{#if !status || status.mibs.length === 0}
						<p class="text-sm opacity-75" data-testid="snmpd-mibs-empty">
							{t('app.snmpd.mibs.empty')}
						</p>
					{:else}
						<div class="space-y-2">
							{#each status.mibs as name (name)}
								<div
									class="flex items-center justify-between rounded-box border border-base-300 px-3 py-2"
								>
									<span class="font-mono text-sm">{name}</span>
									<button
										type="button"
										class="btn btn-xs btn-outline gap-1"
										onclick={() => void downloadMib(name)}
										data-testid={`snmpd-mib-dl-${name}`}
									>
										<Download class="h-3.5 w-3.5" />
										{t('app.snmpd.mibs.download')}
									</button>
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{/if}
		</Tabs>
	{/if}
</div>
