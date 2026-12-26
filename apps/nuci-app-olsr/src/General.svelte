<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The `olsrd` section of one daemon's configuration. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Fields,
		getNuciContext,
		Section,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import type { Target } from './api';
	import * as v from './validate';

	let { cfg, ipip }: { cfg: Target; ipip: boolean } = $props();
	const uci = getNuciContext().uci;
	const v6 = $derived(cfg === 'olsrd6');
	const id = $derived(uci.sections(cfg, 'olsrd')[0]?.['.name']);
	const at = $derived(`${cfg}.${id}`);
	const get = (option: string) => String(uci.get(cfg, id ?? '', option) ?? '');
	const { integer } = validators;

	const levels = (...values: string[]) => values.map((value) => ({ value, label: value }));
</script>

{#if !id}
	<Alert kind="warning">
		{t('olsr.no_section')}
		{#snippet actions()}
			<Button
				size="xs"
				onclick={() => uci.add(cfg, 'olsrd', undefined, v6 ? { IpVersion: '6' } : {})}
				>{t('olsr.create_section')}</Button
			>
		{/snippet}
	</Alert>
{:else}
	{#if get('config_file')}
		<Alert kind="warning">{t('olsr.config_file_active', { file: get('config_file') })}</Alert>
	{/if}
	<Section title={t('olsr.general')}>
		<Fields>
			<TextField
				label={t('olsr.main_ip')}
				uci="{at}.MainIp"
				validate={v6 ? validators.ipv6 : validators.ipv4}
				placeholder={t('olsr.automatic')}
				description={t('olsr.main_ip_help')}
			/>
			<TextField
				label={t('olsr.willingness')}
				uci="{at}.Willingness"
				type="number"
				validate={integer(0, 7)}
				placeholder="3"
				description={t('olsr.willingness_help')}
				testid="olsr-willingness"
			/>
			<Select
				label={t('olsr.fib_metric')}
				uci="{at}.FIBMetric"
				default="flat"
				options={[
					{ value: 'flat', label: t('olsr.metric_flat') },
					{ value: 'correct', label: t('olsr.metric_correct') },
					{ value: 'approx', label: t('olsr.metric_approx') },
				]}
				testid="olsr-fib-metric"
			/>
			<TextField
				label={t('olsr.debug_level')}
				uci="{at}.DebugLevel"
				type="number"
				validate={integer(0, 9)}
				placeholder="0"
				description={t('olsr.debug_level_help')}
			/>
			<Toggle
				label={t('olsr.allow_no_int')}
				uci="{at}.AllowNoInt"
				on="yes"
				off="no"
				default={true}
				description={t('olsr.allow_no_int_help')}
			/>
			<TextField
				label={t('olsr.config_file')}
				uci="{at}.config_file"
				validate={v.path}
				placeholder="/etc/{cfg}.conf"
				description={t('olsr.config_file_help')}
			/>
		</Fields>
	</Section>
	<Section title={t('olsr.link_quality')}>
		<Fields>
			<Select
				label={t('olsr.lq_level')}
				uci="{at}.LinkQualityLevel"
				default="2"
				options={[
					{ value: '2', label: t('olsr.lq_on') },
					{ value: '0', label: t('olsr.lq_off') },
				]}
			/>
			<Select
				label={t('olsr.lq_algo')}
				uci="{at}.LinkQualityAlgorithm"
				options={[
					{ value: '', label: t('olsr.default') },
					...levels('etx_ff', 'etx_ffeth', 'etx_float', 'etx_fpm'),
				]}
				description={t('olsr.lq_algo_help')}
			/>
			<TextField
				label={t('olsr.lq_aging')}
				uci="{at}.LinkQualityAging"
				validate={v.decimal(0.01, 1)}
				placeholder="0.05"
				description={t('olsr.lq_aging_help')}
			/>
			<Toggle
				label={t('olsr.lq_fisheye')}
				uci="{at}.LinkQualityFishEye"
				default={true}
				description={t('olsr.lq_fisheye_help')}
			/>
			<Select
				label={t('olsr.tc_redundancy')}
				uci="{at}.TcRedundancy"
				default="2"
				options={[
					{ value: '0', label: t('olsr.tc_0') },
					{ value: '1', label: t('olsr.tc_1') },
					{ value: '2', label: t('olsr.tc_2') },
				]}
			/>
			<TextField
				label={t('olsr.mpr_coverage')}
				uci="{at}.MprCoverage"
				type="number"
				validate={integer(1, 20)}
				placeholder="7"
				description={t('olsr.mpr_coverage_help')}
			/>
			<TextField
				label={t('olsr.pollrate')}
				uci="{at}.Pollrate"
				validate={v.decimal(0.01, 9.99)}
				placeholder="0.05"
				testid="olsr-pollrate"
			/>
			<TextField
				label={t('olsr.nic_poll')}
				uci="{at}.NicChgsPollInt"
				validate={v.decimal(1, 100)}
				placeholder="2.5"
			/>
		</Fields>
	</Section>
	<Section title={t('olsr.smartgw')} description={t('olsr.smartgw_help')}>
		{#if get('SmartGateway') === 'yes'}
			{#if !ipip}<Alert kind="warning">{t('olsr.no_ipip')}</Alert>{/if}
			<Alert>{t('olsr.smartgw_firewall')}</Alert>
		{/if}
		<Fields>
			<Toggle
				label={t('olsr.sgw_enable')}
				uci="{at}.SmartGateway"
				on="yes"
				off="no"
				testid="olsr-smartgw"
			/>
			{#if get('SmartGateway') === 'yes'}
				<Toggle
					label={t('olsr.sgw_allow_nat')}
					uci="{at}.SmartGatewayAllowNAT"
					on="yes"
					off="no"
					default={true}
				/>
				<Select
					label={t('olsr.sgw_uplink')}
					uci="{at}.SmartGatewayUplink"
					default="both"
					options={[
						{ value: 'both', label: t('olsr.uplink_both') },
						{ value: 'ipv4', label: 'IPv4' },
						{ value: 'ipv6', label: 'IPv6' },
						{ value: 'none', label: t('olsr.uplink_none') },
					]}
				/>
				<Toggle
					label={t('olsr.sgw_uplink_nat')}
					uci="{at}.SmartGatewayUplinkNAT"
					on="yes"
					off="no"
					default={true}
				/>
				<TextField
					label={t('olsr.sgw_speed')}
					uci="{at}.SmartGatewaySpeed"
					validate={v.speedPair}
					placeholder="128 1024"
					description={t('olsr.sgw_speed_help')}
				/>
				{#if v6}
					<TextField
						label={t('olsr.sgw_prefix')}
						uci="{at}.SmartGatewayPrefix"
						validate={validators.cidr6}
						placeholder="2001:db8::/48"
					/>
				{/if}
			{/if}
		</Fields>
	</Section>
{/if}
