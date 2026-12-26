<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	The fields of one OpenVPN instance (a section of /etc/config/openvpn),
	grouped in tabs by what the role needs. Every field is bound to the
	staged uci model; certificates and keys are file paths only.
-->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		DynamicList,
		Fields,
		getNuciContext,
		Select,
		Tabs,
		TextField,
		Toggle,
		validators,
		type Validator,
	} from '@nuci/ui';
	import { isEnabled, roleChange, roleOf, type Role } from './instance';
	import {
		absPath,
		device,
		httpProxy,
		identifier,
		keepalive,
		netMask,
		plainText,
		pushOption,
		remote,
		route,
		tlsAuth,
		unixName,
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
	const get = (o: string) => uci.get('openvpn', name, o);
	const set = (o: string, v: string | null) => uci.set('openvpn', name, o, v);

	const role = $derived(roleOf(get));
	const isServer = $derived(role === 'server');
	let tab = $state('general');

	function setRole(to: string) {
		const file = configs[0] && `/etc/openvpn/${configs[0]}`;
		for (const [o, v] of Object.entries(roleChange(get, to as Role, file))) set(o, v);
	}
	function setEnabled(on: boolean) {
		set('enabled', on ? '1' : '0');
		if (get('enable') !== undefined) set('enable', null);
	}

	const plain = (values: string[]) => values.map((v) => ({ value: v, label: v }));
	const optional = (values: string[]) => [
		{ value: '', label: t('openvpn.default') },
		...plain(values),
	];
	const protocols = $derived(
		(isServer
			? ['udp', 'udp4', 'udp6', 'tcp-server', 'tcp4-server', 'tcp6-server']
			: ['udp', 'udp4', 'udp6', 'tcp-client', 'tcp4-client', 'tcp6-client']
		).map((v) => ({
			value: v,
			label: `${v.slice(0, 3).toUpperCase()}${/\d/.test(v) ? ` (IPv${v[3]})` : ''}`,
		})),
	);
	const note = (o: string, hint?: string) =>
		missing.includes(o) ? t('openvpn.file_missing') : hint ? t(`openvpn.${hint}`) : undefined;
	const required = (rule: Validator) => validators.all(validators.required, rule);
	const tabs = $derived(
		(role === 'file'
			? ['general', 'auth']
			: ['general', 'network', 'security', 'routing', 'auth', 'advanced']
		).map((id) => ({ id, label: t(`openvpn.tab_${id}`) })),
	);
</script>

<Tabs {tabs} bind:active={tab}>
	{#snippet children(id)}
		{#if id === 'auth'}<Alert>{t('openvpn.auth_help_text')}</Alert>{/if}
		<Fields>
			{#if id === 'general'}
				<Select
					label={t('openvpn.role')}
					value={role}
					options={(role === 'custom'
						? ['client', 'server', 'file', 'custom']
						: ['client', 'server', 'file']
					).map((v) => ({ value: v, label: t(`openvpn.role_${v}`) }))}
					testid="openvpn-role"
					onchange={setRole}
				/>
				<Toggle
					label={t('openvpn.enabled')}
					checked={isEnabled(get)}
					testid="openvpn-enabled"
					onchange={setEnabled}
				/>
				{#if role === 'file'}
					<TextField
						label={t('openvpn.config')}
						uci="openvpn.{name}.config"
						validate={required(absPath)}
						description={note('config', 'config_help')}
						testid="openvpn-config"
					/>
					<TextField
						label={t('openvpn.dev')}
						uci="openvpn.{name}.dev"
						validate={device}
						description={t('openvpn.dev_override_help')}
						placeholder="tun0"
						testid="openvpn-dev"
					/>
				{:else}
					<TextField
						label={t('openvpn.dev')}
						uci="openvpn.{name}.dev"
						validate={required(device)}
						description={t('openvpn.dev_help')}
						placeholder="tun"
						testid="openvpn-dev"
					/>
					<Select
						label={t('openvpn.proto')}
						uci="openvpn.{name}.proto"
						options={protocols}
						placeholder="UDP"
						testid="openvpn-proto"
					/>
					<TextField
						label={t('openvpn.verb')}
						uci="openvpn.{name}.verb"
						validate={validators.integer(0, 11)}
						description={t('openvpn.verb_help')}
						placeholder="1"
						testid="openvpn-verb"
					/>
				{/if}
			{:else if id === 'network' && isServer}
				<TextField
					label={t('openvpn.port')}
					uci="openvpn.{name}.port"
					validate={validators.port}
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
				{#if get('server_bridge') === undefined}
					<TextField
						label={t('openvpn.server')}
						uci="openvpn.{name}.server"
						validate={required(netMask)}
						description={t('openvpn.server_help')}
						placeholder="10.8.0.0 255.255.255.0"
						testid="openvpn-server"
					/>
				{/if}
				<TextField
					label={t('openvpn.server_ipv6')}
					uci="openvpn.{name}.server_ipv6"
					validate={validators.cidr6}
					description={t('openvpn.server_ipv6_help')}
					placeholder="fd00:8::/64"
					testid="openvpn-server-ipv6"
				/>
				<Select
					label={t('openvpn.topology')}
					uci="openvpn.{name}.topology"
					options={plain(['subnet', 'p2p', 'net30'])}
					placeholder="subnet"
					description={t('openvpn.topology_help')}
					testid="openvpn-topology"
				/>
				<TextField
					label={t('openvpn.max_clients')}
					uci="openvpn.{name}.max_clients"
					validate={validators.integer(1, 65535)}
					testid="openvpn-max-clients"
				/>
				{@render keepaliveField()}
				<Toggle
					label={t('openvpn.client_to_client')}
					uci="openvpn.{name}.client_to_client"
					testid="openvpn-client-to-client"
				/>
				<Toggle
					label={t('openvpn.duplicate_cn')}
					uci="openvpn.{name}.duplicate_cn"
					testid="openvpn-duplicate-cn"
				/>
			{:else if id === 'network'}
				<DynamicList
					label={t('openvpn.remote')}
					uci="openvpn.{name}.remote"
					validate={remote}
					description={t('openvpn.remote_help')}
					placeholder="vpn.example.net 1194"
					testid="openvpn-remote"
				/>
				<TextField
					label={t('openvpn.resolv_retry')}
					uci="openvpn.{name}.resolv_retry"
					validate={(v) => (v === 'infinite' ? null : validators.integer(0, 86400)(v))}
					description={t('openvpn.resolv_retry_help')}
					placeholder="infinite"
					testid="openvpn-resolv-retry"
				/>
				<Toggle
					label={t('openvpn.remote_random')}
					uci="openvpn.{name}.remote_random"
					testid="openvpn-remote-random"
				/>
				<Toggle
					label={t('openvpn.nobind')}
					uci="openvpn.{name}.nobind"
					testid="openvpn-nobind"
				/>
				<TextField
					label={t('openvpn.lport')}
					uci="openvpn.{name}.lport"
					validate={validators.port}
					description={t('openvpn.lport_help')}
					testid="openvpn-lport"
				/>
				{@render keepaliveField()}
				<TextField
					label={t('openvpn.http_proxy')}
					uci="openvpn.{name}.http_proxy"
					validate={httpProxy}
					description={t('openvpn.http_proxy_help')}
					placeholder="192.168.1.100 8080"
					testid="openvpn-http-proxy"
				/>
			{:else if id === 'security'}
				{@render file('ca', 'ca_help')}
				{@render file('cert')}
				{@render file('key', 'key_help')}
				{#if isServer}
					<TextField
						label={t('openvpn.dh')}
						uci="openvpn.{name}.dh"
						validate={(v) => (v === 'none' ? null : absPath(v))}
						description={note('dh', 'dh_help')}
						placeholder="none"
						testid="openvpn-dh"
					/>
					{@render file('crl_verify')}
					<Select
						label={t('openvpn.verify_client_cert')}
						uci="openvpn.{name}.verify_client_cert"
						options={['require', 'optional', 'none'].map((v) => ({
							value: v,
							label: t(`openvpn.verify_${v}`),
						}))}
						placeholder={t('openvpn.verify_require')}
						testid="openvpn-verify-client-cert"
					/>
				{:else}
					<Select
						label={t('openvpn.remote_cert_tls')}
						uci="openvpn.{name}.remote_cert_tls"
						options={[
							{ value: '', label: t('openvpn.not_checked') },
							{ value: 'server', label: t('openvpn.cert_server') },
							{ value: 'client', label: t('openvpn.cert_client') },
						]}
						testid="openvpn-remote-cert-tls"
					/>
				{/if}
				{@render file('tls_crypt', 'tls_crypt_help')}
				{@render file('tls_crypt_v2', 'tls_crypt_v2_help')}
				<TextField
					label={t('openvpn.tls_auth')}
					uci="openvpn.{name}.tls_auth"
					validate={tlsAuth}
					description={note('tls_auth', 'tls_auth_help')}
					placeholder="/etc/openvpn/ta.key {isServer ? 0 : 1}"
					testid="openvpn-tls-auth"
				/>
				<Select
					label={t('openvpn.tls_version_min')}
					uci="openvpn.{name}.tls_version_min"
					options={optional(['1.2', '1.3'])}
					testid="openvpn-tls-version-min"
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
					testid="openvpn-data-ciphers-fallback"
				/>
				<Select
					label={t('openvpn.auth')}
					uci="openvpn.{name}.auth"
					options={optional(['SHA256', 'SHA384', 'SHA512', 'SHA1', 'none'])}
					description={t('openvpn.auth_help')}
					testid="openvpn-auth"
				/>
				<Select
					label={t('openvpn.compress')}
					uci="openvpn.{name}.compress"
					options={[
						{ value: '', label: t('openvpn.none') },
						...plain(['stub-v2', 'stub', 'lz4-v2', 'lz4', 'lzo']),
					]}
					description={t('openvpn.compress_help')}
					testid="openvpn-compress"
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
					description={t(isServer ? 'openvpn.route_server_help' : 'openvpn.route_help')}
					placeholder="192.168.20.0 255.255.255.0"
					testid="openvpn-route"
				/>
				{#if !isServer}
					<Toggle
						label={t('openvpn.route_nopull')}
						uci="openvpn.{name}.route_nopull"
						testid="openvpn-route-nopull"
					/>
				{/if}
			{:else if id === 'auth'}
				<TextField
					label={t('openvpn.username')}
					uci="openvpn.{name}.username"
					validate={plainText}
					autocomplete="off"
					testid="openvpn-username"
				/>
				<TextField
					label={t('openvpn.password')}
					uci="openvpn.{name}.password"
					type="password"
					validate={plainText}
					autocomplete="new-password"
					testid="openvpn-password"
				/>
				{@render file('auth_user_pass', 'auth_user_pass_help')}
				<TextField
					label={t('openvpn.cert_password')}
					uci="openvpn.{name}.cert_password"
					type="password"
					validate={plainText}
					autocomplete="new-password"
					description={t('openvpn.cert_password_help')}
					testid="openvpn-cert-password"
				/>
			{:else if id === 'advanced'}
				<TextField
					label={t('openvpn.user')}
					uci="openvpn.{name}.user"
					validate={unixName}
					description={t('openvpn.user_help')}
					placeholder="nobody"
					testid="openvpn-user"
				/>
				<TextField
					label={t('openvpn.group')}
					uci="openvpn.{name}.group"
					validate={unixName}
					placeholder="nogroup"
					testid="openvpn-group"
				/>
				<TextField
					label={t('openvpn.tun_mtu')}
					uci="openvpn.{name}.tun_mtu"
					validate={validators.integer(68, 65535)}
					placeholder="1500"
					testid="openvpn-tun-mtu"
				/>
				<TextField
					label={t('openvpn.mssfix')}
					uci="openvpn.{name}.mssfix"
					validate={validators.integer(0, 65535)}
					description={t('openvpn.mssfix_help')}
					testid="openvpn-mssfix"
				/>
				<TextField
					label={t('openvpn.mute')}
					uci="openvpn.{name}.mute"
					validate={validators.integer(0, 1000)}
					description={t('openvpn.mute_help')}
					testid="openvpn-mute"
				/>
				<Toggle
					label={t('openvpn.persist_tun')}
					uci="openvpn.{name}.persist_tun"
					testid="openvpn-persist-tun"
				/>
				<Toggle
					label={t('openvpn.disable_dco')}
					uci="openvpn.{name}.disable_dco"
					testid="openvpn-disable-dco"
				/>
			{/if}
		</Fields>
	{/snippet}
</Tabs>

{#snippet file(option: string, hint?: string)}
	<TextField
		label={t(`openvpn.${option}`)}
		uci="openvpn.{name}.{option}"
		validate={absPath}
		description={note(option, hint)}
		testid="openvpn-{option.replaceAll('_', '-')}"
	/>
{/snippet}

{#snippet keepaliveField()}
	<TextField
		label={t('openvpn.keepalive')}
		uci="openvpn.{name}.keepalive"
		validate={keepalive}
		description={t('openvpn.keepalive_help')}
		placeholder="10 120"
		testid="openvpn-keepalive"
	/>
{/snippet}
