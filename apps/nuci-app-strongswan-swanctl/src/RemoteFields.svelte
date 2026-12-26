<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		Fields,
		getNuciContext,
		ListField,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { list, proposalOptions } from './settings';
	import { attempts, duration, fileName, gateway, identity, presharedKey } from './validate';

	let { id }: { id: string } = $props();
	const uci = getNuciContext().uci;
	const at = $derived(`ipsec.${id}`);
	const method = $derived(String(uci.get('ipsec', id, 'authentication_method') ?? ''));
	const tunnels = $derived(
		uci.sections('ipsec', 'tunnel').map((s) => {
			const networks = list(s.remote_subnet).join(', ');
			return {
				value: s['.name'],
				label: networks ? `${s['.name']} (${networks})` : s['.name'],
			};
		}),
	);
	const proposals = $derived(proposalOptions(uci, false));
</script>

<div class="flex flex-col gap-3">
	<Fields>
		<TextField
			label={t('app.strongswan.gateway')}
			description={t('app.strongswan.gateway_help')}
			uci="{at}.gateway"
			placeholder="vpn.example.org"
			validate={validators.all(validators.required, gateway)}
			testid="strongswan-remote-gateway"
		/>
		<Select
			label={t('app.strongswan.keyexchange')}
			uci="{at}.keyexchange"
			options={[
				{ value: 'ikev2', label: 'IKEv2' },
				{ value: 'ikev1', label: 'IKEv1' },
				{ value: 'ike', label: t('app.strongswan.ike_any') },
			]}
			default="ikev2"
		/>
		<Toggle
			label={t('app.strongswan.enabled')}
			uci="{at}.enabled"
			default={false}
			testid="strongswan-remote-enabled"
		/>
	</Fields>
	<h4 class="mt-2 text-sm font-semibold">{t('app.strongswan.authentication')}</h4>
	<Fields>
		<Select
			label={t('app.strongswan.method')}
			uci="{at}.authentication_method"
			options={[
				{ value: 'psk', label: t('app.strongswan.method_psk') },
				{ value: 'pubkey', label: t('app.strongswan.method_pubkey') },
				...(method === 'eap-mschapv2'
					? [{ value: 'eap-mschapv2', label: 'EAP-MSCHAPv2' }]
					: []),
			]}
			validate={validators.required}
			testid="strongswan-remote-method"
		/>
		{#if method === 'psk'}
			<TextField
				label={t('app.strongswan.key')}
				description={t('app.strongswan.key_help')}
				uci="{at}.pre_shared_key"
				type="password"
				autocomplete="new-password"
				validate={validators.all(validators.required, presharedKey)}
				testid="strongswan-remote-key"
			/>
		{/if}
		<TextField
			label={t('app.strongswan.local_id')}
			description={t('app.strongswan.id_help')}
			uci="{at}.local_identifier"
			placeholder="router.example.org"
			validate={identity}
			testid="strongswan-remote-local-id"
		/>
		<TextField
			label={t('app.strongswan.remote_id')}
			uci="{at}.remote_identifier"
			placeholder="vpn.example.org"
			validate={identity}
			testid="strongswan-remote-remote-id"
		/>
		{#if method && method !== 'psk'}
			<TextField
				label={t('app.strongswan.local_cert')}
				description={t('app.strongswan.file_in', { path: '/etc/swanctl/x509' })}
				uci="{at}.local_cert"
				placeholder="router.pem"
				validate={fileName}
			/>
			<TextField
				label={t('app.strongswan.local_key')}
				description={t('app.strongswan.file_in', { path: '/etc/swanctl/private' })}
				uci="{at}.local_key"
				placeholder="router.key"
				validate={fileName}
			/>
			<TextField
				label={t('app.strongswan.ca_cert')}
				description={t('app.strongswan.file_in', { path: '/etc/swanctl/x509ca' })}
				uci="{at}.ca_cert"
				placeholder="ca.pem"
				validate={fileName}
			/>
		{/if}
	</Fields>
	<h4 class="mt-2 text-sm font-semibold">{t('app.strongswan.tunnels')}</h4>
	<Fields>
		<ListField
			label={t('app.strongswan.tunnels_used')}
			description={tunnels.length ? undefined : t('app.strongswan.no_tunnels')}
			uci="{at}.tunnel"
			options={tunnels}
			testid="strongswan-remote-tunnels"
		/>
		<ListField
			label={t('app.strongswan.proposals')}
			description={t(
				proposals.length ? 'app.strongswan.proposals_pick' : 'app.strongswan.no_proposals',
			)}
			uci="{at}.crypto_proposal"
			options={proposals}
			testid="strongswan-remote-proposals"
		/>
	</Fields>
	<h4 class="mt-2 text-sm font-semibold">{t('app.strongswan.advanced')}</h4>
	<Fields>
		<TextField
			label={t('app.strongswan.local_ip')}
			description={t('app.strongswan.local_ip_help')}
			uci="{at}.local_ip"
			validate={validators.ipaddr}
		/>
		<DynamicList
			label={t('app.strongswan.virtual_ip')}
			description={t('app.strongswan.virtual_ip_help')}
			uci="{at}.local_sourceip"
			placeholder="0.0.0.0"
			validate={validators.ipaddr}
		/>
		<TextField
			label={t('app.strongswan.dpd_delay')}
			description={t('app.strongswan.dpd_delay_help')}
			uci="{at}.dpddelay"
			placeholder="30s"
			validate={duration}
		/>
		<TextField
			label={t('app.strongswan.attempts')}
			description={t('app.strongswan.attempts_help')}
			uci="{at}.keyingtries"
			placeholder="3"
			validate={attempts}
		/>
		<TextField
			label={t('app.strongswan.rekey')}
			description={t('app.strongswan.duration_help')}
			uci="{at}.rekeytime"
			placeholder="4h"
			validate={duration}
		/>
		<Select
			label={t('app.strongswan.fragmentation')}
			uci="{at}.fragmentation"
			options={[
				{ value: 'yes', label: t('app.strongswan.fragmentation_yes') },
				{ value: 'accept', label: t('app.strongswan.fragmentation_accept') },
				{ value: 'force', label: t('app.strongswan.fragmentation_force') },
				{ value: 'no', label: t('app.strongswan.fragmentation_no') },
			]}
			default="yes"
		/>
		<Toggle
			label={t('app.strongswan.mobike')}
			description={t('app.strongswan.mobike_help')}
			uci="{at}.mobike"
			default={true}
		/>
		<Toggle
			label={t('app.strongswan.encap')}
			description={t('app.strongswan.encap_help')}
			uci="{at}.encap"
			default={false}
		/>
	</Fields>
</div>
