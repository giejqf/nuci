<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → xfrpc: service state, the server connection and the proxies (uci
	xfrpc), and the generated configuration. A proxy is a section whose type is
	the proxy's type and whose name is the proxy's name, so entries of all types
	share one table and a dialog with its own values.
-->
<script lang="ts">
	import { Pencil, Plus, Trash2 } from '@lucide/svelte';
	import type { HostContext, UciSection } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Fields,
		Form,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		Select,
		ServiceControls,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
		type Validator,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { getStatus, runService, type XfrpcStatus } from './api';
	import * as x from './xfrpc';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const { all, required, port } = validators;

	let activeTab = $state('settings');
	let status = $state<XfrpcStatus | null>(null);
	let busy = $state(false);
	let error = $state('');

	const writable = $derived(host.uci.canWrite('xfrpc'));
	const loaded = $derived(uci.isLoaded('xfrpc'));
	const proxies = $derived(
		loaded ? uci.sections('xfrpc').filter((s) => x.isProxyType(s['.type'])) : [],
	);
	/** The init script does not start xfrpc without this option. */
	const switchedOff = $derived(
		loaded && !x.isOn(uci.getBase('xfrpc', 'common', 'enabled'), false),
	);

	async function refresh() {
		try {
			status = await getStatus(host);
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('xfrpc').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await runService(host, action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	// The proxy dialog
	let open = $state(false);
	let form = $state<{ reveal(): boolean }>();
	let editing = $state<string | null>(null);
	let name = $state('');
	let type = $state<x.ProxyType>('tcp');
	let draft = $state<Record<x.ProxyOption, string>>(x.emptyProxy());

	const has = $derived((option: x.ProxyOption) => x.OPTIONS[type].includes(option));
	const free: Validator = (v) => (uci.getSection('xfrpc', v) ? 'validate.name_taken' : null);
	/** The server tells web proxies apart by their domain. */
	const needsDomain: Validator = (v) =>
		v || draft.subdomain ? null : 'app.xfrpc.domain_required';

	function edit(section?: UciSection) {
		editing = section?.['.name'] ?? null;
		name = editing ?? '';
		type = section ? (section['.type'] as x.ProxyType) : 'tcp';
		draft = section ? x.proxyValues(section) : { ...x.emptyProxy(), local_ip: '127.0.0.1' };
		open = true;
	}

	function done() {
		if (!form?.reveal()) return;
		const values = Object.fromEntries(
			x.OPTIONS[type].map((option) => [option, draft[option].trim()]),
		);
		if (editing) {
			for (const [option, value] of Object.entries(values))
				if (value !== (uci.get('xfrpc', editing, option) ?? ''))
					uci.set('xfrpc', editing, option, value || null);
		} else
			uci.add(
				'xfrpc',
				type,
				name,
				Object.fromEntries(Object.entries(values).filter(([, value]) => value !== '')),
			);
		open = false;
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.xfrpc.subtitle')}>
	{#if status}
		<ServiceControls
			testid="xfrpc"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-xfrpc', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={switchedOff}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#each status?.instances ?? [] as inst (inst.name)}
					{#if inst.pid}<Badge mono>{t('app.xfrpc.pid', { pid: inst.pid })}</Badge>{/if}
				{/each}
			{/snippet}
		</ServiceControls>
		{#if switchedOff}
			<Alert testid="xfrpc-switched-off">{t('app.xfrpc.switched_off')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	tabs={[
		{ id: 'settings', label: t('app.xfrpc.tab_settings') },
		{ id: 'generated', label: t('app.xfrpc.tab_generated') },
	]}
	bind:active={activeTab}
>
	{#snippet children(tab)}
		{#if tab === 'generated'}
			<Section
				title={t('app.xfrpc.generated_title')}
				description={t('app.xfrpc.generated_help')}
			>
				<Output
					text={status?.generated_ini ?? ''}
					label={t('app.xfrpc.generated_title')}
					empty={t('app.xfrpc.no_generated')}
					testid="xfrpc-generated-ini"
				/>
			</Section>
		{:else if loaded}
			{#if uci.getSection('xfrpc', 'common')}
				{@render server()}
			{/if}
			<Section title={t('app.xfrpc.proxies')} description={t('app.xfrpc.proxies_help')}>
				<DataTable
					testid="xfrpc-proxies"
					rows={proxies}
					rowKey={(p) => p['.name']}
					columns={[
						{ key: 'name', label: t('app.xfrpc.name'), value: (p) => p['.name'] },
						{ key: 'type', label: t('app.xfrpc.type') },
						{
							key: 'local',
							label: t('app.xfrpc.local'),
							value: x.localEnd,
							mono: true,
						},
						{
							key: 'remote',
							label: t('app.xfrpc.remote'),
							value: x.remoteEnd,
							mono: true,
						},
						{ key: 'enabled', label: t('app.xfrpc.proxy_enabled') },
						{ key: 'actions', label: '', align: 'right' },
					]}
					empty={t('app.xfrpc.no_proxies')}
					{cell}
				/>
				{#if writable}
					<div>
						<Button icon={Plus} onclick={() => edit()} testid="xfrpc-proxies-add"
							>{t('app.xfrpc.add_proxy')}</Button
						>
					</div>
				{/if}
			</Section>
		{/if}
	{/snippet}
</Tabs>

{#snippet cell(p: UciSection, column: { key: string })}
	{#if column.key === 'name'}
		{p['.name']}
	{:else if column.key === 'type'}
		{x.TYPE_LABELS[p['.type'] as x.ProxyType]}
	{:else if column.key === 'local'}
		{x.localEnd(p)}
	{:else if column.key === 'remote'}
		{x.remoteEnd(p)}
	{:else if column.key === 'enabled'}
		{t(x.isOn(p.enabled) ? 'app.xfrpc.yes' : 'app.xfrpc.no')}
	{:else if writable}
		<Button
			kind="ghost"
			size="xs"
			icon={Pencil}
			label={t('ui.edit_entry', { name: p['.name'] })}
			onclick={() => edit(p)}
		/>
		<Button
			kind="ghost-danger"
			size="xs"
			icon={Trash2}
			label={t('ui.delete_entry', { name: p['.name'] })}
			onclick={() => uci.remove('xfrpc', p['.name'])}
		/>
	{/if}
{/snippet}

{#snippet server()}
	<Section title={t('app.xfrpc.server')}>
		<Fields>
			<Toggle
				label={t('app.xfrpc.enabled')}
				uci="xfrpc.common.enabled"
				description={t('app.xfrpc.enabled_help')}
				testid="xfrpc-enabled"
			/>
			<Select
				label={t('app.xfrpc.loglevel')}
				uci="xfrpc.common.loglevel"
				options={x.LOG_LEVELS.map((level, i) => ({
					value: String(i),
					label: t(`log.levels.${level}`),
				}))}
				default="0"
				description={t('app.xfrpc.loglevel_help')}
			/>
			<TextField
				label={t('app.xfrpc.server_addr')}
				uci="xfrpc.common.server_addr"
				validate={all(required, x.host)}
				testid="xfrpc-server-addr"
			/>
			<TextField
				label={t('app.xfrpc.server_port')}
				uci="xfrpc.common.server_port"
				validate={all(required, port)}
				placeholder="7000"
				testid="xfrpc-server-port"
			/>
			<TextField
				label={t('app.xfrpc.token')}
				uci="xfrpc.common.token"
				type="password"
				autocomplete="new-password"
				description={t('app.xfrpc.token_help')}
				testid="xfrpc-token"
			/>
		</Fields>
	</Section>
{/snippet}

<Modal
	bind:open
	title={editing ? t('ui.edit_entry', { name: editing }) : t('app.xfrpc.add_proxy')}
	testid="xfrpc-proxies-editor"
>
	{#if open}
		<Form bind:this={form}>
			<Fields>
				{#if !editing}
					<TextField
						label={t('app.xfrpc.name')}
						bind:value={name}
						validate={all(required, x.proxyName, free)}
						description={t('app.xfrpc.name_help')}
						testid="xfrpc-proxies-name"
					/>
					<Select
						label={t('app.xfrpc.type')}
						bind:value={type}
						options={x.PROXY_TYPES.map((v) => ({ value: v, label: x.TYPE_LABELS[v] }))}
						testid="xfrpc-proxies-type"
					/>
				{/if}
				{#if has('local_ip')}
					<TextField
						label={t('app.xfrpc.local_ip')}
						bind:value={draft.local_ip}
						validate={all(required, x.host)}
					/>
				{/if}
				{#if has('local_port')}
					<TextField
						label={t('app.xfrpc.local_port')}
						bind:value={draft.local_port}
						validate={all(required, port)}
						testid="xfrpc-proxies-local-port"
					/>
				{/if}
				{#if has('remote_port')}
					<TextField
						label={t('app.xfrpc.remote_port')}
						bind:value={draft.remote_port}
						validate={all(required, port)}
						description={t('app.xfrpc.remote_port_help')}
						testid="xfrpc-proxies-remote-port"
					/>
				{/if}
				{#if has('custom_domains')}
					<TextField
						label={t('app.xfrpc.custom_domains')}
						bind:value={draft.custom_domains}
						validate={all(needsDomain, x.domainList)}
						description={t('app.xfrpc.custom_domains_help')}
					/>
					<TextField
						label={t('app.xfrpc.subdomain')}
						bind:value={draft.subdomain}
						validate={x.subdomain}
						description={t('app.xfrpc.subdomain_help')}
					/>
				{/if}
				{#if has('service_type')}
					<Select
						label={t('app.xfrpc.service_type')}
						bind:value={draft.service_type}
						options={[
							{ value: '', label: t('app.xfrpc.service_other') },
							{ value: 'ssh', label: 'SSH' },
							{ value: 'telnet', label: 'Telnet' },
							{ value: 'rdp', label: 'RDP' },
							{ value: 'mstsc', label: 'RDP (mstsc)' },
							{ value: 'vnc', label: 'VNC' },
						]}
					/>
				{/if}
				{#if has('start_time')}
					<TextField
						label={t('app.xfrpc.start_time')}
						bind:value={draft.start_time}
						validate={x.hour}
						placeholder="8"
						description={t('app.xfrpc.start_time_help')}
						testid="xfrpc-proxies-start-time"
					/>
					<TextField
						label={t('app.xfrpc.end_time')}
						bind:value={draft.end_time}
						validate={x.hour}
						placeholder="22"
					/>
				{/if}
				<Toggle
					label={t('app.xfrpc.proxy_enabled')}
					checked={x.isOn(draft.enabled || undefined)}
					onchange={(on) => (draft.enabled = on ? '1' : '0')}
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (open = false)}>{t('ui.cancel')}</Button>
		<Button kind="primary" onclick={done} testid="xfrpc-proxies-done">{t('ui.done')}</Button>
	{/snippet}
</Modal>
