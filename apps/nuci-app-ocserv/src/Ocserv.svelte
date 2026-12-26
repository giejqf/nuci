<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → OpenConnect VPN (ocserv): service state, server settings (uci
	ocserv), accounts and active sessions, the CA certificate for clients and the
	configuration template. The init script has no apply trigger: the page asks
	for a reload.
-->
<script lang="ts">
	import { Copy, Download, Pencil, Plus, Trash2, Unplug } from '@lucide/svelte';
	import type { HostContext, UciSection } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Fields,
		Form,
		formatBytes,
		formatDateTime,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Tabs,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
		type Validator,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { ocservApi, type ActiveUser, type Status, type TemplateResult } from './api';
	import * as v from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(ocservApi(host));
	const { all, required, integer, port, ipaddr, ipv4, cidr6, hostname } = validators;

	const writable = $derived(host.uci.canWrite('ocserv'));
	const canControl = $derived(host.hasAccess('nuci-app-ocserv', 'write'));
	const loaded = $derived(uci.isLoaded('ocserv'));
	const hasConfig = $derived(loaded && !!uci.getSection('ocserv', 'config'));
	const get = (section: string, option: string) =>
		String(uci.get('ocserv', section, option) ?? '');

	let tab = $state('server');
	let st = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	const working = $derived(busy || uci.busy || !!st?.job.running);

	const message = (e: unknown) => String((e as Error)?.message ?? e);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('ocserv').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	/** Run something on the router, then show the new state. */
	async function act(task: () => Promise<unknown>, success?: string) {
		busy = true;
		try {
			await task();
			if (success) toasts.success(success);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	// Stopping, restarting and disconnecting end VPN connections: ask first.
	let question = $state<{ title: string; text: string; go: () => void } | null>(null);

	function run(action: ServiceAction) {
		const go = () => void act(() => api.service(action));
		const sessions = st?.users.length ?? 0;
		if (!sessions || !['stop', 'restart'].includes(action)) return go();
		question = {
			title: t(action === 'stop' ? 'ui.service.stop' : 'ui.service.restart'),
			text: t('ocserv.confirm_sessions', { count: sessions }),
			go,
		};
	}

	const vpnAddresses = (u: ActiveUser) => [u.vpn_ipv4, u.vpn_ipv6].filter(Boolean).join(' ');

	function disconnect(user: ActiveUser) {
		question = {
			title: t('ocserv.disconnect'),
			text: t('ocserv.confirm_disconnect', { name: user.username }),
			go: () =>
				void act(
					() => api.disconnect(user.id),
					t('ocserv.disconnected', { name: user.username }),
				),
		};
	}

	// Accounts: the password is hashed on the router before it is staged.
	const accounts = $derived(
		// The stock configuration ships an empty entry.
		loaded ? uci.sections('ocserv', 'ocservusers').filter((s) => s.name || s.password) : [],
	);
	let account = $state<{
		id: string | null;
		name: string;
		group: string;
		password: string;
	} | null>(null);
	let accountOpen = $state(false);
	let accountForm = $state<{ reveal(): boolean }>();
	let hashing = $state(false);

	const freeName: Validator = (name) =>
		accounts.some((s) => s['.name'] !== account?.id && s.name === name)
			? 'ocserv.err_user_taken'
			: null;
	const passwordRule = $derived(
		// An existing password stays when the field is left empty.
		account?.id && get(account.id, 'password') ? v.password : all(required, v.password),
	);

	function editAccount(section?: UciSection) {
		const group = String(section?.group ?? '');
		account = {
			id: section?.['.name'] ?? null,
			name: String(section?.name ?? ''),
			group: group === '*' ? '' : group,
			password: '',
		};
		accountOpen = true;
	}

	async function saveAccount() {
		if (!account || !accountForm?.reveal()) return;
		const { id, name, password } = account;
		const values: Record<string, string> = { name, group: account.group || '*' };
		hashing = true;
		try {
			if (password)
				values.password = v.isCryptHash(password)
					? password.trim()
					: (await api.hashPassword(name, password)).hash;
			if (id)
				for (const [option, value] of Object.entries(values))
					uci.set('ocserv', id, option, value);
			else uci.add('ocserv', 'ocservusers', undefined, values);
			accountOpen = false;
		} catch (e) {
			toasts.error(message(e));
		} finally {
			hashing = false;
		}
	}

	// The CA certificate clients need. Browsers offer the clipboard over HTTPS only.
	const canCopy = !!globalThis.navigator?.clipboard;

	async function copyCa() {
		try {
			await navigator.clipboard.writeText(st?.ca_pem ?? '');
			toasts.success(t('ocserv.ca_copied'));
		} catch (e) {
			toasts.error(message(e));
		}
	}

	function downloadCa() {
		const url = URL.createObjectURL(
			new Blob([st?.ca_pem ?? ''], { type: 'application/x-pem-file' }),
		);
		const a = document.createElement('a');
		a.href = url;
		a.download = 'ca.pem';
		a.click();
		URL.revokeObjectURL(url);
	}

	// The template is a file of its own: saved directly, not staged.
	let template = $state<TemplateResult | null>(null);
	let templateDraft = $state('');
	let templateBusy = $state(false);
	let templateError = $state('');

	async function loadTemplate() {
		templateBusy = true;
		try {
			template = await api.template();
			templateDraft = template.content;
			templateError = '';
		} catch (e) {
			templateError = message(e);
		} finally {
			templateBusy = false;
		}
	}

	async function saveTemplate() {
		templateBusy = true;
		try {
			await api.writeTemplate(templateDraft);
			toasts.success(t('ocserv.template_saved'));
			await loadTemplate();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			templateBusy = false;
		}
	}

	$effect(() => {
		if (tab === 'template' && !template && !templateBusy && !templateError) void loadTemplate();
	});
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('ocserv.help')}>
	{#if st}
		<ServiceControls
			testid="ocserv"
			running={st.running}
			enabled={st.enabled}
			installed={st.installed}
			reload
			{canControl}
			busy={working}
			rc={st.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if st?.occtl}
					<Badge testid="ocserv-sessions"
						>{t('ocserv.sessions_badge', { count: st.occtl.active_sessions })}</Badge
					>
				{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={[
		{ id: 'server', label: t('ocserv.tab_server') },
		{ id: 'network', label: t('ocserv.tab_network') },
		{ id: 'users', label: t('ocserv.tab_users') },
		{ id: 'ca', label: t('ocserv.tab_ca') },
		{ id: 'template', label: t('ocserv.tab_template') },
	]}
>
	{#snippet children(active)}
		{#if active === 'server'}
			{#if hasConfig}{@render server()}{/if}
		{:else if active === 'network'}
			{#if hasConfig}{@render addresses()}{/if}
			{#if loaded}{@render lists()}{/if}
		{:else if active === 'users'}
			{#if loaded}{@render users()}{/if}
			{@render sessions()}
		{:else if active === 'ca'}
			<Section title={t('ocserv.ca_title')} description={t('ocserv.ca_hint')}>
				{#if st}
					<Output
						text={st.ca_pem}
						wrap={false}
						label={t('ocserv.ca_title')}
						empty={t('ocserv.ca_empty')}
						testid="ocserv-ca-pem"
					/>
					{#if st.ca_pem}
						<div class="flex flex-wrap gap-2">
							<Button icon={Download} onclick={downloadCa} testid="ocserv-ca-dl"
								>{t('ocserv.ca_download')}</Button
							>
							{#if canCopy}
								<Button kind="ghost" icon={Copy} onclick={copyCa}
									>{t('ocserv.ca_copy')}</Button
								>
							{/if}
						</div>
					{/if}
				{/if}
			</Section>
		{:else}
			<Section title={t('ocserv.template_title')} description={t('ocserv.template_hint')}>
				{#if templateError}<Alert kind="error">{templateError}</Alert>{/if}
				{#if template?.truncated}
					<Alert kind="warning">{t('ocserv.template_truncated')}</Alert>
				{/if}
				{#if template}
					<TextArea
						label={template.path}
						bind:value={templateDraft}
						rows={24}
						wrap={false}
						readonly={!canControl || template.truncated}
						testid="ocserv-template-editor"
					/>
					{#if canControl && !template.truncated}
						<div class="flex flex-wrap gap-2">
							<Button
								kind="primary"
								busy={templateBusy}
								disabled={!templateDraft.trim() ||
									templateDraft === template.content}
								onclick={saveTemplate}
								testid="ocserv-template-save">{t('ocserv.template_save')}</Button
							>
							<Button
								kind="ghost"
								disabled={templateBusy || templateDraft === template.content}
								onclick={() => (templateDraft = template?.content ?? '')}
								>{t('ocserv.template_discard')}</Button
							>
						</div>
					{/if}
				{:else if templateBusy}
					<Loading />
				{/if}
			</Section>
		{/if}
	{/snippet}
</Tabs>

{#snippet server()}
	<Section title={t('ocserv.server_title')} description={t('ocserv.server_help')}>
		{#if !['', 'plain'].includes(get('config', 'auth'))}
			<Alert kind="warning">{t('ocserv.auth_unsupported')}</Alert>
			<Fields>
				<Select
					label={t('ocserv.auth')}
					uci="ocserv.config.auth"
					options={[{ value: 'plain', label: t('ocserv.auth_plain') }]}
				/>
			</Fields>
		{/if}
		<Fields>
			<TextField
				label={t('ocserv.port')}
				uci="ocserv.config.port"
				validate={port}
				placeholder="4443"
				testid="ocserv-port"
			/>
			<TextField
				label={t('ocserv.udp_port')}
				uci="ocserv.config.udp_port"
				validate={port}
				description={t('ocserv.udp_port_hint')}
				testid="ocserv-udp-port"
			/>
			<TextField
				label={t('ocserv.server_cert')}
				uci="ocserv.config.server_cert"
				validate={v.path}
				placeholder="/etc/ocserv/server-cert.pem"
			/>
			<TextField
				label={t('ocserv.server_key')}
				uci="ocserv.config.server_key"
				validate={v.path}
				placeholder="/etc/ocserv/server-key.pem"
			/>
			<Toggle
				label={t('ocserv.udp')}
				uci="ocserv.config.udp"
				default={true}
				description={t('ocserv.udp_help')}
			/>
		</Fields>
	</Section>
	<Section title={t('ocserv.clients_title')}>
		<Fields>
			<TextField
				label={t('ocserv.max_clients')}
				uci="ocserv.config.max_clients"
				validate={integer(0, 65535)}
				placeholder="8"
				description={t('ocserv.zero_unlimited')}
				testid="ocserv-max-clients"
			/>
			<TextField
				label={t('ocserv.max_same')}
				uci="ocserv.config.max_same"
				validate={integer(0, 65535)}
				placeholder="2"
				description={t('ocserv.zero_unlimited')}
			/>
			<TextField
				label={t('ocserv.dpd')}
				uci="ocserv.config.dpd"
				validate={integer(0, 86400)}
				placeholder="120"
				description={t('ocserv.dpd_help')}
				testid="ocserv-dpd"
			/>
			<Toggle
				label={t('ocserv.cisco_compat')}
				uci="ocserv.config.cisco_compat"
				default={true}
				description={t('ocserv.cisco_compat_help')}
			/>
			<Toggle
				label={t('ocserv.compression')}
				uci="ocserv.config.compression"
				description={t('ocserv.compression_help')}
			/>
		</Fields>
	</Section>
{/snippet}

{#snippet addresses()}
	<Section title={t('ocserv.addresses_title')} description={t('ocserv.addresses_help')}>
		<Fields>
			<TextField
				label={t('ocserv.ipaddr')}
				uci="ocserv.config.ipaddr"
				validate={ipv4}
				placeholder="192.168.100.0"
				testid="ocserv-ipaddr"
			/>
			<TextField
				label={t('ocserv.netmask')}
				uci="ocserv.config.netmask"
				validate={v.netmask}
				placeholder="255.255.255.0"
				testid="ocserv-netmask"
			/>
			{#if st?.has_ipv6 || get('config', 'ip6addr')}
				<TextField
					label={t('ocserv.ip6addr')}
					uci="ocserv.config.ip6addr"
					validate={cidr6}
					placeholder="fd00:100::/64"
				/>
			{/if}
			<Toggle
				label={t('ocserv.predictable_ips')}
				uci="ocserv.config.predictable_ips"
				default={true}
				description={t('ocserv.predictable_ips_help')}
			/>
			<Toggle
				label={t('ocserv.proxy_arp')}
				uci="ocserv.config.proxy_arp"
				description={t('ocserv.proxy_arp_help')}
			/>
			<!-- The init script always turns this on together with proxy ARP. -->
			{#if !v.isOn(get('config', 'proxy_arp'))}
				<Toggle
					label={t('ocserv.ping_leases')}
					uci="ocserv.config.ping_leases"
					description={t('ocserv.ping_leases_help')}
				/>
			{/if}
		</Fields>
	</Section>
{/snippet}

{#snippet lists()}
	<Section title={t('ocserv.dns_title')} description={t('ocserv.dns_hint')}>
		{#if hasConfig}
			<Fields>
				<TextField
					label={t('ocserv.default_domain')}
					uci="ocserv.config.default_domain"
					validate={hostname}
					placeholder="lan"
				/>
				<Toggle
					label={t('ocserv.split_dns')}
					uci="ocserv.config.split_dns"
					description={t('ocserv.split_dns_help')}
				/>
			</Fields>
		{/if}
		<SectionList
			config="ocserv"
			type="dns"
			testid="ocserv-dns"
			columns={[{ option: 'ip', label: t('ocserv.dns_server'), mono: true }]}
			addLabel={t('ocserv.dns_add')}
			editTitle={t('ocserv.dns_server')}
			empty={t('ocserv.dns_empty')}
			editor={dns}
		/>
	</Section>
	<Section title={t('ocserv.routes_title')} description={t('ocserv.routes_hint')}>
		<SectionList
			config="ocserv"
			type="routes"
			testid="ocserv-routes"
			columns={[
				{ option: 'ip', label: t('ocserv.route_network'), mono: true },
				{ option: 'netmask', label: t('ocserv.route_mask'), mono: true },
			]}
			defaults={{ netmask: '255.255.255.0' }}
			addLabel={t('ocserv.routes_add')}
			editTitle={t('ocserv.route')}
			empty={t('ocserv.routes_empty')}
			editor={route}
		/>
	</Section>
{/snippet}

{#snippet dns(id: string)}
	<TextField
		label={t('ocserv.dns_server')}
		uci="ocserv.{id}.ip"
		validate={all(required, ipaddr)}
		placeholder="192.168.1.1"
		testid="ocserv-dns-ip"
	/>
{/snippet}

{#snippet route(id: string)}
	<Fields>
		<TextField
			label={t('ocserv.route_network')}
			uci="ocserv.{id}.ip"
			validate={all(required, ipaddr)}
			placeholder="192.168.1.0"
			testid="ocserv-route-ip"
		/>
		<TextField
			label={t('ocserv.route_mask')}
			uci="ocserv.{id}.netmask"
			validate={all(required, v.routeMask(get(id, 'ip')))}
			placeholder="255.255.255.0"
			testid="ocserv-route-mask"
		/>
	</Fields>
{/snippet}

{#snippet users()}
	<Section title={t('ocserv.users_title')} description={t('ocserv.users_hint')}>
		<DataTable
			testid="ocserv-users"
			rows={accounts}
			rowKey={(s) => s['.name']}
			columns={[
				{ key: 'name', label: t('ocserv.username') },
				{ key: 'group', label: t('ocserv.group') },
				{ key: 'password', label: t('ocserv.password') },
				{ key: 'actions', label: '', align: 'right' },
			]}
			empty={t('ocserv.users_empty')}
			cell={accountCell}
		/>
		{#if writable && canControl}
			<div>
				<Button icon={Plus} onclick={() => editAccount()} testid="ocserv-users-add"
					>{t('ocserv.user_add')}</Button
				>
			</div>
		{/if}
	</Section>
{/snippet}

{#snippet accountCell(s: UciSection, column: { key: string })}
	{#if column.key === 'name'}
		{s.name}
	{:else if column.key === 'group'}
		{s.group && s.group !== '*' ? s.group : '—'}
	{:else if column.key === 'password'}
		{t(s.password ? 'ocserv.password_set' : 'ocserv.password_unset')}
	{:else if writable && canControl}
		<Button
			kind="ghost"
			size="xs"
			icon={Pencil}
			label={t('ui.edit_entry', { name: String(s.name ?? '') })}
			onclick={() => editAccount(s)}
		/>
		<Button
			kind="ghost-danger"
			size="xs"
			icon={Trash2}
			label={t('ui.delete_entry', { name: String(s.name ?? '') })}
			onclick={() => uci.remove('ocserv', s['.name'])}
		/>
	{/if}
{/snippet}

{#snippet sessions()}
	<Section title={t('ocserv.active_title')}>
		{#if st}
			<DataTable
				testid="ocserv-active"
				rows={st.users}
				rowKey={(u) => u.id}
				columns={[
					{ key: 'username', label: t('ocserv.username') },
					{ key: 'vpn', label: t('ocserv.col_vpn_ip'), value: vpnAddresses, mono: true },
					{ key: 'remote_ip', label: t('ocserv.col_remote_ip'), mono: true },
					{ key: 'since', label: t('ocserv.col_connected') },
					{ key: 'cipher', label: t('ocserv.col_cipher') },
					{ key: 'traffic', label: t('ocserv.col_traffic') },
					{ key: 'actions', label: '', align: 'right' },
				]}
				empty={t('ocserv.active_empty')}
				cell={sessionCell}
			/>
		{:else if !error}
			<Loading />
		{/if}
	</Section>
{/snippet}

{#snippet sessionCell(u: ActiveUser, column: { key: string })}
	{#if column.key === 'username'}
		{u.username}
	{:else if column.key === 'vpn'}
		{vpnAddresses(u) || '—'}
	{:else if column.key === 'remote_ip'}
		{u.remote_ip || '—'}
	{:else if column.key === 'since'}
		{u.connected_at ? formatDateTime(u.connected_at) : u.status}
	{:else if column.key === 'cipher'}
		{v.shortCipher(u.cipher) || '—'}
	{:else if column.key === 'traffic'}
		<span class="whitespace-nowrap">{formatBytes(u.rx_bytes)} / {formatBytes(u.tx_bytes)}</span>
	{:else if canControl}
		<Button
			kind="ghost-danger"
			size="xs"
			icon={Unplug}
			label={t('ocserv.disconnect_name', { name: u.username })}
			disabled={working}
			onclick={() => disconnect(u)}
			testid="ocserv-disconnect-{u.id}"
		/>
	{/if}
{/snippet}

<Modal
	bind:open={accountOpen}
	title={t(account?.id ? 'ocserv.user_edit' : 'ocserv.user_add')}
	locked={hashing}
	testid="ocserv-users-editor"
>
	{#if accountOpen && account}
		<Form bind:this={accountForm}>
			<Fields>
				<TextField
					label={t('ocserv.username')}
					bind:value={account.name}
					validate={all(required, v.username, freeName)}
					autocomplete="off"
					testid="ocserv-user-name"
				/>
				<TextField
					label={t('ocserv.group')}
					bind:value={account.group}
					validate={v.group}
					description={t('ocserv.group_help')}
					testid="ocserv-user-group"
				/>
				<TextField
					label={t('ocserv.password')}
					bind:value={account.password}
					type="password"
					autocomplete="new-password"
					validate={passwordRule}
					description={account.id ? t('ocserv.password_keep') : undefined}
					testid="ocserv-user-password"
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" disabled={hashing} onclick={() => (accountOpen = false)}
			>{t('ui.cancel')}</Button
		>
		<Button kind="primary" busy={hashing} onclick={saveAccount} testid="ocserv-users-done"
			>{t('ui.done')}</Button
		>
	{/snippet}
</Modal>

<Modal
	open={!!question}
	title={question?.title ?? ''}
	onclose={() => (question = null)}
	testid="ocserv-confirm"
>
	<p>{question?.text}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (question = null)}>{t('ui.cancel')}</Button>
		<Button
			kind="danger"
			onclick={() => {
				question?.go();
				question = null;
			}}
			testid="ocserv-confirm-yes">{question?.title}</Button
		>
	{/snippet}
</Modal>
