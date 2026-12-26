<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → CoovaChilli: the native service, its hotspot instances (uci
	"chilli", staged in the host) and the guests of one running instance.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Badge,
		Button,
		DataTable,
		formatDuration,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { coovachilliApi, type Client, type Status } from './api';
	import InstanceEditor from './InstanceEditor.svelte';
	import { fields, instanceName, invalid, type Values } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(coovachilliApi(host));

	let status = $state<Status | null>(null);
	let selected = $state('');
	let error = $state('');
	let busy = $state(false);

	const text = (e: unknown) => String((e as Error)?.message ?? e);
	const loaded = $derived(uci.isLoaded('chilli'));
	const canEdit = $derived(host.uci.canWrite('chilli'));
	const canRun = $derived(host.hasAccess('nuci-app-coovachilli', 'write'));
	const working = $derived(busy || uci.busy || !!status?.job.running);
	const running = $derived((status?.instances ?? []).filter((i) => i.running));
	const instance = $derived(running.find((i) => i.id === selected));

	const valuesOf = (section: string): Values =>
		Object.fromEntries(fields.map((f) => [f.key, asString(uci.get('chilli', section, f.key))]));

	async function refresh() {
		try {
			status = await api.status(selected);
			error = '';
			// Only the chosen instance is asked for its guests.
			if (!running.some((i) => i.id === selected)) {
				selected = running[0]?.id ?? '';
				if (selected) status = await api.status(selected);
			}
		} catch (e) {
			error = text(e);
		}
	}

	onMount(() => {
		host.uci.load('chilli').catch((e) => (error = text(e)));
		return poll(refresh, 3000);
	});

	async function job(start: () => Promise<unknown>) {
		busy = true;
		try {
			await start();
			await refresh();
		} catch (e) {
			toasts.error(text(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction) => job(() => api.service(action));
	const client = (c: Client, action: 'authorize' | 'logout') =>
		job(() => api.client(selected, c.mac, action));

	/** What an instance does, or the setting that keeps it from starting. */
	function stateOf(section: string): {
		kind: 'success' | 'warning' | 'neutral';
		label: string;
		field?: string;
	} {
		const values = valuesOf(section);
		const key = invalid(values);
		if (key)
			return {
				kind: 'warning',
				label: t('coovachilli.check'),
				field: t(`coovachilli.field_${key}`),
			};
		if (running.some((i) => i.id === section))
			return { kind: 'success', label: t('ui.service.running') };
		return {
			kind: 'neutral',
			label: t(
				['1', 'true'].includes(values.disabled ?? '')
					? 'coovachilli.disabled'
					: 'ui.service.stopped',
			),
		};
	}
	const STATES = ['none', 'drop', 'pass', 'dnat', 'splash', 'layer2'];
</script>

{#if loaded && !canEdit}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('coovachilli.help')}>
	{#if status}
		<ServiceControls
			testid="cc"
			running={status.running}
			enabled={status.boot}
			canControl={canRun}
			busy={working}
			reload
			blocked={!status.config_valid}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if !status.config_valid}
			<Alert kind="error" testid="cc-invalid">{t('coovachilli.invalid_config')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Section title={t('coovachilli.instances')} description={t('coovachilli.instances_help')}>
	{#if loaded}
		<SectionList
			config="chilli"
			type="chilli"
			testid="cc-config"
			addLabel={t('coovachilli.add')}
			editTitle={t('coovachilli.instance')}
			empty={t('coovachilli.empty')}
			named={{
				label: t('coovachilli.name'),
				validate: instanceName,
				placeholder: 'guest',
			}}
			defaults={{
				disabled: '1',
				ipup: '/usr/libexec/nuci/coovachilli-up',
				ipdown: '/usr/libexec/nuci/coovachilli-down',
			}}
			columns={[
				{ option: '.name', label: t('coovachilli.name') },
				{ option: 'dhcpif', label: t('coovachilli.field_dhcpif'), mono: true },
				{ option: 'tundev', label: t('coovachilli.field_tundev'), mono: true },
				{ option: 'disabled', key: 'state', label: t('coovachilli.state') },
			]}
			{cell}
			{editor}
		/>
	{:else}
		<Loading />
	{/if}
</Section>

<Section title={t('coovachilli.clients')} description={t('coovachilli.clients_help')}>
	{#if running.length > 1}
		<Select
			label={t('coovachilli.instance')}
			bind:value={selected}
			options={running.map((i) => ({ value: i.id, label: i.id }))}
			onchange={refresh}
			testid="cc-instance"
		/>
	{/if}
	<DataTable
		testid="cc-clients"
		caption={t('coovachilli.clients')}
		rows={instance?.clients ?? []}
		rowKey={(c) => c.mac}
		rowTestid={(c) => `cc-client-${c.mac}`}
		empty={t(running.length ? 'coovachilli.no_clients' : 'coovachilli.not_running')}
		columns={[
			{ key: 'mac', label: t('coovachilli.mac'), mono: true },
			{ key: 'ip', label: t('coovachilli.address'), mono: true },
			{ key: 'state', label: t('coovachilli.state') },
			{ key: 'username', label: t('coovachilli.username') },
			{ key: 'session_time', label: t('coovachilli.session_time'), align: 'right' },
			...(canRun ? [{ key: 'actions', label: '', align: 'right' as const }] : []),
		]}
	>
		{#snippet cell(c, col)}
			{#if col.key === 'state'}
				<Badge kind={c.authenticated ? 'success' : 'neutral'} testid="cc-client-state"
					>{STATES.includes(c.state) ? t(`coovachilli.state_${c.state}`) : c.state}</Badge
				>
			{:else if col.key === 'session_time'}
				{c.authenticated ? formatDuration(c.session_time) : '—'}
			{:else if col.key === 'actions'}
				{#if c.authenticated}
					<Button
						size="xs"
						disabled={working}
						onclick={() => client(c, 'logout')}
						testid="cc-logout">{t('coovachilli.logout')}</Button
					>
				{:else}
					<Button
						size="xs"
						disabled={working}
						onclick={() => client(c, 'authorize')}
						testid="cc-authorize">{t('coovachilli.authorize')}</Button
					>
				{/if}
			{:else if col.key === 'username'}
				<!-- chilli_query prints "-" for guests without a name. -->
				{c.username && c.username !== '-' ? c.username : '—'}
			{:else}
				{c[col.key as 'mac' | 'ip'] || '—'}
			{/if}
		{/snippet}
	</DataTable>
	{#if instance?.truncated}<Alert>{t('coovachilli.truncated')}</Alert>{/if}
</Section>

{#snippet cell(column: { option: string; key?: string }, section: string)}
	{#if column.key === 'state'}
		{@const state = stateOf(section)}
		<Badge kind={state.kind}>{state.label}</Badge>
		{#if state.field}<div class="mt-1">{state.field}</div>{/if}
	{:else if column.option === '.name'}
		{section}
	{:else if column.option === 'dhcpif'}
		{asString(uci.get('chilli', section, 'dhcpif')) ||
			asString(uci.get('chilli', section, 'network')) ||
			'—'}
	{:else}
		{asString(uci.get('chilli', section, column.option)) || '—'}
	{/if}
{/snippet}

{#snippet editor(section: string)}
	<InstanceEditor {section} values={valuesOf(section)} writable={canEdit} />
{/snippet}
