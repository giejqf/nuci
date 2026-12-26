<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Settings of the Docker daemon (/etc/config/dockerd) and of this page's connection to it. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { KeyRound, Network } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Button,
		DynamicList,
		Fields,
		getNuciContext,
		ListField,
		Loading,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import type { Status } from './api';
	import { networkPrepared, prepareDocker } from './prepare';
	import {
		absolutePath,
		API_VERSIONS,
		deviceName,
		listener,
		LOG_DRIVERS,
		LOG_LEVELS,
		mirrorUrl,
		noSpaces,
		proxyUrl,
		psFlags,
		STORAGE_DRIVERS,
	} from './settings';

	interface Props {
		host: HostContext;
		st: Status | null;
		manage: boolean;
		busy: boolean;
		/** Signs in to a registry with a saved profile. */
		ontest: (profile: string) => void;
	}
	let { host, st, manage, busy, ontest }: Props = $props();
	const uci = getNuciContext().uci;
	const network = $derived(host.uci.canWrite('network') && host.uci.canWrite('firewall'));

	let error = $state('');
	onMount(() => {
		uci.load('dockerd', 'nuci_docker', ...(network ? ['network', 'firewall'] : [])).catch(
			(e) => (error = String((e as Error).message ?? e)),
		);
	});

	const option = (value: string) => ({ value, label: value });
	const missing = $derived(
		(
			[
				['dockerd', 'globals'],
				['dockerd', 'proxies'],
				['nuci_docker', 'main'],
			] as const
		).filter(([config, section]) => !uci.getSection(config, section)),
	);
	const absent = (section: string) => missing.some(([, name]) => name === section);
	const remote = $derived(
		asList(uci.get('dockerd', 'globals', 'hosts')).some((v) => v.startsWith('tcp:')),
	);
	const interfaces = $derived(
		uci.isLoaded('network')
			? uci
					.sections('network', 'interface')
					.map((s) => s['.name'])
					.filter((name) => name !== 'loopback')
			: [],
	);

	function prepare() {
		const problem = prepareDocker(uci, (c) => host.uci.canWrite(c));
		error = problem ? t(problem) : '';
		if (!problem) host.notify('success', t('dockerman.prepared'));
	}
</script>

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if !uci.isLoaded('dockerd') || !uci.isLoaded('nuci_docker')}
	{#if !error}<Loading />{/if}
{:else}
	{#if missing.length}
		<Alert kind="warning">
			{t('dockerman.missing_sections')}
			{#snippet actions()}
				<Button
					disabled={uci.busy}
					onclick={() => {
						for (const [config, section] of missing) uci.add(config, section, section);
					}}>{t('dockerman.add_sections')}</Button
				>
			{/snippet}
		</Alert>
	{/if}
	{#if uci.get('dockerd', 'globals', 'alt_config_file')}
		<Alert>{t('dockerman.alternative')}</Alert>
	{/if}
	{#if !absent('globals')}
		<Section title={t('dockerman.card.daemon')} description={t('dockerman.card.daemon_help')}>
			<Fields>
				<TextField
					label={t('dockerman.setting.data_root')}
					description={t('dockerman.setting.data_root_help')}
					uci="dockerd.globals.data_root"
					placeholder="/opt/docker/"
					validate={absolutePath}
				/>
				<Select
					label={t('dockerman.setting.storage_driver')}
					uci="dockerd.globals.storage_driver"
					options={STORAGE_DRIVERS.map(option)}
					placeholder={t('dockerman.default')}
				/>
				<Select
					label={t('dockerman.setting.log_level')}
					uci="dockerd.globals.log_level"
					options={LOG_LEVELS.map((v) => ({
						value: v,
						label: t(`dockerman.level.${v}`),
					}))}
					placeholder={t('dockerman.level.warn')}
					testid="docker-log-level"
				/>
				<Select
					label={t('dockerman.setting.log_driver')}
					uci="dockerd.globals.log_driver"
					options={LOG_DRIVERS.map(option)}
					placeholder={t('dockerman.default')}
				/>
				<DynamicList
					label={t('dockerman.setting.registry_mirrors')}
					uci="dockerd.globals.registry_mirrors"
					placeholder="https://mirror.example.com"
					validate={mirrorUrl}
				/>
				<DynamicList
					label={t('dockerman.setting.dns')}
					description={t('dockerman.setting.dns_help')}
					uci="dockerd.globals.dns"
					placeholder="192.168.1.1"
					validate={validators.ipaddr}
				/>
				<DynamicList
					label={t('dockerman.setting.hosts')}
					description={t('dockerman.setting.hosts_help')}
					uci="dockerd.globals.hosts"
					placeholder="unix:///var/run/docker.sock"
					validate={listener}
				/>
				<TextField
					label={t('dockerman.setting.alt_config_file')}
					description={t('dockerman.setting.alt_config_file_help')}
					uci="dockerd.globals.alt_config_file"
					placeholder="/etc/docker/daemon.json"
					validate={absolutePath}
				/>
			</Fields>
			{#if remote}<Alert kind="warning">{t('dockerman.remote')}</Alert>{/if}
		</Section>
		<Section title={t('dockerman.card.bridge')} description={t('dockerman.card.bridge_help')}>
			<Fields>
				<TextField
					label={t('dockerman.setting.bip')}
					description={t('dockerman.setting.bip_help')}
					uci="dockerd.globals.bip"
					placeholder="172.17.0.1/16"
					validate={validators.cidr4}
				/>
				<TextField
					label={t('dockerman.setting.fixed_cidr')}
					description={t('dockerman.setting.fixed_cidr_help')}
					uci="dockerd.globals.fixed_cidr"
					placeholder="172.17.0.0/16"
					validate={validators.cidr4}
				/>
				<Select
					label={t('dockerman.setting.ipv6')}
					uci="dockerd.globals.ipv6"
					options={[
						{ value: '1', label: t('dockerman.on') },
						{ value: '0', label: t('dockerman.off') },
					]}
					placeholder={t('dockerman.default')}
				/>
				<TextField
					label={t('dockerman.setting.fixed_cidr_v6')}
					uci="dockerd.globals.fixed_cidr_v6"
					placeholder="fd00:1::/80"
					validate={validators.cidr6}
				/>
				<TextField
					label={t('dockerman.setting.ip')}
					description={t('dockerman.setting.ip_help')}
					uci="dockerd.globals.ip"
					placeholder="0.0.0.0"
					validate={validators.ipaddr}
				/>
			</Fields>
			<Toggle
				label={t('dockerman.setting.iptables')}
				description={t('dockerman.setting.iptables_help')}
				uci="dockerd.globals.iptables"
				default
			/>
			<Toggle label={t('dockerman.setting.ip6tables')} uci="dockerd.globals.ip6tables" />
			{#if network && uci.isLoaded('network') && uci.isLoaded('firewall') && !networkPrepared(uci)}
				<Alert testid="docker-network">
					{t('dockerman.prepare_help')}
					{#snippet actions()}
						<Button icon={Network} disabled={uci.busy} onclick={prepare}
							>{t('dockerman.prepare')}</Button
						>
					{/snippet}
				</Alert>
			{/if}
		</Section>
	{/if}
	<Section title={t('dockerman.card.firewall')} description={t('dockerman.card.firewall_help')}>
		<SectionList
			config="dockerd"
			type="firewall"
			defaults={{ device: 'docker0', blocked_interfaces: ['wan'] }}
			addLabel={t('dockerman.add_firewall')}
			editTitle={t('dockerman.edit_firewall')}
			empty={t('dockerman.none.firewall')}
			testid="docker-firewall"
			columns={[
				{
					option: 'blocked_interfaces',
					label: t('dockerman.setting.blocked_interfaces'),
					format: (v) => asList(v).join(', ') || '—',
				},
				{ option: 'device', label: t('dockerman.setting.device'), mono: true },
				{
					option: 'extra_iptables_args',
					label: t('dockerman.setting.extra_iptables_args'),
					mono: true,
				},
			]}
		>
			{#snippet editor(section)}
				<Fields>
					{#if interfaces.length}
						<ListField
							label={t('dockerman.setting.blocked_interfaces')}
							uci={`dockerd.${section}.blocked_interfaces`}
							options={interfaces.map(option)}
						/>
					{:else}
						<DynamicList
							label={t('dockerman.setting.blocked_interfaces')}
							uci={`dockerd.${section}.blocked_interfaces`}
							placeholder="wan"
							validate={deviceName}
						/>
					{/if}
					<TextField
						label={t('dockerman.setting.device')}
						description={t('dockerman.setting.device_help')}
						uci={`dockerd.${section}.device`}
						placeholder="docker0"
						validate={validators.all(validators.required, deviceName)}
					/>
					<TextField
						label={t('dockerman.setting.extra_iptables_args')}
						description={t('dockerman.setting.extra_iptables_args_help')}
						uci={`dockerd.${section}.extra_iptables_args`}
						placeholder="--match conntrack ! --ctstate RELATED,ESTABLISHED"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
	<Section
		title={t('dockerman.card.registries')}
		description={t('dockerman.card.registries_help')}
	>
		<SectionList
			config="dockerd"
			type="auth"
			named={{
				label: t('dockerman.setting.profile'),
				description: t('dockerman.setting.profile_help'),
				placeholder: 'example',
			}}
			addLabel={t('dockerman.add_registry')}
			editTitle={t('dockerman.edit_registry')}
			empty={t('dockerman.none.registries')}
			testid="docker-registries"
			columns={[
				{ option: '.name', label: t('dockerman.setting.profile') },
				{
					option: 'serveraddress',
					label: t('dockerman.setting.serveraddress'),
					mono: true,
				},
				{ option: 'username', label: t('dockerman.setting.username') },
			]}
		>
			{#snippet rowActions(section)}
				{#if manage}
					<Button
						kind="ghost"
						size="xs"
						icon={KeyRound}
						label={t('dockerman.title', {
							action: t('dockerman.op.system.auth'),
							name: section,
						})}
						disabled={busy || uci.busy || !st?.auth_profiles.includes(section)}
						onclick={() => ontest(section)}
						testid="docker-registry-test"
					/>
				{/if}
			{/snippet}
			{#snippet editor(section)}
				<Fields>
					<TextField
						label={t('dockerman.setting.serveraddress')}
						uci={`dockerd.${section}.serveraddress`}
						placeholder="registry.example.com:5000"
						validate={validators.all(validators.required, noSpaces)}
					/>
					<TextField
						label={t('dockerman.setting.username')}
						uci={`dockerd.${section}.username`}
						autocomplete="off"
					/>
					<TextField
						label={t('dockerman.setting.password')}
						uci={`dockerd.${section}.password`}
						type="password"
						autocomplete="new-password"
					/>
					<TextField
						label={t('dockerman.setting.token')}
						description={t('dockerman.setting.token_help')}
						uci={`dockerd.${section}.token`}
						type="password"
						autocomplete="new-password"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
	{#if !absent('proxies')}
		<Section title={t('dockerman.card.proxy')} description={t('dockerman.card.proxy_help')}>
			<Fields>
				<TextField
					label={t('dockerman.setting.http_proxy')}
					uci="dockerd.proxies.http_proxy"
					placeholder="http://proxy.example.com:3128"
					validate={proxyUrl}
				/>
				<TextField
					label={t('dockerman.setting.https_proxy')}
					uci="dockerd.proxies.https_proxy"
					placeholder="http://proxy.example.com:3128"
					validate={proxyUrl}
				/>
				<TextField
					label={t('dockerman.setting.no_proxy')}
					description={t('dockerman.setting.no_proxy_help')}
					uci="dockerd.proxies.no_proxy"
					placeholder="localhost,192.168.0.0/16"
					validate={noSpaces}
				/>
			</Fields>
		</Section>
	{/if}
	{#if !absent('main')}
		<Section
			title={t('dockerman.card.connection')}
			description={t('dockerman.card.connection_help')}
		>
			<Fields>
				<TextField
					label={t('dockerman.setting.socket')}
					uci="nuci_docker.main.socket"
					placeholder="/var/run/docker.sock"
					validate={absolutePath}
				/>
				<Select
					label={t('dockerman.setting.api_version')}
					uci="nuci_docker.main.api_version"
					options={[
						{ value: 'auto', label: t('dockerman.newest') },
						...API_VERSIONS.map(option),
					]}
					placeholder={t('dockerman.newest')}
				/>
				<TextField
					label={t('dockerman.setting.ps_flags')}
					description={t('dockerman.setting.ps_flags_help')}
					uci="nuci_docker.main.ps_flags"
					placeholder="w"
					validate={psFlags}
				/>
			</Fields>
		</Section>
	{/if}
{/if}
