<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → udpxy: service state and the multicast-to-HTTP relays (uci udpxy). -->
<script lang="ts">
	import { ExternalLink } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		Fields,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { getStatus, runService, type UdpxyStatus } from './api';
	import {
		address,
		bufferSize,
		countOrAll,
		filePath,
		portFree,
		renewal,
		statusUrl,
	} from './udpxy';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	let status = $state<UdpxyStatus | null>(null);
	let busy = $state(false);
	let error = $state('');

	async function refresh() {
		try {
			status = await getStatus(host);
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('udpxy').catch((e) => (error = String((e as Error).message ?? e)));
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
</script>

{#if !host.uci.canWrite('udpxy')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.udpxy.subtitle')}>
	{#if status}
		<ServiceControls
			testid="udpxy"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-udpxy', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#each status?.instances ?? [] as inst (inst.name)}
					{#if inst.pid}<Badge mono>{t('app.udpxy.pid', { pid: inst.pid })}</Badge>{/if}
				{/each}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('udpxy')}
	<Section title={t('app.udpxy.instances')} description={t('app.udpxy.instances_hint')}>
		<SectionList
			config="udpxy"
			type="udpxy"
			testid="udpxy-instances"
			columns={[
				{ option: 'port', label: t('app.udpxy.port'), mono: true },
				{
					option: 'bind',
					label: t('app.udpxy.listens'),
					mono: true,
					format: (v) =>
						v && v !== '0.0.0.0' ? String(v) : t('app.udpxy.all_addresses'),
				},
				{
					option: 'source',
					label: t('app.udpxy.source'),
					mono: true,
					format: (v) => (v && v !== '0.0.0.0' ? String(v) : t('app.udpxy.any')),
				},
				{
					option: 'disabled',
					label: t('app.udpxy.enabled'),
					format: (v) => t(v === '1' ? 'app.udpxy.no' : 'app.udpxy.yes'),
				},
			]}
			defaults={{ disabled: '0', respawn: '1', port: '4022' }}
			addLabel={t('app.udpxy.add_instance')}
			editTitle={t('app.udpxy.edit_instance')}
			empty={t('app.udpxy.no_instances')}
			rowActions={statusLink}
			editor={relay}
		>
			{#snippet cell(column, id, text)}
				{@const value = uci.get('udpxy', id, column.option)}
				<!-- Words in place of an address are not monospaced. -->
				{#if column.mono && (!value || value === '0.0.0.0')}<span class="font-sans"
						>{text}</span
					>
				{:else}{text}{/if}
			{/snippet}
		</SectionList>
	</Section>
{/if}

{#snippet statusLink(id: string)}
	{@const section = uci.getSection('udpxy', id)}
	{@const url = section && status?.running ? statusUrl(location.hostname, section) : null}
	{#if url}
		<Button
			kind="ghost"
			size="xs"
			icon={ExternalLink}
			label={t('app.udpxy.status_link', { port: String(section?.port) })}
			href={url}
			external
		/>
	{/if}
{/snippet}

{#snippet relay(id: string)}
	{@const at = `udpxy.${id}`}
	<Fields>
		<Toggle
			label={t('app.udpxy.enabled')}
			uci="{at}.disabled"
			on="0"
			off="1"
			default={true}
			testid="udpxy-enabled"
		/>
		<Toggle label={t('app.udpxy.respawn')} uci="{at}.respawn" />
		<TextField
			label={t('app.udpxy.port')}
			uci="{at}.port"
			validate={validators.all(
				validators.required,
				validators.port,
				portFree(uci.sections('udpxy', 'udpxy'), id),
			)}
			placeholder="4022"
			testid="udpxy-port"
		/>
		<TextField
			label={t('app.udpxy.max_clients')}
			uci="{at}.max_clients"
			description={t('app.udpxy.max_clients_hint')}
			validate={validators.integer(1, 5000)}
			placeholder="3"
			testid="udpxy-max-clients"
		/>
		<TextField
			label={t('app.udpxy.bind')}
			uci="{at}.bind"
			description={t('app.udpxy.bind_hint')}
			validate={address}
			placeholder="0.0.0.0"
			testid="udpxy-bind"
		/>
		<TextField
			label={t('app.udpxy.source')}
			uci="{at}.source"
			description={t('app.udpxy.source_hint')}
			validate={address}
			placeholder="0.0.0.0"
			testid="udpxy-source"
		/>
		<TextField
			label={t('app.udpxy.buffer_size')}
			uci="{at}.buffer_size"
			description={t('app.udpxy.buffer_size_hint')}
			validate={bufferSize}
			placeholder="2048"
			testid="udpxy-buffer-size"
		/>
		<TextField
			label={t('app.udpxy.buffer_messages')}
			uci="{at}.buffer_messages"
			description={t('app.udpxy.buffer_messages_hint')}
			validate={countOrAll}
			placeholder="1"
		/>
		<TextField
			label={t('app.udpxy.buffer_time')}
			uci="{at}.buffer_time"
			description={t('app.udpxy.buffer_time_hint')}
			validate={countOrAll}
			placeholder="1"
		/>
		<TextField
			label={t('app.udpxy.mcsub_renew')}
			uci="{at}.mcsub_renew"
			description={t('app.udpxy.mcsub_renew_hint')}
			validate={renewal}
			placeholder="0"
		/>
		<TextField
			label={t('app.udpxy.nice_increment')}
			uci="{at}.nice_increment"
			description={t('app.udpxy.nice_hint')}
			validate={validators.integer(-20, 19)}
			placeholder="0"
		/>
		<TextField
			label={t('app.udpxy.log_file')}
			uci="{at}.log_file"
			description={t('app.udpxy.log_file_hint')}
			validate={filePath}
			placeholder="/var/log/udpxy"
		/>
		<Toggle label={t('app.udpxy.client_status')} uci="{at}.status" />
		<Toggle label={t('app.udpxy.verbose')} uci="{at}.verbose" />
	</Fields>
{/snippet}
