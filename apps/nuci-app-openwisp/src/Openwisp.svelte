<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → OpenWISP: the agent that fetches this router's configuration from
	an OpenWISP controller (uci openwisp, passed on as arguments by the init script).
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Badge,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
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
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { openwispApi, type Status } from './api';
	import * as check from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(openwispApi(host));
	const writable = $derived(host.uci.canWrite('openwisp'));
	const seconds = validators.integer(0, 9999999);

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	let tab = $state('controller');

	const id = $derived(uci.sections('openwisp', 'controller')[0]?.['.name'] ?? 'http');
	const get = (option: string) => asString(uci.get('openwisp', id, option));
	const base = (option: string) => asString(uci.getBase('openwisp', id, option));
	const intervals = $derived(check.derivedIntervals(get('interval')));
	// From the applied settings: these are what a start would use.
	const missing = $derived(
		check.missing({
			url: base('url'),
			secret: base('shared_secret'),
			uuid: base('uuid'),
			key: base('key'),
		}),
	);

	/** A stored name stays selectable when the interface is gone. */
	const names = (known: string[], option: string, unset: string) => [
		{ value: '', label: unset },
		...[...new Set([...known, get(option)])]
			.filter(Boolean)
			.map((value) => ({ value, label: value })),
	];

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('openwisp').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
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
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('openwisp.help')}>
	{#if status}
		{#if status.installed && uci.isLoaded('openwisp') && missing}
			<Alert kind="warning" testid="openwisp-missing">{t(missing)}</Alert>
		{/if}
		<ServiceControls
			testid="openwisp"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-openwisp', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={!!missing}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status && !status.running && status.exit_code}
					<Badge kind="error">{t('openwisp.exit_code', { code: status.exit_code })}</Badge
					>
				{/if}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('openwisp')}
	<Tabs
		bind:active={tab}
		tabs={['controller', 'device', 'updates'].map((name) => ({
			id: name,
			label: t(`openwisp.tab_${name}`),
		}))}
	>
		{#if tab === 'controller'}
			<Section title={t('openwisp.connection')}>
				<Fields>
					<TextField
						uci="openwisp.{id}.url"
						label={t('openwisp.url')}
						placeholder="https://openwisp.example.org"
						validate={check.url}
						testid="openwisp-url"
					/>
					<TextField
						uci="openwisp.{id}.shared_secret"
						label={t('openwisp.shared_secret')}
						type="password"
						autocomplete="off"
						description={t('openwisp.shared_secret_help')}
						testid="openwisp-secret"
					/>
					<TextField
						uci="openwisp.{id}.connect_timeout"
						label={t('openwisp.connect_timeout')}
						placeholder="15"
						validate={seconds}
					/>
					<TextField
						uci="openwisp.{id}.max_time"
						label={t('openwisp.max_time')}
						placeholder="30"
						validate={seconds}
					/>
				</Fields>
			</Section>
			<Section title={t('openwisp.certificate')}>
				<Toggle
					uci="openwisp.{id}.verify_ssl"
					label={t('openwisp.verify_ssl')}
					default={true}
					testid="openwisp-verify-ssl"
				/>
				{#if get('verify_ssl') !== '0'}
					<Fields>
						<TextField
							uci="openwisp.{id}.cacert"
							label={t('openwisp.cacert')}
							placeholder="/etc/ssl/certs/ca-certificates.crt"
							validate={check.path}
						/>
						<TextField
							uci="openwisp.{id}.capath"
							label={t('openwisp.capath')}
							placeholder="/etc/ssl/certs"
							validate={check.path}
						/>
					</Fields>
				{:else}
					<Alert kind="warning">{t('openwisp.unverified')}</Alert>
				{/if}
			</Section>
		{:else if tab === 'device'}
			<Section title={t('openwisp.identity')} description={t('openwisp.identity_help')}>
				<Fields>
					<TextField
						uci="openwisp.{id}.uuid"
						label={t('openwisp.uuid')}
						placeholder={t('openwisp.not_registered')}
						validate={check.identifier}
						testid="openwisp-uuid"
					/>
					<TextField
						uci="openwisp.{id}.key"
						label={t('openwisp.key')}
						type="password"
						autocomplete="off"
						placeholder={t('openwisp.not_registered')}
						validate={check.identifier}
						testid="openwisp-key"
					/>
				</Fields>
			</Section>
			<Section title={t('openwisp.registration')}>
				<Fields>
					<TextField
						uci="openwisp.{id}.default_hostname"
						label={t('openwisp.default_hostname')}
						placeholder="LEDE"
						description={t('openwisp.default_hostname_help')}
					/>
					<Select
						uci="openwisp.{id}.mac_interface"
						label={t('openwisp.mac_interface')}
						options={names(status?.devices ?? [], 'mac_interface', 'eth0')}
					/>
					<Select
						uci="openwisp.{id}.management_interface"
						label={t('openwisp.management_interface')}
						options={names(
							status?.networks ?? [],
							'management_interface',
							t('openwisp.none'),
						)}
						description={t('openwisp.management_interface_help')}
					/>
					<TextField
						uci="openwisp.{id}.hardware_id_script"
						label={t('openwisp.hardware_id_script')}
						validate={check.path}
						description={t('openwisp.hardware_id_script_help')}
					/>
					<Toggle
						uci="openwisp.{id}.consistent_key"
						label={t('openwisp.consistent_key')}
						description={t('openwisp.consistent_key_help')}
						default={true}
					/>
					{#if get('hardware_id_script') && get('consistent_key') !== '0'}
						<Toggle
							uci="openwisp.{id}.hardware_id_key"
							label={t('openwisp.hardware_id_key')}
							default={true}
						/>
					{/if}
				</Fields>
				<Fields>
					<DynamicList
						uci="openwisp.{id}.tags"
						label={t('openwisp.tags')}
						validate={check.tag}
						placeholder="branch-office"
						testid="openwisp-tags"
					/>
				</Fields>
			</Section>
		{:else}
			<Section title={t('openwisp.schedule')}>
				<Fields>
					<TextField
						uci="openwisp.{id}.interval"
						label={t('openwisp.interval')}
						placeholder="120"
						validate={validators.integer(1, 9999999)}
						testid="openwisp-interval"
					/>
					<TextField
						uci="openwisp.{id}.management_interval"
						label={t('openwisp.management_interval')}
						placeholder={intervals.management}
						validate={seconds}
						testid="openwisp-management-interval"
					/>
					<TextField
						uci="openwisp.{id}.registration_interval"
						label={t('openwisp.registration_interval')}
						placeholder={intervals.registration}
						validate={seconds}
					/>
					<TextField
						uci="openwisp.{id}.bootup_delay"
						label={t('openwisp.bootup_delay')}
						placeholder="10"
						validate={seconds}
					/>
					<TextField
						uci="openwisp.{id}.checksum_max_retries"
						label={t('openwisp.checksum_max_retries')}
						placeholder="5"
						validate={seconds}
					/>
					<TextField
						uci="openwisp.{id}.checksum_retry_delay"
						label={t('openwisp.checksum_retry_delay')}
						placeholder="6"
						validate={seconds}
					/>
				</Fields>
			</Section>
			<Section title={t('openwisp.changes')}>
				<Fields>
					<Toggle
						uci="openwisp.{id}.merge_config"
						label={t('openwisp.merge_config')}
						description={t('openwisp.merge_config_help')}
						default={true}
					/>
					<Toggle
						uci="openwisp.{id}.test_config"
						label={t('openwisp.test_config')}
						description={t('openwisp.test_config_help')}
						default={true}
					/>
				</Fields>
				<Fields>
					{#if get('test_config') !== '0'}
						<TextField
							uci="openwisp.{id}.test_retries"
							label={t('openwisp.test_retries')}
							placeholder="10"
							validate={validators.integer(1, 1000)}
							testid="openwisp-test-retries"
						/>
						<TextField
							uci="openwisp.{id}.test_script"
							label={t('openwisp.test_script')}
							validate={check.path}
						/>
					{/if}
					<TextField
						uci="openwisp.{id}.unmanaged"
						label={t('openwisp.unmanaged')}
						placeholder="system.@led network.loopback"
						validate={check.uciPaths}
						description={t('openwisp.unmanaged_help')}
					/>
				</Fields>
			</Section>
			<Section title={t('openwisp.hooks')} description={t('openwisp.hooks_help')}>
				<Fields>
					<TextField
						uci="openwisp.{id}.pre_reload_hook"
						label={t('openwisp.pre_reload_hook')}
						placeholder="/etc/openwisp/pre-reload-hook"
						validate={check.path}
					/>
					<TextField
						uci="openwisp.{id}.post_reload_hook"
						label={t('openwisp.post_reload_hook')}
						placeholder="/etc/openwisp/post-reload-hook"
						validate={check.path}
					/>
					<TextField
						uci="openwisp.{id}.post_registration_hook"
						label={t('openwisp.post_registration_hook')}
						placeholder="/etc/openwisp/post-registration-hook"
						validate={check.path}
					/>
					<TextField
						uci="openwisp.{id}.post_reload_delay"
						label={t('openwisp.post_reload_delay')}
						placeholder="5"
						validate={seconds}
					/>
				</Fields>
			</Section>
		{/if}
	</Tabs>
{:else if !error}
	<Loading />
{/if}
