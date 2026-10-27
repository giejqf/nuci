<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	The fields of one OpenVPN instance (a section of /etc/config/openvpn),
	grouped in tabs by what the role needs. Every field is bound to the
	staged uci model; certificates and keys are file paths only.
-->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		getNuciContext,
		Select,
		Tabs,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import {
		absPath,
		device,
		identifier,
		keepalive,
		netMask,
		port,
		pushOption,
		remote,
		route,
		tlsAuth,
		unixName,
		verb,
	} from './validate';

	let {
		name,
		missing = [],
		configs = [],
	}: {
		name: string;
		/** uci options naming a file that is not on the router. */
		missing?: string[];
		/** Configuration files in /etc/openvpn. */
		configs?: string[];
	} = $props();

	const uci = getNuciContext().uci;
	const flag = (v: unknown) => ['1', 'true', 'yes', 'on', 'enabled'].includes(String(v ?? ''));
	const get = (o: string) => uci.get('openvpn', name, o);
	const set = (o: string, v: string | null) => uci.set('openvpn', name, o, v);

	const role = $derived(
		get('config')
			? 'file'
			: flag(get('client'))
				? 'client'
				: get('server') || get('server_bridge')
					? 'server'
					: 'custom',
	);
	const isFile = $derived(role === 'file');
	const isServer = $derived(role === 'server');
	const enabled = $derived(flag(get('enabled')) || flag(get('enable')));

	let tab = $state('general');

	function setRole(r: string) {
		tab = 'general';
		set('client', r === 'client' ? '1' : null);
		if (r !== 'server') {
			set('server', null);
			set('server_bridge', null);
		} else if (!get('server')) set('server', '10.8.0.0 255.255.255.0');
		if (r !== 'file') set('config', null);
		else if (!get('config'))
			set('config', configs[0] ? `/etc/openvpn/${configs[0]}` : '/etc/openvpn/client.ovpn');
	}

	function setEnabled(on: boolean) {
		set('enabled', on ? '1' : '0');
		set('enable', null);
	}

	const withCurrent = (opts: string[], cur: unknown) => {
		const c = String(cur ?? '');
		return [...(c && !opts.includes(c) ? [c] : []), ...opts].map((v) => ({
			value: v,
			label: v,
		}));
	};
	const PROTOS = ['udp', 'udp4', 'udp6'];
	const protoOptions = $derived(
		withCurrent(
			[
				...PROTOS,
				...(isServer
					? ['tcp-server', 'tcp4-server', 'tcp6-server']
					: ['tcp-client', 'tcp4-client', 'tcp6-client']),
			],
			get('proto'),
		),
	);

	const note = (o: string) => (missing.includes(o) ? t('openvpn.file_missing') : undefined);
	const tabs = $derived(
		isFile
			? [
					{ id: 'general', label: t('openvpn.tab_general') },
					{ id: 'auth', label: t('openvpn.tab_auth') },
				]
			: [
					{ id: 'general', label: t('openvpn.tab_general') },
					{ id: 'network', label: t('openvpn.tab_network') },
					{ id: 'security', label: t('openvpn.tab_security') },
					{ id: 'routing', label: t('openvpn.tab_routing') },
					{ id: 'auth', label: t('openvpn.tab_auth') },
					{ id: 'advanced', label: t('openvpn.tab_advanced') },
				],
	);
	const COMPRESS = ['lz4', 'lz4-v2', 'lzo', 'stub', 'stub-v2'];
	const AUTHS = ['SHA256', 'SHA384', 'SHA512', 'SHA1', 'none'];
	const TOPOLOGIES = ['subnet', 'net30', 'p2p'];
	const TLS_MIN = ['1.2', '1.3'];
	const opts = (xs: string[]) => xs.map((v) => ({ value: v, label: v }));
</script>

<Tabs {tabs} bind:active={tab}>
	{#snippet children(id)}
		{#if id === 'general'}
			<Toggle
				label={t('openvpn.enabled')}
				checked={enabled}
				description={t('openvpn.enabled_help')}
				testid="openvpn-enabled"
				onchange={setEnabled}
			/>
			<Select
				label={t('openvpn.role')}
				value={role}
				options={[
					{ value: 'client', label: t('openvpn.role_client') },
					{ value: 'server', label: t('openvpn.role_server') },
					{ value: 'file', label: t('openvpn.role_file') },
					...(role === 'custom'
						? [{ value: 'custom', label: t('openvpn.role_custom') }]
						: []),
				]}
				description={t('openvpn.role_help')}
				testid="openvpn-role"
				onchange={setRole}
			/>
			{#if isFile}
				<TextField
					label={t('openvpn.config')}
					uci="openvpn.{name}.config"
					validate={(v) => absPath(v) ?? (v === '' ? 'validate.required' : null)}
					description={note('config') ?? t('openvpn.config_help')}
					testid="openvpn-config"
				/>
				{#if configs.length}
					<p class="text-sm">
						{t('openvpn.config_files', { files: configs.join(', ') })}
					</p>
				{/if}
				<TextField
					label={t('openvpn.dev')}
					uci="openvpn.{name}.dev"
					validate={device}
					description={t('openvpn.dev_override_help')}
					placeholder="tun0"
				/>
			{:else}
				<TextField
					label={t('openvpn.dev')}
					uci="openvpn.{name}.dev"
					validate={device}
					description={t('openvpn.dev_help')}
					placeholder="tun"
					testid="openvpn-dev"
				/>
				<Select
					label={t('openvpn.proto')}
					uci="openvpn.{name}.proto"
					options={protoOptions}
					placeholder="udp"
					testid="openvpn-proto"
				/>
				<TextField
					label={t('openvpn.verb')}
					uci="openvpn.{name}.verb"
					validate={verb}
					description={t('openvpn.verb_help')}
					placeholder="3"
				/>
			{/if}
		{:else if id === 'network'}
			{#if isServer}
				<TextField
					label={t('openvpn.port')}
					uci="openvpn.{name}.port"
					validate={port}
					placeholder="1194"
					testid="openvpn-port"
				/>
				<TextField
					label={t('openvpn.local')}
					uci="openvpn.{name}.local"
					validate={validators.ipaddr}
					description={t('openvpn.local_help')}
					testid="openvpn-local"
				/>
				<TextField
					label={t('openvpn.server')}
					uci="openvpn.{name}.server"
					validate={(v) => netMask(v) ?? (v === '' ? 'validate.required' : null)}
					description={t('openvpn.server_help')}
					placeholder="10.8.0.0 255.255.255.0"
					testid="openvpn-server"
				/>
				<Select
					label={t('openvpn.topology')}
					uci="openvpn.{name}.topology"
					options={opts(TOPOLOGIES)}
					placeholder="subnet"
					description={t('openvpn.topology_help')}
				/>
				<TextField
					label={t('openvpn.keepalive')}
					uci="openvpn.{name}.keepalive"
					validate={keepalive}
					description={t('openvpn.keepalive_help')}
					placeholder="10 120"
				/>
				<TextField
					label={t('openvpn.max_clients')}
					uci="openvpn.{name}.max_clients"
					validate={validators.integer(1, 65535)}
				/>
				<Toggle
					label={t('openvpn.client_to_client')}
					uci="openvpn.{name}.client_to_client"
				/>
				<Toggle
					label={t('openvpn.duplicate_cn')}
					uci="openvpn.{name}.duplicate_cn"
					description={t('openvpn.duplicate_cn_help')}
				/>
			{:else}
				<DynamicList
					label={t('openvpn.remote')}
					uci="openvpn.{name}.remote"
					validate={remote}
					description={t('openvpn.remote_help')}
					placeholder="vpn.example.net 1194"
					testid="openvpn-remote"
				/>
				<Toggle
					label={t('openvpn.remote_random')}
					uci="openvpn.{name}.remote_random"
					description={t('openvpn.remote_random_help')}
				/>
				<TextField
					label={t('openvpn.resolv_retry')}
					uci="openvpn.{name}.resolv_retry"
					validate={(v) =>
						v === 'infinite' || v === '' ? null : validators.integer(0, 86400)(v)}
					description={t('openvpn.resolv_retry_help')}
					placeholder="infinite"
				/>
				<Toggle
					label={t('openvpn.nobind')}
					uci="openvpn.{name}.nobind"
					description={t('openvpn.nobind_help')}
					testid="openvpn-nobind"
				/>
				<TextField
					label={t('openvpn.lport')}
					uci="openvpn.{name}.lport"
					validate={port}
					description={t('openvpn.lport_help')}
				/>
				<TextField
					label={t('openvpn.keepalive')}
					uci="openvpn.{name}.keepalive"
					validate={keepalive}
					description={t('openvpn.keepalive_help')}
					placeholder="10 120"
				/>
				<TextField
					label={t('openvpn.http_proxy')}
					uci="openvpn.{name}.http_proxy"
					description={t('openvpn.http_proxy_help')}
					placeholder="192.168.1.100 8080"
					validate={(v) =>
						v === '' || /^[^\s"'\\]+ \d{1,5}$/.test(v) ? null : 'openvpn.proxy_invalid'}
				/>
			{/if}
		{:else if id === 'security'}
			<TextField
				label={t('openvpn.ca')}
				uci="openvpn.{name}.ca"
				validate={absPath}
				description={note('ca') ?? t('openvpn.ca_help')}
				testid="openvpn-ca"
			/>
			<TextField
				label={t('openvpn.cert')}
				uci="openvpn.{name}.cert"
				validate={absPath}
				description={note('cert')}
				testid="openvpn-cert"
			/>
			<TextField
				label={t('openvpn.key')}
				uci="openvpn.{name}.key"
				validate={absPath}
				description={note('key') ?? t('openvpn.key_help')}
				testid="openvpn-key"
			/>
			{#if isServer}
				<TextField
					label={t('openvpn.dh')}
					uci="openvpn.{name}.dh"
					validate={(v) => (v === 'none' ? null : absPath(v))}
					description={note('dh') ?? t('openvpn.dh_help')}
					placeholder="none"
				/>
				<TextField
					label={t('openvpn.crl_verify')}
					uci="openvpn.{name}.crl_verify"
					validate={absPath}
					description={note('crl_verify')}
				/>
				<Select
					label={t('openvpn.verify_client_cert')}
					uci="openvpn.{name}.verify_client_cert"
					options={opts(['require', 'optional', 'none'])}
					placeholder="require"
				/>
			{:else}
				<Select
					label={t('openvpn.remote_cert_tls')}
					uci="openvpn.{name}.remote_cert_tls"
					options={[
						{ value: '', label: t('openvpn.none') },
						{ value: 'server', label: 'server' },
						{ value: 'client', label: 'client' },
					]}
					description={t('openvpn.remote_cert_tls_help')}
					placeholder={t('openvpn.none')}
				/>
			{/if}
			<TextField
				label={t('openvpn.tls_crypt')}
				uci="openvpn.{name}.tls_crypt"
				validate={absPath}
				description={note('tls_crypt') ?? t('openvpn.tls_crypt_help')}
				testid="openvpn-tls-crypt"
			/>
			<TextField
				label={t('openvpn.tls_auth')}
				uci="openvpn.{name}.tls_auth"
				validate={tlsAuth}
				description={note('tls_auth') ?? t('openvpn.tls_auth_help')}
				placeholder={isServer ? '/etc/openvpn/ta.key 0' : '/etc/openvpn/ta.key 1'}
			/>
			<Select
				label={t('openvpn.tls_version_min')}
				uci="openvpn.{name}.tls_version_min"
				options={opts(TLS_MIN)}
				placeholder={t('openvpn.default')}
			/>
			<DynamicList
				label={t('openvpn.data_ciphers')}
				uci="openvpn.{name}.data_ciphers"
				validate={identifier}
				description={t('openvpn.data_ciphers_help')}
				placeholder="AES-256-GCM"
				testid="openvpn-data-ciphers"
			/>
			<TextField
				label={t('openvpn.data_ciphers_fallback')}
				uci="openvpn.{name}.data_ciphers_fallback"
				validate={identifier}
				description={t('openvpn.data_ciphers_fallback_help')}
				placeholder="AES-256-CBC"
			/>
			<Select
				label={t('openvpn.auth')}
				uci="openvpn.{name}.auth"
				options={opts(AUTHS)}
				description={t('openvpn.auth_help')}
				placeholder={t('openvpn.default')}
			/>
			<Select
				label={t('openvpn.compress')}
				uci="openvpn.{name}.compress"
				options={[{ value: '', label: t('openvpn.none') }, ...opts(COMPRESS)]}
				description={t('openvpn.compress_help')}
				placeholder={t('openvpn.none')}
			/>
		{:else if id === 'routing'}
			{#if isServer}
				<DynamicList
					label={t('openvpn.push')}
					uci="openvpn.{name}.push"
					validate={pushOption}
					description={t('openvpn.push_help')}
					placeholder="route 192.168.10.0 255.255.255.0"
					testid="openvpn-push"
				/>
			{/if}
			<DynamicList
				label={t('openvpn.route')}
				uci="openvpn.{name}.route"
				validate={route}
				description={isServer ? t('openvpn.route_server_help') : t('openvpn.route_help')}
				placeholder="192.168.20.0 255.255.255.0"
				testid="openvpn-route"
			/>
			{#if !isServer}
				<Toggle
					label={t('openvpn.route_nopull')}
					uci="openvpn.{name}.route_nopull"
					description={t('openvpn.route_nopull_help')}
				/>
			{/if}
		{:else if id === 'auth'}
			<p class="text-sm">{t('openvpn.auth_help_text')}</p>
			<TextField
				label={t('openvpn.username')}
				uci="openvpn.{name}.username"
				autocomplete="off"
				testid="openvpn-username"
			/>
			<TextField
				label={t('openvpn.password')}
				uci="openvpn.{name}.password"
				type="password"
				autocomplete="new-password"
				testid="openvpn-password"
			/>
			<TextField
				label={t('openvpn.auth_user_pass')}
				uci="openvpn.{name}.auth_user_pass"
				validate={absPath}
				description={note('auth_user_pass') ?? t('openvpn.auth_user_pass_help')}
			/>
			<TextField
				label={t('openvpn.cert_password')}
				uci="openvpn.{name}.cert_password"
				type="password"
				autocomplete="new-password"
				description={t('openvpn.cert_password_help')}
			/>
		{:else if id === 'advanced'}
			<Toggle label={t('openvpn.persist_key')} uci="openvpn.{name}.persist_key" />
			<Toggle label={t('openvpn.persist_tun')} uci="openvpn.{name}.persist_tun" />
			<TextField
				label={t('openvpn.user')}
				uci="openvpn.{name}.user"
				validate={unixName}
				description={t('openvpn.user_help')}
				placeholder="nobody"
			/>
			<TextField
				label={t('openvpn.group')}
				uci="openvpn.{name}.group"
				validate={unixName}
				placeholder="nogroup"
			/>
			<TextField
				label={t('openvpn.mssfix')}
				uci="openvpn.{name}.mssfix"
				validate={validators.integer(0, 65535)}
			/>
			<TextField
				label={t('openvpn.tun_mtu')}
				uci="openvpn.{name}.tun_mtu"
				validate={validators.integer(68, 65535)}
			/>
			{#if !isServer}
				<Toggle
					label={t('openvpn.mute_replay_warnings')}
					uci="openvpn.{name}.mute_replay_warnings"
				/>
			{/if}
			<TextField
				label={t('openvpn.mute')}
				uci="openvpn.{name}.mute"
				validate={validators.integer(0, 1000)}
				description={t('openvpn.mute_help')}
			/>
		{/if}
	{/snippet}
</Tabs>
