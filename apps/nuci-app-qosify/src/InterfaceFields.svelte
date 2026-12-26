<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The shaper of one network interface ("interface") or device ("device"). -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Fields, getNuciContext, Select, TextField, Toggle, validators } from '@nuci/ui';
	import { bandwidth, cakeOptions, device } from './validate';

	interface Props {
		id: string;
		type: 'interface' | 'device';
		networks: string[];
	}
	let { id, type, networks }: Props = $props();
	const uci = getNuciContext().uci;
	const at = $derived(`qosify.${id}`);
	const overhead = $derived(String(uci.get('qosify', id, 'overhead_type') ?? ''));
	// "bandwidth" holds for both directions where none of their own is set.
	const both = $derived(String(uci.get('qosify', id, 'bandwidth') ?? ''));

	const plain = (values: string[]) => values.map((value) => ({ value, label: value }));
	const MODES = ['diffserv4', 'diffserv3', 'diffserv8', 'besteffort', 'precedence'];
	const PRESETS = [
		...['ethernet', 'docsis', 'pppoe-ptm', 'bridged-ptm', 'pppoe-vcmux', 'pppoe-llcsnap'],
		...['pppoa-vcmux', 'pppoa-llc', 'bridged-vcmux', 'bridged-llcsnap', 'ipoa-vcmux'],
		'ipoa-llcsnap',
	];
</script>

<div class="flex flex-col gap-3">
	<Fields>
		{#if type === 'interface'}
			<Select
				label={t('qosify.interface')}
				uci="{at}.name"
				options={plain(networks)}
				validate={validators.required}
				testid="qosify-interface-name"
			/>
		{:else}
			<TextField
				label={t('qosify.device')}
				uci="{at}.name"
				placeholder="eth1"
				validate={validators.all(validators.required, device)}
				testid="qosify-device-name"
			/>
		{/if}
		<Toggle
			label={t('qosify.enabled')}
			uci="{at}.disabled"
			on="0"
			off="1"
			default={true}
			testid="qosify-{type}-enabled"
		/>
		<TextField
			label={t('qosify.download')}
			description={t('qosify.bandwidth_help')}
			uci="{at}.bandwidth_down"
			placeholder={both || '95mbit'}
			validate={bandwidth}
			testid="qosify-{type}-down"
		/>
		<TextField
			label={t('qosify.upload')}
			uci="{at}.bandwidth_up"
			placeholder={both || '38mbit'}
			validate={bandwidth}
			testid="qosify-{type}-up"
		/>
		<Toggle label={t('qosify.shape_down')} uci="{at}.ingress" default={true} />
		<Toggle label={t('qosify.shape_up')} uci="{at}.egress" default={true} />
		<Toggle
			label={t('qosify.autorate')}
			description={t('qosify.autorate_help')}
			uci="{at}.autorate_ingress"
			default={false}
		/>
	</Fields>
	<h4 class="mt-2 text-sm font-semibold">{t('qosify.fairness')}</h4>
	<Fields>
		<Select
			label={t('qosify.mode')}
			description={t('qosify.mode_help')}
			uci="{at}.mode"
			options={plain(MODES)}
			default="diffserv4"
		/>
		<Toggle
			label={t('qosify.host_isolate')}
			description={t('qosify.host_isolate_help')}
			uci="{at}.host_isolate"
			default={true}
		/>
		<Toggle
			label={t('qosify.nat')}
			description={t('qosify.nat_help')}
			uci="{at}.nat"
			default={type === 'interface'}
		/>
	</Fields>
	<h4 class="mt-2 text-sm font-semibold">{t('qosify.overhead')}</h4>
	<Fields>
		<Select
			label={t('qosify.link')}
			description={t('qosify.link_help')}
			uci="{at}.overhead_type"
			options={[
				{ value: '', label: t('qosify.link_none') },
				{ value: 'none', label: t('qosify.link_none') },
				{ value: 'conservative', label: t('qosify.link_conservative') },
				{ value: 'manual', label: t('qosify.link_manual') },
				...plain(PRESETS),
			].filter((o) => (overhead === 'none' ? o.value !== '' : o.value !== 'none'))}
			testid="qosify-{type}-overhead"
		/>
		<Select
			label={t('qosify.vlan')}
			uci="{at}.overhead_vlan"
			options={[
				{ value: '', label: t('qosify.vlan_none') },
				{ value: '1', label: t('qosify.vlan_one') },
				{ value: '2', label: t('qosify.vlan_two') },
			]}
		/>
		{#if overhead === 'manual'}
			<TextField
				label={t('qosify.overhead_bytes')}
				uci="{at}.overhead"
				placeholder="44"
				validate={validators.integer(-64, 256)}
				testid="qosify-{type}-overhead-bytes"
			/>
			<Select
				label={t('qosify.encap')}
				uci="{at}.overhead_encap"
				options={[
					{ value: '', label: t('qosify.encap_none') },
					{ value: 'atm', label: 'ATM (ADSL)' },
					{ value: 'ptm', label: 'PTM (VDSL)' },
				]}
			/>
		{/if}
		<TextField
			label={t('qosify.mpu')}
			uci="{at}.overhead_mpu"
			validate={validators.integer(0, 256)}
		/>
	</Fields>
	<h4 class="mt-2 text-sm font-semibold">{t('qosify.options_title')}</h4>
	<Fields>
		<TextField
			label={t('qosify.options')}
			description={t('qosify.options_help')}
			uci="{at}.options"
			placeholder="rtt 50ms"
			validate={cakeOptions}
			testid="qosify-{type}-options"
		/>
		<TextField
			label={t('qosify.options_down')}
			uci="{at}.ingress_options"
			validate={cakeOptions}
		/>
		<TextField
			label={t('qosify.options_up')}
			uci="{at}.egress_options"
			placeholder="ack-filter"
			validate={cakeOptions}
		/>
	</Fields>
</div>
