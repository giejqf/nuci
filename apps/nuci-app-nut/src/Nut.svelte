<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		getNuciContext,
		Modal,
		poll,
		Section,
		Tabs,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { nutApi, type Action, type Status, type Target } from './api';
	import {
		NOTIFY_FLAGS,
		notifyFlagsOk,
		pathOk,
		SNMP_VERSIONS,
		uintOk,
		validateCgiHost,
		validateDriver,
		validateListen,
		validateMonitorTarget,
		validateUser,
		type CgiHostDraft,
		type DriverDraft,
		type ListenDraft,
		type MonitorTargetDraft,
		type UserDraft,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(nutApi(host));
	const writableServer = $derived(host.uci.canWrite('nut_server'));
	const writableMonitor = $derived(host.uci.canWrite('nut_monitor'));
	const writableCgi = $derived(host.uci.canWrite('nut_cgi'));
	const canRun = $derived(host.hasAccess('nuci-app-nut', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state('overview');

	// Modals (all local drafts so Cancel stages nothing).
	let driverOpen = $state(false);
	let driverEditName = $state<string | null>(null);
	let driverError = $state('');
	let driverDraft = $state<DriverDraft>(blankDriver());

	let userOpen = $state(false);
	let userEditId = $state<string | null>(null);
	let userError = $state('');
	let userInstcmdText = $state('');
	let userDraft = $state<UserDraft>(blankUser());

	let listenOpen = $state(false);
	let listenEditId = $state<string | null>(null);
	let listenError = $state('');
	let listenDraft = $state<ListenDraft>({ address: '127.0.0.1', port: '3493' });

	let monOpen = $state(false);
	let monEditId = $state<string | null>(null);
	let monError = $state('');
	let monDraft = $state<MonitorTargetDraft>(blankMon());

	let cgiOpen = $state(false);
	let cgiEditId = $state<string | null>(null);
	let cgiError = $state('');
	let cgiDraft = $state<CgiHostDraft>({
		upsname: '',
		hostname: '127.0.0.1',
		port: '3493',
		displayname: '',
	});

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const serverLoaded = $derived(uci.isLoaded('nut_server'));
	const monitorLoaded = $derived(uci.isLoaded('nut_monitor'));
	const cgiLoaded = $derived(uci.isLoaded('nut_cgi'));

	const drivers = $derived(uci.sections('nut_server', 'driver'));
	const users = $derived(uci.sections('nut_server', 'user'));
	const listens = $derived(uci.sections('nut_server', 'listen_address'));
	const masters = $derived(uci.sections('nut_monitor', 'master'));
	const slaves = $derived(uci.sections('nut_monitor', 'slave'));
	const cgiHosts = $derived(uci.sections('nut_cgi', 'host'));
	const upssetSection = $derived(uci.sections('nut_cgi', 'upsset')[0]);
	const upsmonSection = $derived(uci.getSection('nut_monitor', 'upsmon'));
	const upsdSection = $derived(uci.getSection('nut_server', 'upsd'));
	const driverGlobalSection = $derived(uci.getSection('nut_server', 'driver_global'));

	const str = (v: unknown) => (typeof v === 'string' ? v : '');
	const flagOn = (v: unknown) => ['1', 'true', 'yes', 'on'].includes(String(v ?? ''));
	const listOf = (v: unknown) =>
		Array.isArray(v)
			? v.map((x) => String(x).trim()).filter(Boolean)
			: typeof v === 'string' && v.trim()
				? v.trim().split(/\s+/)
				: [];

	const defaultNotifyFlags = $derived(listOf(upsmonSection?.defaultnotify));

	function blankDriver(): DriverDraft {
		return {
			name: '',
			driver: st?.drivers[0] ?? 'usbhid-ups',
			port: 'auto',
			desc: '',
			mfr: '',
			model: '',
			serial: '',
			offdelay: '',
			ondelay: '',
			pollfreq: '',
			sdorder: '',
			sdtime: '',
			maxstartdelay: '',
			vendorid: '',
			productid: '',
			vendor: '',
			product: '',
			bus: '',
			community: '',
			snmp_version: '',
			snmp_retries: '',
			snmp_timeout: '',
			enable_usb_serial: false,
			ignorelb: false,
			interruptonly: false,
			interruptsize: '',
			maxreport: '',
			nolock: false,
			notransferoids: false,
			synchronous: false,
		};
	}

	function blankUser(): UserDraft {
		return { username: '', password: '', upsmon: 'master', actions: [], instcmd: [] };
	}

	function blankMon(): MonitorTargetDraft {
		return {
			role: 'master',
			upsname: '',
			hostname: '127.0.0.1',
			port: '3493',
			powervalue: '1',
			username: '',
			password: '',
		};
	}

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		void Promise.all([
			host.uci.load('nut_server'),
			host.uci.load('nut_monitor'),
			host.uci.load('nut_cgi'),
		]).catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
	});

	async function run(target: Target, action: Action) {
		busy = true;
		try {
			await api.service(target, action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	function ensureSection(cfg: string, type: string, name: string) {
		if (!uci.getSection(cfg, name)) uci.add(cfg, type, name);
	}

	function toggleDefaultNotify(flag: string, checked: boolean) {
		if (!writableMonitor) return;
		ensureSection('nut_monitor', 'upsmon', 'upsmon');
		let next = defaultNotifyFlags.filter((f) => f !== flag);
		if (checked)
			next = flag === 'IGNORE' ? ['IGNORE'] : [...next.filter((f) => f !== 'IGNORE'), flag];
		if (!notifyFlagsOk(next)) return;
		uci.set('nut_monitor', 'upsmon', 'defaultnotify', next.length ? next : null);
	}

	function openDriver(name: string | null) {
		driverEditName = name;
		driverError = '';
		const row = name ? uci.getSection('nut_server', name) : null;
		driverDraft = row
			? {
					name: row['.name'],
					driver: str(row.driver),
					port: str(row.port),
					desc: str(row.desc),
					mfr: str(row.mfr),
					model: str(row.model),
					serial: str(row.serial),
					offdelay: str(row.offdelay),
					ondelay: str(row.ondelay),
					pollfreq: str(row.pollfreq),
					sdorder: str(row.sdorder),
					sdtime: str(row.sdtime),
					maxstartdelay: str(row.maxstartdelay),
					vendorid: str(row.vendorid),
					productid: str(row.productid),
					vendor: str(row.vendor),
					product: str(row.product),
					bus: str(row.bus),
					community: str(row.community),
					snmp_version: str(row.snmp_version),
					snmp_retries: str(row.snmp_retries),
					snmp_timeout: str(row.snmp_timeout),
					enable_usb_serial: flagOn(row.enable_usb_serial),
					ignorelb: flagOn(row.ignorelb),
					interruptonly: flagOn(row.interruptonly),
					interruptsize: str(row.interruptsize),
					maxreport: str(row.maxreport),
					nolock: flagOn(row.nolock),
					notransferoids: flagOn(row.notransferoids),
					synchronous: flagOn(row.synchronous),
				}
			: blankDriver();
		driverOpen = true;
	}

	function saveDriver() {
		if (!writableServer) return;
		const clean: DriverDraft = {
			...driverDraft,
			name: driverDraft.name.trim(),
			driver: driverDraft.driver.trim(),
			port: driverDraft.port.trim(),
			desc: driverDraft.desc.trim(),
			mfr: driverDraft.mfr.trim(),
			model: driverDraft.model.trim(),
			serial: driverDraft.serial.trim(),
			offdelay: driverDraft.offdelay.trim(),
			ondelay: driverDraft.ondelay.trim(),
			pollfreq: driverDraft.pollfreq.trim(),
			sdorder: driverDraft.sdorder.trim(),
			sdtime: driverDraft.sdtime.trim(),
			maxstartdelay: driverDraft.maxstartdelay.trim(),
			vendorid: driverDraft.vendorid.trim(),
			productid: driverDraft.productid.trim(),
			vendor: driverDraft.vendor.trim(),
			product: driverDraft.product.trim(),
			bus: driverDraft.bus.trim(),
			community: driverDraft.community.trim(),
			snmp_retries: driverDraft.snmp_retries.trim(),
			snmp_timeout: driverDraft.snmp_timeout.trim(),
			interruptsize: driverDraft.interruptsize.trim(),
			maxreport: driverDraft.maxreport.trim(),
		};
		const existing = drivers.map((d) => d['.name']).filter((n) => n !== driverEditName);
		const bad = validateDriver(clean, existing);
		if (bad) {
			driverError =
				bad === 'upsname_duplicate'
					? t('nut.err_duplicate_ups')
					: t('nut.invalid_field', { field: t(`nut.field_${bad}`) });
			return;
		}
		const values: Record<string, string | null> = {
			driver: clean.driver,
			port: clean.port,
			desc: clean.desc || null,
			mfr: clean.mfr || null,
			model: clean.model || null,
			serial: clean.serial || null,
			offdelay: clean.offdelay || null,
			ondelay: clean.ondelay || null,
			pollfreq: clean.pollfreq || null,
			sdorder: clean.sdorder || null,
			sdtime: clean.sdtime || null,
			maxstartdelay: clean.maxstartdelay || null,
			vendorid: clean.vendorid || null,
			productid: clean.productid || null,
			vendor: clean.vendor || null,
			product: clean.product || null,
			bus: clean.bus || null,
			community: clean.community || null,
			snmp_version: clean.snmp_version || null,
			snmp_retries: clean.snmp_retries || null,
			snmp_timeout: clean.snmp_timeout || null,
			interruptsize: clean.interruptsize || null,
			maxreport: clean.maxreport || null,
			enable_usb_serial: clean.enable_usb_serial ? '1' : null,
			ignorelb: clean.ignorelb ? '1' : null,
			interruptonly: clean.interruptonly ? '1' : null,
			nolock: clean.nolock ? '1' : null,
			notransferoids: clean.notransferoids ? '1' : null,
			synchronous: clean.synchronous ? '1' : null,
		};
		if (!driverEditName) {
			const init: Record<string, string> = {};
			for (const [k, v] of Object.entries(values)) if (v !== null) init[k] = v;
			uci.add('nut_server', 'driver', clean.name, init);
		} else {
			for (const [k, v] of Object.entries(values)) {
				const prev = uci.get('nut_server', driverEditName, k);
				if ((prev ?? null) !== v) uci.set('nut_server', driverEditName, k, v);
			}
		}
		driverOpen = false;
	}

	function openUser(id: string | null) {
		userEditId = id;
		userError = '';
		const row = id ? uci.getSection('nut_server', id) : null;
		const cmds = row ? listOf(row.instcmd) : [];
		userInstcmdText = cmds.join('\n');
		userDraft = row
			? {
					username: str(row.username),
					password: str(row.password),
					upsmon: str(row.upsmon) === 'slave' ? 'slave' : 'master',
					actions: listOf(row.actions),
					instcmd: cmds,
				}
			: blankUser();
		userOpen = true;
	}

	function saveUser() {
		if (!writableServer) return;
		const instcmd = userInstcmdText
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		const clean: UserDraft = {
			username: userDraft.username.trim(),
			password: userDraft.password,
			upsmon: userDraft.upsmon,
			actions: userDraft.actions,
			instcmd,
		};
		const bad = validateUser(clean);
		if (bad) {
			userError = t('nut.invalid_field', { field: t(`nut.field_${bad}`) });
			return;
		}
		const act = clean.actions.length ? clean.actions : null;
		const cmds = clean.instcmd.length ? clean.instcmd : null;
		if (!userEditId) {
			const init: Record<string, string | string[]> = {
				username: clean.username,
				password: clean.password,
				upsmon: clean.upsmon,
			};
			if (act) init.actions = act;
			if (cmds) init.instcmd = cmds;
			uci.add('nut_server', 'user', undefined, init);
		} else {
			uci.set('nut_server', userEditId, 'username', clean.username);
			uci.set('nut_server', userEditId, 'password', clean.password);
			uci.set('nut_server', userEditId, 'upsmon', clean.upsmon);
			uci.set('nut_server', userEditId, 'actions', act);
			uci.set('nut_server', userEditId, 'instcmd', cmds);
		}
		userOpen = false;
	}

	function openListen(id: string | null) {
		listenEditId = id;
		listenError = '';
		const row = id ? uci.getSection('nut_server', id) : null;
		listenDraft = row
			? { address: str(row.address), port: str(row.port) }
			: { address: '127.0.0.1', port: '3493' };
		listenOpen = true;
	}

	function saveListen() {
		if (!writableServer) return;
		const clean = { address: listenDraft.address.trim(), port: listenDraft.port.trim() };
		const bad = validateListen(clean);
		if (bad) {
			listenError = t('nut.invalid_field', { field: t(`nut.field_${bad}`) });
			return;
		}
		if (!listenEditId) {
			const init: Record<string, string> = { address: clean.address };
			if (clean.port) init.port = clean.port;
			uci.add('nut_server', 'listen_address', undefined, init);
		} else {
			uci.set('nut_server', listenEditId, 'address', clean.address);
			uci.set('nut_server', listenEditId, 'port', clean.port || null);
		}
		listenOpen = false;
	}

	function openMon(id: string | null, role: 'master' | 'slave') {
		monEditId = id;
		monError = '';
		const row = id ? uci.getSection('nut_monitor', id) : null;
		monDraft = row
			? {
					role,
					upsname: str(row.upsname),
					hostname: str(row.hostname),
					port: str(row.port),
					powervalue: str(row.powervalue) || '1',
					username: str(row.username),
					password: str(row.password),
				}
			: { ...blankMon(), role };
		monOpen = true;
	}

	function saveMon() {
		if (!writableMonitor) return;
		const clean: MonitorTargetDraft = {
			...monDraft,
			upsname: monDraft.upsname.trim(),
			hostname: monDraft.hostname.trim(),
			port: monDraft.port.trim(),
			powervalue: monDraft.powervalue.trim(),
			username: monDraft.username.trim(),
		};
		const bad = validateMonitorTarget(clean);
		if (bad) {
			monError = t('nut.invalid_field', { field: t(`nut.field_${bad}`) });
			return;
		}
		ensureSection('nut_monitor', 'upsmon', 'upsmon');
		if (!monEditId) {
			const init: Record<string, string> = {
				upsname: clean.upsname,
				hostname: clean.hostname,
				powervalue: clean.powervalue,
				username: clean.username,
				password: clean.password,
			};
			if (clean.port) init.port = clean.port;
			uci.add('nut_monitor', clean.role, undefined, init);
		} else {
			uci.set('nut_monitor', monEditId, 'upsname', clean.upsname);
			uci.set('nut_monitor', monEditId, 'hostname', clean.hostname);
			uci.set('nut_monitor', monEditId, 'port', clean.port || null);
			uci.set('nut_monitor', monEditId, 'powervalue', clean.powervalue);
			uci.set('nut_monitor', monEditId, 'username', clean.username);
			uci.set('nut_monitor', monEditId, 'password', clean.password);
		}
		monOpen = false;
	}

	function openCgi(id: string | null) {
		cgiEditId = id;
		cgiError = '';
		const row = id ? uci.getSection('nut_cgi', id) : null;
		cgiDraft = row
			? {
					upsname: str(row.upsname),
					hostname: str(row.hostname),
					port: str(row.port),
					displayname: str(row.displayname),
				}
			: { upsname: '', hostname: '127.0.0.1', port: '3493', displayname: '' };
		cgiOpen = true;
	}

	function saveCgi() {
		if (!writableCgi) return;
		const clean = {
			upsname: cgiDraft.upsname.trim(),
			hostname: cgiDraft.hostname.trim(),
			port: cgiDraft.port.trim(),
			displayname: cgiDraft.displayname.trim(),
		};
		const bad = validateCgiHost(clean);
		if (bad) {
			cgiError = t('nut.invalid_field', { field: t(`nut.field_${bad}`) });
			return;
		}
		if (!cgiEditId) {
			const init: Record<string, string> = {
				upsname: clean.upsname,
				hostname: clean.hostname,
				displayname: clean.displayname,
			};
			if (clean.port) init.port = clean.port;
			uci.add('nut_cgi', 'host', undefined, init);
		} else {
			uci.set('nut_cgi', cgiEditId, 'upsname', clean.upsname);
			uci.set('nut_cgi', cgiEditId, 'hostname', clean.hostname);
			uci.set('nut_cgi', cgiEditId, 'port', clean.port || null);
			uci.set('nut_cgi', cgiEditId, 'displayname', clean.displayname);
		}
		cgiOpen = false;
	}

	const uintValidator = (v: string) => (uintOk(v) ? null : t('nut.err_uint'));
	const pathValidator = (v: string) => (pathOk(v) ? null : t('nut.err_path'));
</script>

<Section title={t('nut.nav')} description={t('nut.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writableServer}<p>{t('nut.read_only')}</p>{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="nut-ready">
			<span
				class="badge {st.server.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="nut-server-running"
				>{t('nut.srv_server')}: {st.server.running
					? t('nut.running')
					: t('nut.stopped')}</span
			>
			<span
				class="badge {st.monitor.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="nut-monitor-running"
				>{t('nut.srv_monitor')}: {st.monitor.running
					? t('nut.running')
					: t('nut.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="nut-cgi-boot"
				>{t('nut.srv_cgi')}: {st.cgi.enabled ? t('nut.boot_on') : t('nut.boot_off')}</span
			>
		</div>
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('nut.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{:else if !error}
		<span class="loading loading-spinner" role="status" aria-label={t('nut.loading')}></span>
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={[
		{ id: 'overview', label: t('nut.tab_overview') },
		{ id: 'server', label: t('nut.tab_server') },
		{ id: 'monitor', label: t('nut.tab_monitor') },
		{ id: 'cgi', label: t('nut.tab_cgi') },
	]}
>
	{#if tab === 'overview'}
		<Section title={t('nut.services_title')} description={t('nut.services_help')}>
			{#if st}
				<div class="space-y-3">
					{#each [{ target: 'server' as Target, label: t('nut.srv_server'), running: st.server.running, enabled: st.server.enabled }, { target: 'monitor' as Target, label: t('nut.srv_monitor'), running: st.monitor.running, enabled: st.monitor.enabled }, { target: 'cgi' as Target, label: t('nut.srv_cgi'), running: null, enabled: st.cgi.enabled }] as item (item.target)}
						<div
							class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 pb-2"
						>
							<div class="flex flex-wrap items-center gap-2">
								<span class="font-medium">{item.label}</span>
								{#if item.running !== null}
									<span
										class="badge badge-sm {item.running
											? 'badge-success'
											: 'badge-ghost'}"
										>{item.running ? t('nut.running') : t('nut.stopped')}</span
									>
								{/if}
								<span class="badge badge-sm badge-ghost"
									>{item.enabled ? t('nut.boot_on') : t('nut.boot_off')}</span
								>
							</div>
							{#if canRun}
								<div class="flex flex-wrap gap-1.5">
									{#each item.target === 'cgi' ? ['reload', 'enable', 'disable'] : ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}
										<button
											type="button"
											class="btn btn-xs"
											disabled={working}
											onclick={() => run(item.target, action as Action)}
											data-testid="nut-{item.target}-{action}"
											>{t(`nut.${action}`)}</button
										>
									{/each}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</Section>

		<Section title={t('nut.telemetry_title')} description={t('nut.telemetry_help')}>
			{#if st && st.ups.length > 0}
				<div class="overflow-x-auto">
					<table class="table table-sm nuci-stack" data-testid="nut-telemetry-table">
						<thead>
							<tr>
								<th>{t('nut.field_upsname')}</th>
								<th>{t('nut.col_status')}</th>
								<th>{t('nut.col_charge')}</th>
								<th>{t('nut.col_load')}</th>
								<th>{t('nut.col_model')}</th>
							</tr>
						</thead>
						<tbody>
							{#each st.ups as item (item.name)}
								<tr>
									<td data-label={t('nut.field_upsname')}>{item.name}</td>
									<td data-label={t('nut.col_status')}
										>{item.online
											? item.data['ups.status'] || t('nut.online')
											: t('nut.offline')}</td
									>
									<td data-label={t('nut.col_charge')}
										>{item.data['battery.charge']
											? `${item.data['battery.charge']}%`
											: '—'}</td
									>
									<td data-label={t('nut.col_load')}
										>{item.data['ups.load']
											? `${item.data['ups.load']}%`
											: '—'}</td
									>
									<td data-label={t('nut.col_model')}
										>{item.data['ups.model'] ||
											item.data['device.model'] ||
											'—'}</td
									>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{:else}
				<p class="text-base-content/75 text-sm" data-testid="nut-no-telemetry">
					{t('nut.no_telemetry')}
				</p>
			{/if}
		</Section>
	{:else if tab === 'server' && serverLoaded}
		<Section title={t('nut.drivers_title')} description={t('nut.drivers_help')}>
			{#if writableServer}
				<div class="mb-3">
					<button
						type="button"
						class="btn btn-primary btn-sm"
						onclick={() => openDriver(null)}
						data-testid="nut-add-driver">{t('nut.add_driver')}</button
					>
				</div>
			{/if}
			{#if drivers.length === 0}
				<p class="text-base-content/75 text-sm">{t('nut.no_drivers')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm nuci-stack" data-testid="nut-drivers-table">
						<thead>
							<tr>
								<th>{t('nut.field_upsname')}</th>
								<th>{t('nut.field_driver')}</th>
								<th>{t('nut.field_port')}</th>
								<th>{t('nut.field_desc')}</th>
								<th>{t('nut.col_actions')}</th>
							</tr>
						</thead>
						<tbody>
							{#each drivers as row (row['.name'])}
								<tr>
									<td data-label={t('nut.field_upsname')}>{row['.name']}</td>
									<td data-label={t('nut.field_driver')}>{row.driver || '—'}</td>
									<td data-label={t('nut.field_port')}>{row.port || '—'}</td>
									<td data-label={t('nut.field_desc')}>{row.desc || '—'}</td>
									<td data-label={t('nut.col_actions')}>
										<div class="flex gap-2">
											<button
												type="button"
												class="btn btn-ghost btn-xs"
												onclick={() => openDriver(row['.name'])}
												>{writableServer
													? t('nut.edit')
													: t('nut.view')}</button
											>
											{#if writableServer}
												<button
													type="button"
													class="btn btn-ghost btn-xs text-error"
													onclick={() =>
														uci.remove('nut_server', row['.name'])}
													>{t('nut.delete')}</button
												>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>

		<Section title={t('nut.users_title')} description={t('nut.users_help')}>
			{#if writableServer}
				<div class="mb-3">
					<button
						type="button"
						class="btn btn-primary btn-sm"
						onclick={() => openUser(null)}
						data-testid="nut-add-user">{t('nut.add_user')}</button
					>
				</div>
			{/if}
			{#if users.length === 0}
				<p class="text-base-content/75 text-sm">{t('nut.no_users')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm nuci-stack" data-testid="nut-users-table">
						<thead>
							<tr>
								<th>{t('nut.field_username')}</th>
								<th>{t('nut.field_role')}</th>
								<th>{t('nut.field_actions')}</th>
								<th>{t('nut.col_actions')}</th>
							</tr>
						</thead>
						<tbody>
							{#each users as row (row['.name'])}
								<tr>
									<td data-label={t('nut.field_username')}
										>{row.username || '—'}</td
									>
									<td data-label={t('nut.field_role')}
										>{row.upsmon === 'slave'
											? t('nut.role_slave')
											: t('nut.role_master')}</td
									>
									<td data-label={t('nut.field_actions')}
										>{listOf(row.actions).join(', ') || '—'}</td
									>
									<td data-label={t('nut.col_actions')}>
										<div class="flex gap-2">
											<button
												type="button"
												class="btn btn-ghost btn-xs"
												onclick={() => openUser(row['.name'])}
												>{writableServer
													? t('nut.edit')
													: t('nut.view')}</button
											>
											{#if writableServer}
												<button
													type="button"
													class="btn btn-ghost btn-xs text-error"
													onclick={() =>
														uci.remove('nut_server', row['.name'])}
													>{t('nut.delete')}</button
												>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>

		<Section title={t('nut.listen_title')}>
			{#if writableServer}
				<div class="mb-3">
					<button
						type="button"
						class="btn btn-primary btn-sm"
						onclick={() => openListen(null)}
						data-testid="nut-add-listen">{t('nut.add_listen')}</button
					>
				</div>
			{/if}
			{#if listens.length === 0}
				<p class="text-base-content/75 text-sm">{t('nut.no_listens')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm nuci-stack" data-testid="nut-listen-table">
						<thead>
							<tr>
								<th>{t('nut.field_address')}</th>
								<th>{t('nut.field_port')}</th>
								<th>{t('nut.col_actions')}</th>
							</tr>
						</thead>
						<tbody>
							{#each listens as row (row['.name'])}
								<tr>
									<td data-label={t('nut.field_address')}>{row.address || '—'}</td
									>
									<td data-label={t('nut.field_port')}>{row.port || '3493'}</td>
									<td data-label={t('nut.col_actions')}>
										<div class="flex gap-2">
											<button
												type="button"
												class="btn btn-ghost btn-xs"
												onclick={() => openListen(row['.name'])}
												>{writableServer
													? t('nut.edit')
													: t('nut.view')}</button
											>
											{#if writableServer}
												<button
													type="button"
													class="btn btn-ghost btn-xs text-error"
													onclick={() =>
														uci.remove('nut_server', row['.name'])}
													>{t('nut.delete')}</button
												>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>

		<Section title={t('nut.upsd_global_title')}>
			{#if !upsdSection && writableServer}
				<button
					type="button"
					class="btn btn-sm"
					onclick={() => ensureSection('nut_server', 'upsd', 'upsd')}
					data-testid="nut-init-upsd">{t('nut.init_section')}</button
				>
			{:else if upsdSection}
				<TextField
					label={t('nut.field_maxage')}
					uci="nut_server.upsd.maxage"
					validate={uintValidator}
					placeholder="15"
				/>
				<TextField
					label={t('nut.field_maxconn')}
					uci="nut_server.upsd.maxconn"
					validate={uintValidator}
					placeholder="24"
				/>
				<TextField
					label={t('nut.field_runas')}
					uci="nut_server.upsd.runas"
					placeholder="nut"
				/>
				<TextField
					label={t('nut.field_statepath')}
					uci="nut_server.upsd.statepath"
					validate={pathValidator}
					placeholder="/var/run/nut"
				/>
				{#if st?.ssl.upsd}
					<TextField
						label={t('nut.field_certfile')}
						uci="nut_server.upsd.certfile"
						validate={pathValidator}
					/>
				{/if}
			{/if}
		</Section>

		<Section title={t('nut.driver_global_title')}>
			{#if !driverGlobalSection && writableServer}
				<button
					type="button"
					class="btn btn-sm"
					onclick={() => ensureSection('nut_server', 'driver_global', 'driver_global')}
					>{t('nut.init_section')}</button
				>
			{:else if driverGlobalSection}
				<TextField
					label={t('nut.field_pollinterval')}
					uci="nut_server.driver_global.pollinterval"
					validate={uintValidator}
					placeholder="2"
				/>
				<TextField
					label={t('nut.field_maxretry')}
					uci="nut_server.driver_global.maxretry"
					validate={uintValidator}
					placeholder="1"
				/>
				<TextField
					label={t('nut.field_retrydelay')}
					uci="nut_server.driver_global.retrydelay"
					validate={uintValidator}
					placeholder="5"
				/>
				<TextField
					label={t('nut.field_maxstartdelay')}
					uci="nut_server.driver_global.maxstartdelay"
					validate={uintValidator}
					placeholder="45"
				/>
				<Toggle
					label={t('nut.field_synchronous')}
					uci="nut_server.driver_global.synchronous"
				/>
			{/if}
		</Section>
	{:else if tab === 'monitor' && monitorLoaded}
		<Section title={t('nut.monitor_targets_title')} description={t('nut.monitor_targets_help')}>
			{#if writableMonitor}
				<div class="mb-3 flex flex-wrap gap-2">
					<button
						type="button"
						class="btn btn-primary btn-sm"
						onclick={() => openMon(null, 'master')}
						data-testid="nut-add-master">{t('nut.add_master')}</button
					>
					<button
						type="button"
						class="btn btn-sm"
						onclick={() => openMon(null, 'slave')}
						data-testid="nut-add-slave">{t('nut.add_slave')}</button
					>
				</div>
			{/if}
			{#if masters.length === 0 && slaves.length === 0}
				<p class="text-base-content/75 text-sm">{t('nut.no_monitor_targets')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm nuci-stack" data-testid="nut-monitor-table">
						<thead>
							<tr>
								<th>{t('nut.field_role')}</th>
								<th>{t('nut.field_upsname')}</th>
								<th>{t('nut.field_hostname')}</th>
								<th>{t('nut.field_username')}</th>
								<th>{t('nut.col_actions')}</th>
							</tr>
						</thead>
						<tbody>
							{#each [...masters.map( (r) => ({ row: r, role: 'master' as const }) ), ...slaves.map( (r) => ({ row: r, role: 'slave' as const }) )] as entry (entry.row['.name'])}
								<tr>
									<td data-label={t('nut.field_role')}
										>{entry.role === 'master'
											? t('nut.role_master')
											: t('nut.role_slave')}</td
									>
									<td data-label={t('nut.field_upsname')}
										>{entry.row.upsname || '—'}</td
									>
									<td data-label={t('nut.field_hostname')}
										>{entry.row.hostname || '—'}{entry.row.port
											? `:${entry.row.port}`
											: ''}</td
									>
									<td data-label={t('nut.field_username')}
										>{entry.row.username || '—'}</td
									>
									<td data-label={t('nut.col_actions')}>
										<div class="flex gap-2">
											<button
												type="button"
												class="btn btn-ghost btn-xs"
												onclick={() =>
													openMon(entry.row['.name'], entry.role)}
												>{writableMonitor
													? t('nut.edit')
													: t('nut.view')}</button
											>
											{#if writableMonitor}
												<button
													type="button"
													class="btn btn-ghost btn-xs text-error"
													onclick={() =>
														uci.remove(
															'nut_monitor',
															entry.row['.name'],
														)}>{t('nut.delete')}</button
												>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>

		<Section title={t('nut.monitor_global_title')}>
			{#if !upsmonSection && writableMonitor}
				<button
					type="button"
					class="btn btn-sm"
					onclick={() => ensureSection('nut_monitor', 'upsmon', 'upsmon')}
					data-testid="nut-init-upsmon">{t('nut.init_section')}</button
				>
			{:else if upsmonSection}
				<TextField
					label={t('nut.field_minsupplies')}
					uci="nut_monitor.upsmon.minsupplies"
					validate={uintValidator}
					placeholder="1"
				/>
				<TextField
					label={t('nut.field_pollfreq')}
					uci="nut_monitor.upsmon.pollfreq"
					validate={uintValidator}
					placeholder="5"
				/>
				<TextField
					label={t('nut.field_pollfreqalert')}
					uci="nut_monitor.upsmon.pollfreqalert"
					validate={uintValidator}
					placeholder="5"
				/>
				<TextField
					label={t('nut.field_hostsync')}
					uci="nut_monitor.upsmon.hostsync"
					validate={uintValidator}
					placeholder="15"
				/>
				<TextField
					label={t('nut.field_deadtime')}
					uci="nut_monitor.upsmon.deadtime"
					validate={uintValidator}
					placeholder="15"
				/>
				<TextField
					label={t('nut.field_runas')}
					uci="nut_monitor.upsmon.runas"
					placeholder="nutmon"
				/>
				<TextField
					label={t('nut.field_notifycmd')}
					uci="nut_monitor.upsmon.notifycmd"
					validate={pathValidator}
				/>
				<TextField
					label={t('nut.field_shutdowncmd')}
					uci="nut_monitor.upsmon.shutdowncmd"
					validate={pathValidator}
					placeholder="/usr/sbin/nutshutdown"
				/>
				<fieldset class="my-3">
					<legend class="mb-1 text-sm font-medium">{t('nut.field_defaultnotify')}</legend>
					<div class="flex flex-wrap gap-4">
						{#each NOTIFY_FLAGS as flag (flag)}
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={defaultNotifyFlags.includes(flag)}
									disabled={!writableMonitor}
									onchange={(e) =>
										toggleDefaultNotify(flag, e.currentTarget.checked)}
								/>
								<span>{flag}</span>
							</label>
						{/each}
					</div>
				</fieldset>
				{#if st?.ssl.upsmon}
					<TextField
						label={t('nut.field_certpath')}
						uci="nut_monitor.upsmon.certpath"
						validate={pathValidator}
						placeholder="/etc/ssl/certs"
					/>
					<Toggle label={t('nut.field_certverify')} uci="nut_monitor.upsmon.certverify" />
					<Toggle label={t('nut.field_forcessl')} uci="nut_monitor.upsmon.forcessl" />
				{/if}
			{/if}
		</Section>
	{:else if tab === 'cgi' && cgiLoaded}
		<Section title={t('nut.cgi_title')} description={t('nut.cgi_help')}>
			{#if upssetSection}
				<Toggle
					label={t('nut.cgi_enable')}
					uci="nut_cgi.{upssetSection['.name']}.enable"
					testid="nut-cgi-enable"
				/>
			{/if}
			{#if writableCgi}
				<div class="my-3">
					<button
						type="button"
						class="btn btn-primary btn-sm"
						onclick={() => openCgi(null)}
						data-testid="nut-add-cgi">{t('nut.add_cgi_host')}</button
					>
				</div>
			{/if}
			{#if cgiHosts.length === 0}
				<p class="text-base-content/75 text-sm">{t('nut.no_cgi_hosts')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm nuci-stack" data-testid="nut-cgi-table">
						<thead>
							<tr>
								<th>{t('nut.field_upsname')}</th>
								<th>{t('nut.field_hostname')}</th>
								<th>{t('nut.field_displayname')}</th>
								<th>{t('nut.col_actions')}</th>
							</tr>
						</thead>
						<tbody>
							{#each cgiHosts as row (row['.name'])}
								<tr>
									<td data-label={t('nut.field_upsname')}>{row.upsname || '—'}</td
									>
									<td data-label={t('nut.field_hostname')}
										>{row.hostname || '—'}{row.port ? `:${row.port}` : ''}</td
									>
									<td data-label={t('nut.field_displayname')}
										>{row.displayname || '—'}</td
									>
									<td data-label={t('nut.col_actions')}>
										<div class="flex gap-2">
											<button
												type="button"
												class="btn btn-ghost btn-xs"
												onclick={() => openCgi(row['.name'])}
												>{writableCgi
													? t('nut.edit')
													: t('nut.view')}</button
											>
											{#if writableCgi}
												<button
													type="button"
													class="btn btn-ghost btn-xs text-error"
													onclick={() =>
														uci.remove('nut_cgi', row['.name'])}
													>{t('nut.delete')}</button
												>
											{/if}
										</div>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>
	{/if}
</Tabs>

<Modal
	open={driverOpen}
	title={driverEditName ? t('nut.edit_driver') : t('nut.add_driver')}
	onclose={() => (driverOpen = false)}
>
	{#if driverError}<p role="alert" class="text-error mb-2 text-sm">{driverError}</p>{/if}
	<div class="space-y-3">
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_upsname')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.name}
				disabled={!writableServer || driverEditName !== null}
				placeholder="myups"
				data-testid="nut-driver-name"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_driver')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				list="nut-driver-list"
				bind:value={driverDraft.driver}
				disabled={!writableServer}
				data-testid="nut-driver-type"
			/>
			<datalist id="nut-driver-list">
				{#each st?.drivers ?? [] as drv (drv)}
					<option value={drv}></option>
				{/each}
			</datalist>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_port')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.port}
				disabled={!writableServer}
				placeholder="auto"
				data-testid="nut-driver-port"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_desc')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.desc}
				disabled={!writableServer}
				data-testid="nut-driver-desc"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_mfr')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.mfr}
				disabled={!writableServer}
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_model')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.model}
				disabled={!writableServer}
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_serial')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.serial}
				disabled={!writableServer}
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_vendorid')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.vendorid}
				disabled={!writableServer}
				placeholder="051d"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_productid')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.productid}
				disabled={!writableServer}
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_snmp_version')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={driverDraft.snmp_version}
				disabled={!writableServer}
			>
				{#each SNMP_VERSIONS as ver (ver)}
					<option value={ver}>{ver || t('nut.opt_default')}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_community')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={driverDraft.community}
				disabled={!writableServer}
			/>
		</label>
		<div class="flex flex-wrap gap-4 pt-1">
			<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					bind:checked={driverDraft.enable_usb_serial}
					disabled={!writableServer}
				/>
				<span>{t('nut.field_enable_usb_serial')}</span>
			</label>
			<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					bind:checked={driverDraft.ignorelb}
					disabled={!writableServer}
				/>
				<span>{t('nut.field_ignorelb')}</span>
			</label>
			<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					bind:checked={driverDraft.synchronous}
					disabled={!writableServer}
				/>
				<span>{t('nut.field_synchronous')}</span>
			</label>
		</div>
	</div>
	{#snippet actions()}
		<button
			type="button"
			class="btn"
			onclick={() => (driverOpen = false)}
			data-testid="nut-driver-cancel">{t('nut.cancel')}</button
		>
		{#if writableServer}
			<button
				type="button"
				class="btn btn-primary"
				onclick={saveDriver}
				data-testid="nut-driver-done">{t('nut.done')}</button
			>
		{/if}
	{/snippet}
</Modal>

<Modal
	open={userOpen}
	title={userEditId ? t('nut.edit_user') : t('nut.add_user')}
	onclose={() => (userOpen = false)}
>
	{#if userError}<p role="alert" class="text-error mb-2 text-sm">{userError}</p>{/if}
	<div class="space-y-3">
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_username')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={userDraft.username}
				disabled={!writableServer}
				data-testid="nut-user-name"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_password')}</span>
			<input
				type="password"
				autocomplete="new-password"
				class="input input-bordered w-full"
				bind:value={userDraft.password}
				disabled={!writableServer}
				data-testid="nut-user-password"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_role')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={userDraft.upsmon}
				disabled={!writableServer}
				data-testid="nut-user-role"
			>
				<option value="master">{t('nut.role_master')}</option>
				<option value="slave">{t('nut.role_slave')}</option>
			</select>
		</label>
		<fieldset>
			<legend class="mb-1 text-sm font-medium">{t('nut.field_actions')}</legend>
			<div class="flex gap-4">
				{#each ['set', 'fsd'] as act (act)}
					<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
						<input
							type="checkbox"
							class="checkbox checkbox-sm"
							checked={userDraft.actions.includes(act)}
							disabled={!writableServer}
							onchange={(e) => {
								const next = userDraft.actions.filter((a) => a !== act);
								if (e.currentTarget.checked) next.push(act);
								userDraft.actions = next;
							}}
						/>
						<span>{t(`nut.action_${act}`)}</span>
					</label>
				{/each}
			</div>
		</fieldset>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_instcmd')}</span>
			<textarea
				class="textarea textarea-bordered w-full font-mono text-sm"
				rows="2"
				bind:value={userInstcmdText}
				disabled={!writableServer}></textarea>
		</label>
	</div>
	{#snippet actions()}
		<button type="button" class="btn" onclick={() => (userOpen = false)}
			>{t('nut.cancel')}</button
		>
		{#if writableServer}
			<button
				type="button"
				class="btn btn-primary"
				onclick={saveUser}
				data-testid="nut-user-done">{t('nut.done')}</button
			>
		{/if}
	{/snippet}
</Modal>

<Modal
	open={listenOpen}
	title={listenEditId ? t('nut.edit_listen') : t('nut.add_listen')}
	onclose={() => (listenOpen = false)}
>
	{#if listenError}<p role="alert" class="text-error mb-2 text-sm">{listenError}</p>{/if}
	<div class="space-y-3">
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_address')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenDraft.address}
				disabled={!writableServer}
				placeholder="127.0.0.1"
				data-testid="nut-listen-addr"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_port')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenDraft.port}
				disabled={!writableServer}
				placeholder="3493"
				data-testid="nut-listen-port"
			/>
		</label>
	</div>
	{#snippet actions()}
		<button type="button" class="btn" onclick={() => (listenOpen = false)}
			>{t('nut.cancel')}</button
		>
		{#if writableServer}
			<button
				type="button"
				class="btn btn-primary"
				onclick={saveListen}
				data-testid="nut-listen-done">{t('nut.done')}</button
			>
		{/if}
	{/snippet}
</Modal>

<Modal
	open={monOpen}
	title={monDraft.role === 'master' ? t('nut.add_master') : t('nut.add_slave')}
	onclose={() => (monOpen = false)}
>
	{#if monError}<p role="alert" class="text-error mb-2 text-sm">{monError}</p>{/if}
	<div class="space-y-3">
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_upsname')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={monDraft.upsname}
				disabled={!writableMonitor}
				data-testid="nut-mon-upsname"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_hostname')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={monDraft.hostname}
				disabled={!writableMonitor}
				data-testid="nut-mon-host"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_port')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={monDraft.port}
				disabled={!writableMonitor}
				data-testid="nut-mon-port"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_powervalue')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={monDraft.powervalue}
				disabled={!writableMonitor}
				data-testid="nut-mon-power"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_username')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={monDraft.username}
				disabled={!writableMonitor}
				data-testid="nut-mon-user"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_password')}</span>
			<input
				type="password"
				autocomplete="new-password"
				class="input input-bordered w-full"
				bind:value={monDraft.password}
				disabled={!writableMonitor}
				data-testid="nut-mon-pass"
			/>
		</label>
	</div>
	{#snippet actions()}
		<button type="button" class="btn" onclick={() => (monOpen = false)}
			>{t('nut.cancel')}</button
		>
		{#if writableMonitor}
			<button
				type="button"
				class="btn btn-primary"
				onclick={saveMon}
				data-testid="nut-mon-done">{t('nut.done')}</button
			>
		{/if}
	{/snippet}
</Modal>

<Modal
	open={cgiOpen}
	title={cgiEditId ? t('nut.edit_cgi_host') : t('nut.add_cgi_host')}
	onclose={() => (cgiOpen = false)}
>
	{#if cgiError}<p role="alert" class="text-error mb-2 text-sm">{cgiError}</p>{/if}
	<div class="space-y-3">
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_upsname')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={cgiDraft.upsname}
				disabled={!writableCgi}
				data-testid="nut-cgi-upsname"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_hostname')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={cgiDraft.hostname}
				disabled={!writableCgi}
				data-testid="nut-cgi-host"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_port')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={cgiDraft.port}
				disabled={!writableCgi}
				data-testid="nut-cgi-port"
			/>
		</label>
		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('nut.field_displayname')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={cgiDraft.displayname}
				disabled={!writableCgi}
				data-testid="nut-cgi-display"
			/>
		</label>
	</div>
	{#snippet actions()}
		<button type="button" class="btn" onclick={() => (cgiOpen = false)}
			>{t('nut.cancel')}</button
		>
		{#if writableCgi}
			<button
				type="button"
				class="btn btn-primary"
				onclick={saveCgi}
				data-testid="nut-cgi-done">{t('nut.done')}</button
			>
		{/if}
	{/snippet}
</Modal>
