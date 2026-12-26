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
	import { proposalOptions } from './settings';
	import { duration, interfaceId, script } from './validate';

	let { id }: { id: string } = $props();
	const uci = getNuciContext().uci;
	const at = $derived(`ipsec.${id}`);
	const proposals = $derived(proposalOptions(uci, true));

	const network = (v: string) => (v === 'dynamic' ? null : validators.ipOrCidr(v));

	// The init script also takes the names of the former ipsec.conf.
	const FORMER: Record<string, Record<string, string>> = {
		startaction: { route: 'trap', add: 'none' },
		dpdaction: { hold: 'trap', restart: 'start' },
		closeaction: { hold: 'trap', restart: 'start', clear: 'none' },
	};
	function actions(option: string, values: string[]) {
		const stored = String(uci.get('ipsec', id, option) ?? '');
		return values
			.map((v) => (FORMER[option]?.[stored] === v ? stored : v))
			.map((value, i) => ({ value, label: t(`app.strongswan.${option}_${values[i]}`) }));
	}
</script>

<div class="flex flex-col gap-3">
	<Fields>
		<DynamicList
			label={t('app.strongswan.local_subnet')}
			description={t('app.strongswan.subnet_help')}
			uci="{at}.local_subnet"
			placeholder="192.168.1.0/24"
			validate={network}
			testid="strongswan-tunnel-local"
		/>
		<DynamicList
			label={t('app.strongswan.remote_subnet')}
			uci="{at}.remote_subnet"
			placeholder="10.0.0.0/24"
			validate={network}
			testid="strongswan-tunnel-remote"
		/>
		<ListField
			label={t('app.strongswan.proposals')}
			description={t(
				proposals.length
					? 'app.strongswan.proposals_pick'
					: 'app.strongswan.no_proposals_esp',
			)}
			uci="{at}.crypto_proposal"
			options={proposals}
			testid="strongswan-tunnel-proposals"
		/>
		<Select
			label={t('app.strongswan.startaction')}
			uci="{at}.startaction"
			options={actions('startaction', ['trap', 'start', 'none'])}
			default="trap"
			testid="strongswan-tunnel-start"
		/>
		<Select
			label={t('app.strongswan.dpdaction')}
			description={t('app.strongswan.dpdaction_help')}
			uci="{at}.dpdaction"
			options={actions('dpdaction', ['none', 'clear', 'trap', 'start'])}
			default="none"
			testid="strongswan-tunnel-dpd"
		/>
		<Select
			label={t('app.strongswan.closeaction')}
			uci="{at}.closeaction"
			options={actions('closeaction', ['none', 'trap', 'start'])}
			default="none"
		/>
	</Fields>
	<h4 class="mt-2 text-sm font-semibold">{t('app.strongswan.advanced')}</h4>
	<Fields>
		<TextField
			label={t('app.strongswan.rekey')}
			description={t('app.strongswan.duration_help')}
			uci="{at}.rekeytime"
			placeholder="1h"
			validate={duration}
		/>
		<TextField
			label={t('app.strongswan.if_id')}
			description={t('app.strongswan.if_id_help')}
			uci="{at}.if_id"
			validate={interfaceId}
		/>
		<TextField
			label={t('app.strongswan.updown')}
			description={t('app.strongswan.updown_help')}
			uci="{at}.updown"
			validate={script}
		/>
		<Select
			label={t('app.strongswan.hw_offload')}
			uci="{at}.hw_offload"
			options={[
				{ value: 'no', label: t('app.strongswan.offload_no') },
				{ value: 'auto', label: t('app.strongswan.offload_auto') },
				{ value: 'yes', label: t('app.strongswan.offload_yes') },
			]}
			default="no"
		/>
		<Toggle label={t('app.strongswan.ipcomp')} uci="{at}.ipcomp" default={false} />
	</Fields>
</div>
