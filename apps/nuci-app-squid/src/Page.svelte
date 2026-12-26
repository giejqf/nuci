<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Squid proxy: the native service, its uci options (staged in the
	host; an apply restarts a running proxy) and its two files in /etc/squid.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Fields,
		getNuciContext,
		Loading,
		poll,
		Section,
		ServiceControls,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { squidApi, type SquidFileTarget, type SquidStatus } from './api';
	import FileEditor from './FileEditor.svelte';
	import { directory, hostname, squidFile, type Draft } from './squid';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(squidApi(host));

	let status = $state<SquidStatus | null>(null);
	let error = $state('');
	let busy = $state(false);
	let tab = $state('settings');
	const drafts = $state<Partial<Record<SquidFileTarget, Draft>>>({});

	const text = (e: unknown) => String((e as Error)?.message ?? e);
	const loaded = $derived(uci.isLoaded('squid'));
	const canRun = $derived(host.hasAccess('nuci-app-squid', 'write'));
	const TARGETS: SquidFileTarget[] = ['config_file', 'mime_table'];

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = text(e);
		}
	}

	onMount(() => {
		host.uci.load('squid').catch((e) => (error = text(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(text(e));
		} finally {
			busy = false;
		}
	}
</script>

{#if loaded && !host.uci.canWrite('squid')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('squid.help')}>
	{#if status}
		<ServiceControls
			testid="squid"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={canRun}
			busy={busy || uci.busy || status.job.running}
			reload
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.version}<Badge mono>squid {status.version}</Badge>{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded && status}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'settings', label: t('squid.settings') },
			...TARGETS.map((id) => ({ id, label: t(`squid.${id}`) })),
		]}
	>
		{#if tab === 'settings'}
			<Section title={t('squid.settings')} description={t('squid.settings_help')}>
				<Fields>
					<TextField
						label={t('squid.http_port')}
						uci="squid.squid.http_port"
						validate={(v) => (v ? validators.port(v) : null)}
						placeholder="3128"
						testid="squid-http-port"
					/>
					<TextField
						label={t('squid.http_port_options')}
						uci="squid.squid.http_port_options"
						placeholder="intercept"
						description={t('squid.http_port_options_help')}
						testid="squid-http-port-options"
					/>
					<TextField
						label={t('squid.visible_hostname')}
						uci="squid.squid.visible_hostname"
						validate={hostname}
						placeholder="OpenWrt"
						description={t('squid.visible_hostname_help')}
						testid="squid-visible-hostname"
					/>
					<TextField
						label={t('squid.coredump_dir')}
						uci="squid.squid.coredump_dir"
						validate={directory}
						placeholder="/tmp/squid"
						description={t('squid.coredump_dir_help')}
						testid="squid-coredump-dir"
					/>
					{#each TARGETS as target (target)}
						<TextField
							label={t(`squid.${target}`)}
							uci="squid.squid.{target}"
							validate={squidFile}
							description={t('squid.file_help')}
							testid="squid-{target.replace('_', '-')}"
						/>
					{/each}
					<TextField
						label={t('squid.ssldb')}
						uci="squid.squid.ssldb"
						validate={directory}
						placeholder="/tmp/squid/ssldb"
						readonly={!status.has_ssl_crtd}
						description={t(
							status.has_ssl_crtd ? 'squid.ssldb_help' : 'squid.not_built_in',
						)}
						testid="squid-ssldb"
					/>
					<TextField
						label={t('squid.ssldb_options')}
						uci="squid.squid.ssldb_options"
						placeholder="-M 4MB"
						readonly={!status.has_ssl_crtd}
						description={t(
							status.has_ssl_crtd ? 'squid.ssldb_options_help' : 'squid.not_built_in',
						)}
						testid="squid-ssldb-options"
					/>
					<Toggle
						label={t('squid.pinger_enable')}
						uci="squid.squid.pinger_enable"
						on="on"
						off="off"
						readonly={!status.has_icmp}
						description={t(
							status.has_icmp ? 'squid.pinger_help' : 'squid.not_built_in',
						)}
						testid="squid-pinger-enable"
					/>
				</Fields>
			</Section>
		{:else}
			{#each TARGETS.filter((target) => target === tab) as target (target)}
				<FileEditor
					{target}
					path={status[target]}
					bind:draft={drafts[target]}
					{api}
					canWrite={canRun}
					description={t(`squid.${target}_help`)}
				/>
			{/each}
		{/if}
	</Tabs>
{/if}
