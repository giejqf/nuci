<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		getNuciContext,
		poll,
		Section,
		Select,
		Tabs,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { ocservApi, type Action, type Status, type TemplateResult } from './api';
	import {
		domainOk,
		groupOk,
		ipOk,
		ipv4Ok,
		ipv6CidrOk,
		isCryptHash,
		passwordInputOk,
		pathOk,
		portOk,
		routeMaskOk,
		uintOk,
		usernameOk,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(ocservApi(host));
	const writable = $derived(host.uci.canWrite('ocserv'));
	const canRun = $derived(host.hasAccess('nuci-app-ocserv', 'write'));

	let st = $state<Status | null>(null);
	let tmpl = $state<TemplateResult | null>(null);
	let tmplDraft = $state('');
	let tmplLoaded = $state(false);
	let tmplBusy = $state(false);
	let error = $state('');
	let loadError = $state('');
	let tmplError = $state('');
	let busy = $state(false);
	let tab = $state('general');

	let newDnsIp = $state('');
	let newDnsErr = $state('');
	let newRouteIp = $state('');
	let newRouteMask = $state('255.255.255.0');
	let newRouteErr = $state('');
	let newUserName = $state('');
	let newUserGroup = $state('*');
	let newUserPassword = $state('');
	let newUserErr = $state('');
	let userBusy = $state(false);

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('ocserv'));
	const cfgId = $derived(uci.sections('ocserv', 'ocserv')[0]?.['.name'] ?? 'config');
	const dnsSections = $derived(uci.sections('ocserv', 'dns'));
	const routeSections = $derived(uci.sections('ocserv', 'routes'));
	const userSections = $derived(
		uci.sections('ocserv', 'ocservusers').filter((s) => {
			const name = String(s.name ?? '').trim();
			const pw = String(s.password ?? '').trim();
			return name.length > 0 || pw.length > 0;
		}),
	);

	const authVal = $derived(String(uci.get('ocserv', cfgId, 'auth') ?? 'plain'));
	const zoneVal = $derived(String(uci.get('ocserv', cfgId, 'zone') ?? 'lan'));
	const zoneOptions = $derived.by(() => {
		const list: string[] = [];
		for (const z of st?.zones ?? ['lan', 'wan']) {
			if (!list.includes(z)) list.push(z);
		}
		if (zoneVal && !list.includes(zoneVal)) list.push(zoneVal);
		return list.map((z) => ({ value: z, label: z }));
	});
	const authOptions = $derived.by(() => {
		const opts = [
			{ value: 'plain', label: t('ocserv.auth_plain') },
			{ value: 'pam', label: t('ocserv.auth_pam') },
		];
		if (authVal && authVal !== 'plain' && authVal !== 'pam') {
			opts.push({ value: authVal, label: authVal });
		}
		return opts;
	});

	const portValidator = (v: string) => (portOk(v, false) ? null : t('ocserv.err_port'));
	const optPortValidator = (v: string) => (portOk(v, true) ? null : t('ocserv.err_port'));
	const uintValidator = (v: string) => (uintOk(v, true) ? null : t('ocserv.err_uint'));
	const ipv4Validator = (v: string) => (ipv4Ok(v, true) ? null : t('ocserv.err_ipv4'));
	const ipv6Validator = (v: string) => (ipv6CidrOk(v, true) ? null : t('ocserv.err_ipv6'));
	const domainValidator = (v: string) => (domainOk(v) ? null : t('ocserv.err_domain'));
	const pathValidator = (v: string) => (pathOk(v) ? null : t('ocserv.err_path'));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	async function loadTemplate() {
		tmplBusy = true;
		try {
			tmpl = await api.template();
			tmplDraft = tmpl.content;
			tmplLoaded = true;
			tmplError = '';
		} catch (e) {
			tmplError = String((e as Error).message ?? e);
		} finally {
			tmplBusy = false;
		}
	}

	onMount(() => {
		void host.uci.load('ocserv').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (tab === 'template' && !tmplLoaded && !tmplBusy) void loadTemplate();
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	function addDns() {
		const ip = newDnsIp.trim();
		if (!ipOk(ip)) {
			newDnsErr = t('ocserv.err_ip');
			return;
		}
		newDnsErr = '';
		uci.add('ocserv', 'dns', undefined, { ip });
		newDnsIp = '';
	}

	function addRoute() {
		const ip = newRouteIp.trim();
		const netmask = newRouteMask.trim();
		if (!ipOk(ip)) {
			newRouteErr = t('ocserv.err_ip');
			return;
		}
		if (!routeMaskOk(netmask)) {
			newRouteErr = t('ocserv.err_mask');
			return;
		}
		newRouteErr = '';
		uci.add('ocserv', 'routes', undefined, { ip, netmask });
		newRouteIp = '';
		newRouteMask = '255.255.255.0';
	}

	async function addUser() {
		const name = newUserName.trim();
		const group = newUserGroup.trim() || '*';
		const rawPw = newUserPassword;
		if (!usernameOk(name)) {
			newUserErr = t('ocserv.err_user');
			return;
		}
		if (!groupOk(group)) {
			newUserErr = t('ocserv.err_group');
			return;
		}
		if (!passwordInputOk(rawPw)) {
			newUserErr = t('ocserv.err_password');
			return;
		}
		newUserErr = '';
		userBusy = true;
		try {
			const password = isCryptHash(rawPw)
				? rawPw.trim()
				: (await api.hashPassword(name, rawPw)).hash;
			uci.add('ocserv', 'ocservusers', undefined, { name, group, password });
			newUserName = '';
			newUserGroup = '*';
			newUserPassword = '';
			toasts.success(t('ocserv.user_added', { name }));
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			userBusy = false;
		}
	}

	function removeSection(sid: string) {
		uci.remove('ocserv', sid);
	}

	async function disconnectSession(id: number) {
		busy = true;
		try {
			await api.disconnect(id);
			toasts.success(t('ocserv.disconnected', { id }));
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	async function copyCa() {
		if (!st?.ca_pem) return;
		try {
			await navigator.clipboard.writeText(st.ca_pem);
			toasts.success(t('ocserv.ca_copied'));
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		}
	}

	function downloadCa() {
		if (!st?.ca_pem) return;
		const blob = new Blob([st.ca_pem], { type: 'application/x-pem-file' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'ca.pem';
		a.click();
		URL.revokeObjectURL(url);
	}

	async function saveTemplate() {
		tmplBusy = true;
		try {
			await api.writeTemplate(tmplDraft);
			toasts.success(t('ocserv.template_saved'));
			await loadTemplate();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			tmplBusy = false;
		}
	}
</script>

<Section title={t('ocserv.nav')} description={t('ocserv.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('ocserv.read_only')}</p>{/if}
	{#if st && !st.installed}
		<p role="alert" class="text-warning">{t('ocserv.not_installed')}</p>
	{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="ocserv-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="ocserv-running"
				>{st.running ? t('ocserv.running') : t('ocserv.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="ocserv-boot"
				>{st.enabled ? t('ocserv.boot_on') : t('ocserv.boot_off')}</span
			>
			{#if st.occtl}
				<span class="badge badge-outline" data-testid="ocserv-sessions"
					>{t('ocserv.sessions_badge', { count: st.occtl.active_sessions })}</span
				>
			{/if}
		</div>
		{#if canRun}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="ocserv-{action}">{t(`ocserv.${action}`)}</button
					>
				{/each}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={refresh}
					data-testid="ocserv-refresh">{t('ocserv.refresh')}</button
				>
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('ocserv.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={[
		{ id: 'general', label: t('ocserv.tab_general') },
		{ id: 'users', label: t('ocserv.tab_users') },
		{ id: 'ca', label: t('ocserv.tab_ca') },
		{ id: 'template', label: t('ocserv.tab_template') },
	]}
>
	{#if tab === 'general' && loaded}
		<Section title={t('ocserv.tab_general')}>
			<div class="grid gap-4 md:grid-cols-2">
				<Toggle
					uci="ocserv.{cfgId}.enable"
					label={t('ocserv.enable_server')}
					default={false}
					testid="ocserv-enable-flag"
				/>
				<Select
					uci="ocserv.{cfgId}.auth"
					label={t('ocserv.auth')}
					options={authOptions}
					testid="ocserv-auth"
				/>
				<Select
					uci="ocserv.{cfgId}.zone"
					label={t('ocserv.zone')}
					options={zoneOptions}
					testid="ocserv-zone"
				/>
				<TextField
					uci="ocserv.{cfgId}.port"
					label={t('ocserv.port')}
					placeholder="4443"
					validate={portValidator}
					testid="ocserv-port"
				/>
				<Toggle
					uci="ocserv.{cfgId}.udp"
					label={t('ocserv.udp')}
					default={true}
					testid="ocserv-udp"
				/>
				<TextField
					uci="ocserv.{cfgId}.udp_port"
					label={t('ocserv.udp_port')}
					description={t('ocserv.udp_port_hint')}
					validate={optPortValidator}
					testid="ocserv-udp-port"
				/>
				<TextField
					uci="ocserv.{cfgId}.max_clients"
					label={t('ocserv.max_clients')}
					placeholder="8"
					validate={uintValidator}
					testid="ocserv-max-clients"
				/>
				<TextField
					uci="ocserv.{cfgId}.max_same"
					label={t('ocserv.max_same')}
					placeholder="2"
					validate={uintValidator}
					testid="ocserv-max-same"
				/>
				<TextField
					uci="ocserv.{cfgId}.dpd"
					label={t('ocserv.dpd')}
					placeholder="120"
					validate={uintValidator}
					testid="ocserv-dpd"
				/>
				<TextField
					uci="ocserv.{cfgId}.default_domain"
					label={t('ocserv.default_domain')}
					validate={domainValidator}
					testid="ocserv-default-domain"
				/>
				<TextField
					uci="ocserv.{cfgId}.ipaddr"
					label={t('ocserv.ipaddr')}
					placeholder="192.168.100.1"
					validate={ipv4Validator}
					testid="ocserv-ipaddr"
				/>
				<TextField
					uci="ocserv.{cfgId}.netmask"
					label={t('ocserv.netmask')}
					placeholder="255.255.255.0"
					validate={ipv4Validator}
					testid="ocserv-netmask"
				/>
				{#if st?.has_ipv6 || uci.get('ocserv', cfgId, 'ip6addr')}
					<TextField
						uci="ocserv.{cfgId}.ip6addr"
						label={t('ocserv.ip6addr')}
						placeholder="fd00:100::/64"
						validate={ipv6Validator}
						testid="ocserv-ip6addr"
					/>
				{/if}
				<TextField
					uci="ocserv.{cfgId}.server_cert"
					label={t('ocserv.server_cert')}
					placeholder="/etc/ocserv/server-cert.pem"
					validate={pathValidator}
					testid="ocserv-server-cert"
				/>
				<TextField
					uci="ocserv.{cfgId}.server_key"
					label={t('ocserv.server_key')}
					placeholder="/etc/ocserv/server-key.pem"
					validate={pathValidator}
					testid="ocserv-server-key"
				/>
			</div>
			<div class="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
				<Toggle
					uci="ocserv.{cfgId}.predictable_ips"
					label={t('ocserv.predictable_ips')}
					default={true}
				/>
				<Toggle
					uci="ocserv.{cfgId}.compression"
					label={t('ocserv.compression')}
					default={false}
				/>
				<Toggle
					uci="ocserv.{cfgId}.cisco_compat"
					label={t('ocserv.cisco_compat')}
					default={true}
				/>
				<Toggle
					uci="ocserv.{cfgId}.proxy_arp"
					label={t('ocserv.proxy_arp')}
					default={false}
				/>
				<Toggle
					uci="ocserv.{cfgId}.ping_leases"
					label={t('ocserv.ping_leases')}
					default={false}
				/>
				<Toggle
					uci="ocserv.{cfgId}.split_dns"
					label={t('ocserv.split_dns')}
					default={false}
				/>
			</div>
		</Section>

		<Section title={t('ocserv.dns_title')} description={t('ocserv.dns_hint')}>
			{#if dnsSections.length === 0}
				<p class="text-sm">{t('ocserv.dns_empty')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="ocserv-dns-table">
						<thead>
							<tr>
								<th>{t('ocserv.ip')}</th>
								{#if writable}<th class="w-24">{t('ocserv.col_actions')}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each dnsSections as sec (sec['.name'])}
								<tr>
									<td class="font-mono">{sec.ip ?? ''}</td>
									{#if writable}
										<td>
											<button
												type="button"
												class="btn btn-xs btn-error btn-outline"
												onclick={() => removeSection(sec['.name'])}
												data-testid="ocserv-dns-del-{sec.ip ??
													sec['.name']}">{t('ocserv.remove')}</button
											>
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
			{#if writable}
				<div class="mt-3 flex flex-wrap items-end gap-2">
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="ocserv-new-dns"
							>{t('ocserv.ip')}</label
						>
						<input
							id="ocserv-new-dns"
							class="input input-bordered input-sm font-mono"
							bind:value={newDnsIp}
							placeholder="1.1.1.1"
							data-testid="ocserv-dns-input"
						/>
					</div>
					<button
						type="button"
						class="btn btn-sm btn-primary"
						onclick={addDns}
						data-testid="ocserv-dns-add">{t('ocserv.dns_add')}</button
					>
				</div>
				{#if newDnsErr}<p role="alert" class="text-error mt-1 text-sm">{newDnsErr}</p>{/if}
			{/if}
		</Section>

		<Section title={t('ocserv.routes_title')} description={t('ocserv.routes_hint')}>
			{#if routeSections.length === 0}
				<p class="text-sm">{t('ocserv.routes_empty')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="ocserv-routes-table">
						<thead>
							<tr>
								<th>{t('ocserv.ip')}</th>
								<th>{t('ocserv.netmask_short')}</th>
								{#if writable}<th class="w-24">{t('ocserv.col_actions')}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each routeSections as sec (sec['.name'])}
								<tr>
									<td class="font-mono">{sec.ip ?? ''}</td>
									<td class="font-mono">{sec.netmask ?? ''}</td>
									{#if writable}
										<td>
											<button
												type="button"
												class="btn btn-xs btn-error btn-outline"
												onclick={() => removeSection(sec['.name'])}
												data-testid="ocserv-route-del-{sec.ip ??
													sec['.name']}">{t('ocserv.remove')}</button
											>
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
			{#if writable}
				<div class="mt-3 flex flex-wrap items-end gap-2">
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="ocserv-new-route-ip"
							>{t('ocserv.ip')}</label
						>
						<input
							id="ocserv-new-route-ip"
							class="input input-bordered input-sm font-mono"
							bind:value={newRouteIp}
							placeholder="10.0.0.0"
							data-testid="ocserv-route-ip"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="ocserv-new-route-mask"
							>{t('ocserv.netmask_short')}</label
						>
						<input
							id="ocserv-new-route-mask"
							class="input input-bordered input-sm font-mono"
							bind:value={newRouteMask}
							placeholder="255.255.255.0"
							data-testid="ocserv-route-mask"
						/>
					</div>
					<button
						type="button"
						class="btn btn-sm btn-primary"
						onclick={addRoute}
						data-testid="ocserv-route-add">{t('ocserv.routes_add')}</button
					>
				</div>
				{#if newRouteErr}<p role="alert" class="text-error mt-1 text-sm">
						{newRouteErr}
					</p>{/if}
			{/if}
		</Section>
	{:else if tab === 'users' && loaded}
		{#if authVal === 'plain' || userSections.length > 0}
			<Section title={t('ocserv.users_title')} description={t('ocserv.users_hint')}>
				{#if userSections.length === 0}
					<p class="text-sm">{t('ocserv.users_empty')}</p>
				{:else}
					<div class="overflow-x-auto">
						<table class="table table-sm" data-testid="ocserv-users-table">
							<thead>
								<tr>
									<th>{t('ocserv.username')}</th>
									<th>{t('ocserv.group')}</th>
									<th>{t('ocserv.password')}</th>
									{#if writable}<th class="w-24">{t('ocserv.col_actions')}</th
										>{/if}
								</tr>
							</thead>
							<tbody>
								{#each userSections as sec (sec['.name'])}
									<tr>
										<td class="font-mono">{sec.name ?? ''}</td>
										<td class="font-mono">{sec.group ?? '*'}</td>
										<td>
											{String(sec.password ?? '').length > 0
												? t('ocserv.password_set')
												: t('ocserv.password_unset')}
										</td>
										{#if writable}
											<td>
												<button
													type="button"
													class="btn btn-xs btn-error btn-outline"
													onclick={() => removeSection(sec['.name'])}
													data-testid="ocserv-user-del-{sec.name ??
														sec['.name']}">{t('ocserv.remove')}</button
												>
											</td>
										{/if}
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
				{#if writable && canRun}
					<div class="mt-3 flex flex-wrap items-end gap-2">
						<div class="flex flex-col gap-1">
							<label class="text-sm font-medium" for="ocserv-new-user"
								>{t('ocserv.username')}</label
							>
							<input
								id="ocserv-new-user"
								class="input input-bordered input-sm font-mono"
								bind:value={newUserName}
								placeholder="alice"
								data-testid="ocserv-user-name"
							/>
						</div>
						<div class="flex flex-col gap-1">
							<label class="text-sm font-medium" for="ocserv-new-group"
								>{t('ocserv.group')}</label
							>
							<input
								id="ocserv-new-group"
								class="input input-bordered input-sm w-28 font-mono"
								bind:value={newUserGroup}
								placeholder="*"
								data-testid="ocserv-user-group"
							/>
						</div>
						<div class="flex flex-col gap-1">
							<label class="text-sm font-medium" for="ocserv-new-pw"
								>{t('ocserv.password')}</label
							>
							<input
								id="ocserv-new-pw"
								type="password"
								class="input input-bordered input-sm"
								bind:value={newUserPassword}
								data-testid="ocserv-user-password"
							/>
						</div>
						<button
							type="button"
							class="btn btn-sm btn-primary"
							disabled={userBusy}
							onclick={addUser}
							data-testid="ocserv-user-add">{t('ocserv.user_add')}</button
						>
					</div>
					{#if newUserErr}<p role="alert" class="text-error mt-1 text-sm">
							{newUserErr}
						</p>{/if}
				{/if}
			</Section>
		{/if}

		<Section title={t('ocserv.active_title')}>
			{#if !st || st.users.length === 0}
				<p class="text-sm" data-testid="ocserv-active-empty">{t('ocserv.active_empty')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="ocserv-active-table">
						<thead>
							<tr>
								<th>{t('ocserv.col_id')}</th>
								<th>{t('ocserv.username')}</th>
								<th>{t('ocserv.group')}</th>
								<th>{t('ocserv.col_vpn_ip')}</th>
								<th>{t('ocserv.col_remote_ip')}</th>
								<th>{t('ocserv.col_device')}</th>
								<th>{t('ocserv.col_connected')}</th>
								<th>{t('ocserv.col_cipher')}</th>
								<th>{t('ocserv.col_status')}</th>
								<th>{t('ocserv.col_traffic')}</th>
								{#if canRun}<th>{t('ocserv.col_actions')}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each st.users as u (u.id)}
								<tr>
									<td class="font-mono">{u.id}</td>
									<td class="font-mono">{u.username}</td>
									<td class="font-mono">{u.group}</td>
									<td class="font-mono"
										>{[u.vpn_ipv4, u.vpn_ipv6].filter(Boolean).join(' / ')}</td
									>
									<td class="font-mono">{u.remote_ip}</td>
									<td class="font-mono">{u.device}</td>
									<td>{u.connected_at}</td>
									<td class="font-mono text-xs">{u.cipher}</td>
									<td>{u.status}</td>
									<td class="font-mono text-xs">{u.rx} / {u.tx}</td>
									{#if canRun}
										<td>
											<button
												type="button"
												class="btn btn-xs btn-error btn-outline"
												disabled={working}
												onclick={() => disconnectSession(u.id)}
												data-testid="ocserv-disconnect-{u.id}"
												>{t('ocserv.disconnect')}</button
											>
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>
	{:else if tab === 'ca'}
		<Section title={t('ocserv.ca_title')} description={t('ocserv.ca_hint')}>
			{#if st?.ca_pem}
				<div class="mb-2 flex flex-wrap gap-2">
					<button
						type="button"
						class="btn btn-sm"
						onclick={copyCa}
						data-testid="ocserv-ca-copy">{t('ocserv.ca_copy')}</button
					>
					<button
						type="button"
						class="btn btn-sm"
						onclick={downloadCa}
						data-testid="ocserv-ca-dl">{t('ocserv.ca_download')}</button
					>
				</div>
				<textarea
					class="textarea textarea-bordered h-64 w-full font-mono text-xs"
					readonly
					value={st.ca_pem}
					aria-label={t('ocserv.ca_title')}
					data-testid="ocserv-ca-pem"></textarea>
			{:else}
				<p class="text-sm">{t('ocserv.ca_empty')}</p>
			{/if}
		</Section>
	{:else if tab === 'template'}
		<Section title={t('ocserv.template_title')} description={t('ocserv.template_hint')}>
			{#if tmplError}<p role="alert" class="text-error mb-2 text-sm">{tmplError}</p>{/if}
			{#if tmpl?.truncated}
				<p role="alert" class="text-warning mb-2 text-sm">
					{t('ocserv.template_truncated')}
				</p>
			{/if}
			<textarea
				class="textarea textarea-bordered h-80 w-full font-mono text-xs"
				bind:value={tmplDraft}
				readonly={!canRun}
				aria-label={t('ocserv.template_title')}
				data-testid="ocserv-template-editor"></textarea>
			{#if canRun}
				<div class="mt-3">
					<button
						type="button"
						class="btn btn-sm btn-primary"
						disabled={tmplBusy || !tmplLoaded}
						onclick={saveTemplate}
						data-testid="ocserv-template-save">{t('ocserv.template_save')}</button
					>
				</div>
			{/if}
		</Section>
	{/if}
</Tabs>
