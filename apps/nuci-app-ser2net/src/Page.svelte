<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import { Play, Plus, Power, RefreshCw, RotateCw, Square, Trash2 } from '@lucide/svelte';
	import { onDestroy, onMount } from 'svelte';
	import { ser2netApi, type Ser2netAction, type Ser2netStatus } from './api';
	import { validateDevice, validateLedName, validatePort, validateUInt } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(ser2netApi(host));
	const canWriteUci = $derived(host.uci.canWrite('ser2net'));
	const canControl = $derived(host.hasAccess('nuci-app-ser2net', 'write'));

	const BAUDS = ['300', '1200', '2400', '4800', '9600', '19200', '38400', '57600', '115200'];

	let status = $state<Ser2netStatus | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let tab = $state('settings');
	let newLedName = $state('');
	let ledErr = $state<string | null>(null);
	let newProxyOpt = $state<Record<string, string>>({});
	let pollTimer: ReturnType<typeof setTimeout> | null = null;

	const globalSec = $derived(uci.sections('ser2net', 'ser2net')[0]?.['.name'] ?? '');
	const controlSec = $derived(uci.sections('ser2net', 'controlport')[0]?.['.name'] ?? '');
	const defaultSec = $derived(uci.sections('ser2net', 'default')[0]?.['.name'] ?? '');
	const proxies = $derived(uci.sections('ser2net', 'proxy'));
	const leds = $derived(uci.sections('ser2net', 'led'));

	function ensureSingleton(typeName: string, current: string, named?: string): string {
		if (current) return current;
		return uci.add('ser2net', typeName, named);
	}

	function opt(sec: string, key: string, fallback = ''): string {
		if (!sec) return fallback;
		const v = uci.get('ser2net', sec, key);
		return typeof v === 'string' ? v : fallback;
	}

	function optList(sec: string, key: string): string[] {
		if (!sec) return [];
		const v = uci.get('ser2net', sec, key);
		if (Array.isArray(v))
			return v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
		if (typeof v === 'string' && v.trim()) return [v.trim()];
		return [];
	}

	function optBool(sec: string, key: string, fallback = false): boolean {
		if (!sec) return fallback;
		const v = uci.get('ser2net', sec, key);
		if (v === undefined || v === null || v === '') return fallback;
		return v === '1' || v === 'true';
	}

	function setVal(sec: string, key: string, value: string | string[]): void {
		if (!canWriteUci) return;
		if (typeof value === 'string' && value === '') {
			uci.set('ser2net', sec, key, undefined);
		} else {
			uci.set('ser2net', sec, key, value);
		}
	}

	function setFlag(sec: string, key: string, enabled: boolean): void {
		setVal(sec, key, enabled ? '1' : '0');
	}

	function setGlobalEnabled(enabled: boolean): void {
		const sid = ensureSingleton('ser2net', globalSec, 'global');
		setFlag(sid, 'enabled', enabled);
	}

	function setControl(key: string, value: string): void {
		const sid = ensureSingleton('controlport', controlSec);
		setVal(sid, key, value);
	}

	function setDefault(key: string, value: string): void {
		const sid = ensureSingleton('default', defaultSec);
		setVal(sid, key, value);
	}

	function addProxy(): void {
		if (!canWriteUci) return;
		uci.add('ser2net', 'proxy', undefined, {
			enabled: '0',
			port: '5000',
			protocol: 'raw',
			timeout: '0',
			device: status?.serial_devices[0] ?? '/dev/ttyUSB0',
			baudrate: '115200',
			databits: '8',
			parity: 'none',
			stopbits: '1',
		});
	}

	function addProxyOption(sid: string): void {
		const v = (newProxyOpt[sid] ?? '').trim();
		if (!v) return;
		const cur = optList(sid, 'options');
		if (!cur.includes(v)) setVal(sid, 'options', [...cur, v]);
		newProxyOpt = { ...newProxyOpt, [sid]: '' };
	}

	function removeProxyOption(sid: string, item: string): void {
		setVal(
			sid,
			'options',
			optList(sid, 'options').filter((x) => x !== item),
		);
	}

	function addLed(): void {
		if (!canWriteUci) return;
		const existing = leds.map((s) => s['.name']);
		const err = validateLedName(newLedName, existing);
		if (err) {
			ledErr = t(err);
			return;
		}
		ledErr = null;
		uci.add('ser2net', 'led', newLedName.trim(), {
			driver: 'sysfs',
			device: status?.leds[0] ?? 'duckbill:red:rs485',
			duration: '20',
			state: '1',
		});
		newLedName = '';
	}

	function removeSection(sid: string): void {
		if (!canWriteUci) return;
		uci.remove('ser2net', sid);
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

	async function runAction(action: Ser2netAction): Promise<void> {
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
			await Promise.all([uci.load('ser2net'), refresh()]);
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
			<h1 class="text-2xl font-semibold">{t('app.ser2net.title')}</h1>
			<p class="mt-1 text-sm opacity-75">{t('app.ser2net.subtitle')}</p>
		</div>
		<div class="flex items-center gap-2">
			{#if status}
				<span
					class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
					data-testid="ser2net-state"
				>
					{status.running
						? `${t('app.ser2net.state.running')}${status.pid ? ` (${status.pid})` : ''}`
						: t('app.ser2net.state.stopped')}
				</span>
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				aria-label={t('app.ser2net.action.refresh')}
				onclick={() => void refresh()}
				disabled={!!busy}
				data-testid="ser2net-refresh"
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
			<span>{t('app.ser2net.notInstalled')}</span>
		</div>
	{:else}
		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm btn-primary gap-1"
				disabled={!canControl || !!busy || status?.running}
				onclick={() => void runAction('start')}
				data-testid="ser2net-start"
			>
				<Play class="h-4 w-4" />
				{t('app.ser2net.action.start')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('stop')}
				data-testid="ser2net-stop"
			>
				<Square class="h-4 w-4" />
				{t('app.ser2net.action.stop')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy}
				onclick={() => void runAction('restart')}
				data-testid="ser2net-restart"
			>
				<RotateCw class="h-4 w-4" />
				{t('app.ser2net.action.restart')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('reload')}
				data-testid="ser2net-reload"
			>
				<RefreshCw class="h-4 w-4" />
				{t('app.ser2net.action.reload')}
			</button>
			{#if status?.enabled}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('disable')}
					data-testid="ser2net-disable"
				>
					<Power class="h-4 w-4" />
					{t('app.ser2net.action.disable')}
				</button>
			{:else}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('enable')}
					data-testid="ser2net-enable"
				>
					<Power class="h-4 w-4" />
					{t('app.ser2net.action.enable')}
				</button>
			{/if}
		</div>

		<Tabs
			bind:active={tab}
			tabs={[
				{ id: 'settings', label: t('app.ser2net.tab.settings') },
				{ id: 'proxies', label: t('app.ser2net.tab.proxies') },
				{ id: 'leds', label: t('app.ser2net.tab.leds') },
			]}
		>
			{#if tab === 'settings'}
				<div class="space-y-4">
					<Section title={t('app.ser2net.global.title')}>
						<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
							<input
								type="checkbox"
								class="toggle toggle-sm"
								checked={optBool(globalSec, 'enabled', false)}
								disabled={!canWriteUci}
								onchange={(e) => setGlobalEnabled(e.currentTarget.checked)}
								data-testid="ser2net-global-enabled"
							/>
							<span class="font-medium">{t('app.ser2net.global.enabled')}</span>
						</label>
					</Section>

					<Section title={t('app.ser2net.control.title')}>
						<div class="space-y-4">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="toggle toggle-sm"
									checked={optBool(controlSec, 'enabled', false)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setControl('enabled', e.currentTarget.checked ? '1' : '0')}
									data-testid="ser2net-control-enabled"
								/>
								<span class="font-medium">{t('app.ser2net.control.enabled')}</span>
							</label>
							<div class="grid gap-4 md:grid-cols-2">
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for="s2n-ctl-host"
									>
										{t('app.ser2net.control.host')}
									</label>
									<input
										id="s2n-ctl-host"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt(controlSec, 'host', 'localhost')}
										disabled={!canWriteUci}
										oninput={(e) => setControl('host', e.currentTarget.value)}
										data-testid="ser2net-control-host"
									/>
								</div>
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for="s2n-ctl-port"
									>
										{t('app.ser2net.control.port')}
									</label>
									<input
										id="s2n-ctl-port"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt(controlSec, 'port', '2000')}
										disabled={!canWriteUci}
										oninput={(e) => setControl('port', e.currentTarget.value)}
										data-testid="ser2net-control-port"
									/>
									{#if validatePort(opt(controlSec, 'port', '2000'))}
										<p class="mt-1 text-xs text-error">
											{t(validatePort(opt(controlSec, 'port', '2000'))!)}
										</p>
									{/if}
								</div>
							</div>
						</div>
					</Section>

					<Section title={t('app.ser2net.defaults.title')}>
						<div class="space-y-4">
							<div class="grid gap-4 md:grid-cols-4">
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for="s2n-def-baud"
									>
										{t('app.ser2net.serial.baudrate')}
									</label>
									<select
										id="s2n-def-baud"
										class="select select-bordered select-sm w-full"
										value={opt(defaultSec, 'speed', '9600')}
										disabled={!canWriteUci}
										onchange={(e) => setDefault('speed', e.currentTarget.value)}
										data-testid="ser2net-default-speed"
									>
										{#each BAUDS as b (b)}
											<option value={b}>{b}</option>
										{/each}
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="s2n-def-db">
										{t('app.ser2net.serial.databits')}
									</label>
									<select
										id="s2n-def-db"
										class="select select-bordered select-sm w-full"
										value={opt(defaultSec, 'databits', '8')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setDefault('databits', e.currentTarget.value)}
									>
										<option value="8">8</option>
										<option value="7">7</option>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="s2n-def-par">
										{t('app.ser2net.serial.parity')}
									</label>
									<select
										id="s2n-def-par"
										class="select select-bordered select-sm w-full"
										value={opt(defaultSec, 'parity', 'none')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setDefault('parity', e.currentTarget.value)}
									>
										<option value="none"
											>{t('app.ser2net.serial.parityNone')}</option
										>
										<option value="even"
											>{t('app.ser2net.serial.parityEven')}</option
										>
										<option value="odd"
											>{t('app.ser2net.serial.parityOdd')}</option
										>
									</select>
								</div>
								<div>
									<label class="mb-1 block text-sm font-medium" for="s2n-def-sb">
										{t('app.ser2net.serial.stopbits')}
									</label>
									<select
										id="s2n-def-sb"
										class="select select-bordered select-sm w-full"
										value={opt(defaultSec, 'stopbits', '1')}
										disabled={!canWriteUci}
										onchange={(e) =>
											setDefault('stopbits', e.currentTarget.value)}
									>
										<option value="1">1</option>
										<option value="2">2</option>
									</select>
								</div>
							</div>

							<div class="flex flex-wrap gap-4">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={optBool(defaultSec, 'rtscts', false)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setDefault(
												'rtscts',
												e.currentTarget.checked ? '1' : '0',
											)}
									/>
									<span>{t('app.ser2net.serial.rtscts')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={optBool(defaultSec, 'local', false)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setDefault(
												'local',
												e.currentTarget.checked ? '1' : '0',
											)}
									/>
									<span>{t('app.ser2net.serial.local')}</span>
								</label>
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={optBool(defaultSec, 'remctl', false)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setDefault(
												'remctl',
												e.currentTarget.checked ? '1' : '0',
											)}
									/>
									<span>{t('app.ser2net.serial.remctl')}</span>
								</label>
							</div>
						</div>
					</Section>
				</div>
			{:else if tab === 'proxies'}
				<Section title={t('app.ser2net.proxies.title')}>
					{#if canWriteUci}
						<div class="mb-4 flex justify-end">
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								onclick={addProxy}
								data-testid="ser2net-proxy-add"
							>
								<Plus class="h-4 w-4" />
								{t('app.ser2net.proxies.add')}
							</button>
						</div>
					{/if}

					{#if proxies.length === 0}
						<p class="text-sm opacity-75">{t('app.ser2net.proxies.empty')}</p>
					{:else}
						<div class="space-y-4">
							{#each proxies as sec, idx (sec['.name'])}
								{@const sid = sec['.name']}
								<div
									class="rounded-box border border-base-300 p-4"
									data-testid={`ser2net-proxy-card-${idx}`}
								>
									<div class="mb-3 flex items-center justify-between gap-2">
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="toggle toggle-sm"
												checked={optBool(sid, 'enabled', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setFlag(
														sid,
														'enabled',
														e.currentTarget.checked,
													)}
												data-testid={`ser2net-proxy-enabled-${idx}`}
											/>
											<span class="font-semibold">
												{t('app.ser2net.proxies.item')} #{idx + 1} ({opt(
													sid,
													'port',
												) || '?'})
											</span>
										</label>
										{#if canWriteUci}
											<button
												type="button"
												class="btn btn-ghost btn-xs text-error"
												onclick={() => removeSection(sid)}
											>
												<Trash2 class="h-3.5 w-3.5" />
												{t('app.ser2net.delete')}
											</button>
										{/if}
									</div>

									<div class="grid gap-4 md:grid-cols-3">
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-port-${sid}`}
											>
												{t('app.ser2net.proxies.port')}
											</label>
											<input
												id={`prx-port-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'port', '5000')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'port', e.currentTarget.value)}
												data-testid={`ser2net-proxy-port-${idx}`}
											/>
											{#if validatePort(opt(sid, 'port', '5000'))}
												<p class="mt-1 text-xs text-error">
													{t(validatePort(opt(sid, 'port', '5000'))!)}
												</p>
											{/if}
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-proto-${sid}`}
											>
												{t('app.ser2net.proxies.protocol')}
											</label>
											<select
												id={`prx-proto-${sid}`}
												class="select select-bordered select-sm w-full"
												value={opt(sid, 'protocol', 'raw')}
												disabled={!canWriteUci}
												onchange={(e) =>
													setVal(sid, 'protocol', e.currentTarget.value)}
												data-testid={`ser2net-proxy-proto-${idx}`}
											>
												<option value="raw"
													>{t('app.ser2net.proxies.protoRaw')}</option
												>
												<option value="rawlp"
													>{t('app.ser2net.proxies.protoRawlp')}</option
												>
												<option value="telnet"
													>{t('app.ser2net.proxies.protoTelnet')}</option
												>
												<option value="off"
													>{t('app.ser2net.proxies.protoOff')}</option
												>
											</select>
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-to-${sid}`}
											>
												{t('app.ser2net.proxies.timeout')}
											</label>
											<input
												id={`prx-to-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'timeout', '0')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'timeout', e.currentTarget.value)}
											/>
											{#if validateUInt(opt(sid, 'timeout', '0'))}
												<p class="mt-1 text-xs text-error">
													{t(validateUInt(opt(sid, 'timeout', '0'))!)}
												</p>
											{/if}
										</div>

										<div class="md:col-span-2">
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-dev-${sid}`}
											>
												{t('app.ser2net.proxies.device')}
											</label>
											<input
												id={`prx-dev-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												value={opt(sid, 'device', '/dev/ttyUSB0')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'device', e.currentTarget.value)}
												data-testid={`ser2net-proxy-device-${idx}`}
											/>
											{#if validateDevice(opt(sid, 'device', '/dev/ttyUSB0'))}
												<p class="mt-1 text-xs text-error">
													{t(
														validateDevice(
															opt(sid, 'device', '/dev/ttyUSB0'),
														)!,
													)}
												</p>
											{/if}
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-baud-${sid}`}
											>
												{t('app.ser2net.serial.baudrate')}
											</label>
											<select
												id={`prx-baud-${sid}`}
												class="select select-bordered select-sm w-full"
												value={opt(sid, 'baudrate', '9600')}
												disabled={!canWriteUci}
												onchange={(e) =>
													setVal(sid, 'baudrate', e.currentTarget.value)}
											>
												{#each BAUDS as b (b)}
													<option value={b}>{b}</option>
												{/each}
											</select>
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-db-${sid}`}
											>
												{t('app.ser2net.serial.databits')}
											</label>
											<select
												id={`prx-db-${sid}`}
												class="select select-bordered select-sm w-full"
												value={opt(sid, 'databits', '8')}
												disabled={!canWriteUci}
												onchange={(e) =>
													setVal(sid, 'databits', e.currentTarget.value)}
											>
												<option value="8">8</option>
												<option value="7">7</option>
											</select>
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-par-${sid}`}
											>
												{t('app.ser2net.serial.parity')}
											</label>
											<select
												id={`prx-par-${sid}`}
												class="select select-bordered select-sm w-full"
												value={opt(sid, 'parity', 'none')}
												disabled={!canWriteUci}
												onchange={(e) =>
													setVal(sid, 'parity', e.currentTarget.value)}
											>
												<option value="none"
													>{t('app.ser2net.serial.parityNone')}</option
												>
												<option value="even"
													>{t('app.ser2net.serial.parityEven')}</option
												>
												<option value="odd"
													>{t('app.ser2net.serial.parityOdd')}</option
												>
											</select>
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-sb-${sid}`}
											>
												{t('app.ser2net.serial.stopbits')}
											</label>
											<select
												id={`prx-sb-${sid}`}
												class="select select-bordered select-sm w-full"
												value={opt(sid, 'stopbits', '1')}
												disabled={!canWriteUci}
												onchange={(e) =>
													setVal(sid, 'stopbits', e.currentTarget.value)}
											>
												<option value="1">1</option>
												<option value="2">2</option>
											</select>
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-ltx-${sid}`}
											>
												{t('app.ser2net.proxies.ledTx')}
											</label>
											<input
												id={`prx-ltx-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'led_tx')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'led_tx', e.currentTarget.value)}
											/>
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`prx-lrx-${sid}`}
											>
												{t('app.ser2net.proxies.ledRx')}
											</label>
											<input
												id={`prx-lrx-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'led_rx')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'led_rx', e.currentTarget.value)}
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
												checked={optBool(sid, 'rtscts', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setFlag(sid, 'rtscts', e.currentTarget.checked)}
											/>
											<span>{t('app.ser2net.serial.rtscts')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optBool(sid, 'local', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setFlag(sid, 'local', e.currentTarget.checked)}
											/>
											<span>{t('app.ser2net.serial.local')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optBool(sid, 'remctl', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setFlag(sid, 'remctl', e.currentTarget.checked)}
											/>
											<span>{t('app.ser2net.serial.remctl')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optBool(sid, 'xonxoff', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setFlag(
														sid,
														'xonxoff',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.ser2net.serial.xonxoff')}</span>
										</label>
									</div>

									<div class="mt-3">
										<label
											class="mb-1 block text-sm font-medium"
											for={`prx-opt-${sid}`}
										>
											{t('app.ser2net.proxies.options')}
										</label>
										<div class="mb-2 flex flex-wrap gap-2">
											{#each optList(sid, 'options') as item (item)}
												<span
													class="badge badge-outline gap-1 py-3 font-mono text-xs"
												>
													{item}
													{#if canWriteUci}
														<button
															type="button"
															class="btn btn-ghost btn-xs px-1"
															aria-label={`Remove ${item}`}
															onclick={() =>
																removeProxyOption(sid, item)}
														>
															×
														</button>
													{/if}
												</span>
											{/each}
										</div>
										{#if canWriteUci}
											<div class="flex gap-2">
												<input
													id={`prx-opt-${sid}`}
													type="text"
													class="input input-bordered input-sm w-full max-w-xs font-mono"
													value={newProxyOpt[sid] ?? ''}
													oninput={(e) =>
														(newProxyOpt = {
															...newProxyOpt,
															[sid]: e.currentTarget.value,
														})}
												/>
												<button
													type="button"
													class="btn btn-sm btn-outline"
													onclick={() => addProxyOption(sid)}
												>
													{t('app.ser2net.proxies.addOpt')}
												</button>
											</div>
										{/if}
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{:else}
				<Section title={t('app.ser2net.leds.title')}>
					{#if canWriteUci}
						<div class="mb-4 flex flex-wrap gap-2">
							<input
								type="text"
								class="input input-bordered input-sm w-48 font-mono"
								placeholder={t('app.ser2net.leds.namePlaceholder')}
								aria-label={t('app.ser2net.leds.add')}
								bind:value={newLedName}
								data-testid="ser2net-led-name-input"
							/>
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								onclick={addLed}
								data-testid="ser2net-led-add"
							>
								<Plus class="h-4 w-4" />
								{t('app.ser2net.leds.add')}
							</button>
						</div>
						{#if ledErr}
							<p class="mb-3 text-xs text-error">{ledErr}</p>
						{/if}
					{/if}

					{#if leds.length === 0}
						<p class="text-sm opacity-75">{t('app.ser2net.leds.empty')}</p>
					{:else}
						<div class="space-y-4">
							{#each leds as sec (sec['.name'])}
								{@const sid = sec['.name']}
								<div
									class="rounded-box border border-base-300 p-4"
									data-testid={`ser2net-led-card-${sid}`}
								>
									<div class="mb-3 flex items-center justify-between gap-2">
										<span class="font-mono font-semibold">{sid}</span>
										{#if canWriteUci}
											<button
												type="button"
												class="btn btn-ghost btn-xs text-error"
												onclick={() => removeSection(sid)}
											>
												<Trash2 class="h-3.5 w-3.5" />
												{t('app.ser2net.delete')}
											</button>
										{/if}
									</div>
									<div class="grid gap-4 md:grid-cols-4">
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`led-drv-${sid}`}
											>
												{t('app.ser2net.leds.driver')}
											</label>
											<input
												id={`led-drv-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'driver', 'sysfs')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'driver', e.currentTarget.value)}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`led-dev-${sid}`}
											>
												{t('app.ser2net.leds.device')}
											</label>
											<input
												id={`led-dev-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												value={opt(sid, 'device')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'device', e.currentTarget.value)}
												data-testid={`ser2net-led-device-${sid}`}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`led-dur-${sid}`}
											>
												{t('app.ser2net.leds.duration')}
											</label>
											<input
												id={`led-dur-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'duration', '20')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'duration', e.currentTarget.value)}
												data-testid={`ser2net-led-duration-${sid}`}
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`led-st-${sid}`}
											>
												{t('app.ser2net.leds.state')}
											</label>
											<input
												id={`led-st-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'state', '1')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setVal(sid, 'state', e.currentTarget.value)}
											/>
										</div>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{/if}
		</Tabs>
	{/if}
</div>
