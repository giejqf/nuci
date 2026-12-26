<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Firewall → NAT rules (fw4 `nat` sections: SNAT / MASQUERADE / ACCEPT). -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		errorText,
		Fields,
		ListField,
		Loading,
		Page,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import { familyOptions, negatable, oneAddress, protoOptions, zoneOptions } from './options';
	import RuleCell from './RuleCell.svelte';

	let error = $state('');
	onMount(() => {
		uci.load('firewall').catch((e) => (error = errorText(e)));
	});
	const targets = () =>
		['SNAT', 'MASQUERADE', 'ACCEPT'].map((x) => ({
			value: x,
			label: t(`firewall.nat_target.${x}`),
		}));
</script>

<Page
	title={t('firewall.nat_title')}
	description={t('firewall.nat_help')}
	readonly={!session.canWriteUci('firewall')}
>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if uci.isLoaded('firewall')}
		<Section>
			<SectionList
				config="firewall"
				type="nat"
				testid="nat"
				movable
				addLabel={t('firewall.add_nat')}
				editTitle={t('firewall.nat_rule')}
				defaults={{ src: 'wan', target: 'MASQUERADE', proto: 'all' }}
				columns={[
					{ option: 'name', label: t('firewall.name') },
					{ option: 'src', label: t('firewall.outbound_zone') },
					{ option: 'src_ip', mono: true, label: t('firewall.src_ip') },
					{ option: 'dest_ip', mono: true, label: t('firewall.dest_ip') },
					{
						option: 'target',
						label: t('firewall.action'),
						format: (v) => (v ? t(`firewall.nat_target.${String(v)}`) : '—'),
					},
					{ option: 'snat_ip', mono: true, label: t('firewall.snat_ip') },
					{ option: 'enabled', label: t('firewall.status') },
				]}
			>
				{#snippet cell(column, s, text)}<RuleCell
						option={column.option}
						section={s}
						{text}
					/>{/snippet}
				{#snippet editor(s)}
					{@const target = String(uci.get('firewall', s, 'target') ?? 'MASQUERADE')}
					<Fields>
						<TextField
							label={t('firewall.name')}
							uci="firewall.{s}.name"
							testid="nat-name"
						/>
						<Select
							label={t('firewall.family_label')}
							uci="firewall.{s}.family"
							options={familyOptions()}
						/>
						<ListField
							label={t('firewall.proto')}
							uci="firewall.{s}.proto"
							options={[
								{ value: 'all', label: t('firewall.proto_all') },
								...protoOptions(true),
							]}
							description={t('firewall.proto_all_help')}
						/>
						<Select
							label={t('firewall.outbound_zone')}
							uci="firewall.{s}.src"
							options={zoneOptions(uci)}
						/>
						<TextField
							label={t('firewall.src_ip')}
							uci="firewall.{s}.src_ip"
							validate={oneAddress}
							testid="nat-src-ip"
						/>
						<TextField
							label={t('firewall.dest_ip')}
							uci="firewall.{s}.dest_ip"
							validate={oneAddress}
						/>
						<TextField
							label={t('firewall.dest_port')}
							uci="firewall.{s}.dest_port"
							validate={negatable(validators.portRange)}
						/>
						<Select
							label={t('firewall.action')}
							uci="firewall.{s}.target"
							options={targets()}
							testid="nat-target"
						/>
						{#if target === 'SNAT'}
							<TextField
								label={t('firewall.snat_ip')}
								uci="firewall.{s}.snat_ip"
								validate={validators.all(validators.required, validators.ipaddr)}
								testid="nat-snat-ip"
							/>
							<TextField
								label={t('firewall.snat_port')}
								uci="firewall.{s}.snat_port"
								validate={validators.portRange}
							/>
						{/if}
						<Toggle
							label={t('firewall.enabled')}
							uci="firewall.{s}.enabled"
							default={true}
						/>
					</Fields>
				{/snippet}
			</SectionList>
		</Section>
	{:else if !error}
		<Loading />
	{/if}
</Page>
