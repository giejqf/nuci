<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		Fields,
		getNuciContext,
		ListField,
		Section,
		Select,
		Toggle,
	} from '@nuci/ui';

	let { networks }: { networks: string[] } = $props();
	const uci = getNuciContext().uci;
	const id = $derived(uci.sections('ipsec', 'ipsec')[0]?.['.name'] ?? '');
	const table = (v: string) =>
		/^([A-Za-z_][A-Za-z0-9_-]{0,30}|\d{1,10})$/.test(v) ? null : 'app.strongswan.err_table';
</script>

<Section title={t('app.strongswan.general')} description={t('app.strongswan.general_help')}>
	<Fields>
		<ListField
			label={t('app.strongswan.interfaces')}
			description={t('app.strongswan.interfaces_help')}
			uci="ipsec.{id}.interface"
			options={networks.map((name) => ({ value: name, label: name }))}
			testid="strongswan-interfaces"
		/>
		<Select
			label={t('app.strongswan.debug')}
			uci="ipsec.{id}.debug"
			options={['0', '1', '2', '3'].map((value) => ({
				value,
				label: t(`app.strongswan.debug_${value}`),
			}))}
			default="0"
			testid="strongswan-debug"
		/>
		<Toggle
			label={t('app.strongswan.routes')}
			description={t('app.strongswan.routes_help')}
			uci="ipsec.{id}.rtinstall_enabled"
			default={true}
			testid="strongswan-routes"
		/>
		<DynamicList
			label={t('app.strongswan.ignore_tables')}
			description={t('app.strongswan.ignore_tables_help')}
			uci="ipsec.{id}.ignore_routing_tables"
			validate={table}
		/>
	</Fields>
</Section>
