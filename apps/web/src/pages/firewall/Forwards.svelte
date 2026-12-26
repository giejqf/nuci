<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Firewall → Port forwards (redirect sections, DNAT). -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import type { UciValue } from '@nuci/uci';
	import {
		Alert,
		asString,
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
	import { negatable, protoOptions, showProto, zoneOptions } from './options';
	import RuleCell from './RuleCell.svelte';

	let error = $state('');
	onMount(() => {
		uci.load('firewall').catch((e) => (error = errorText(e)));
	});
	/** Address and port; without a port of its own the external one is kept. */
	function target(ip: UciValue | undefined, s: string): string {
		const port = uci.get('firewall', s, 'dest_port') ?? uci.get('firewall', s, 'src_dport');
		const host = asString(ip);
		return `${host.includes(':') ? `[${host}]` : host || '—'}${port ? `:${asString(port)}` : ''}`;
	}
	const isDnat = (s: string) => (uci.get('firewall', s, 'target') ?? 'DNAT') === 'DNAT';
</script>

<Page
	title={t('firewall.forwards_title')}
	description={t('firewall.forwards_page_help')}
	readonly={!session.canWriteUci('firewall')}
>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if uci.isLoaded('firewall')}
		<Section>
			<SectionList
				config="firewall"
				type="redirect"
				testid="forwards"
				movable
				filter={isDnat}
				addLabel={t('firewall.add_forward')}
				editTitle={t('firewall.forward_rule')}
				defaults={{ target: 'DNAT', src: 'wan', dest: 'lan', proto: ['tcp', 'udp'] }}
				columns={[
					{ option: 'name', label: t('firewall.name') },
					{ option: 'proto', label: t('firewall.proto'), format: showProto },
					{ option: 'src_dport', mono: true, label: t('firewall.external_port') },
					{
						option: 'dest_ip',
						mono: true,
						label: t('firewall.internal_address'),
						format: target,
					},
					{ option: 'enabled', label: t('firewall.status') },
				]}
			>
				{#snippet cell(column, s, text)}<RuleCell
						option={column.option}
						section={s}
						{text}
					/>{/snippet}
				{#snippet editor(s)}
					<Fields>
						<TextField
							label={t('firewall.name')}
							uci="firewall.{s}.name"
							testid="fwd-name"
						/>
						<ListField
							label={t('firewall.proto')}
							uci="firewall.{s}.proto"
							options={protoOptions(false)}
						/>
						<Select
							label={t('firewall.src_zone')}
							uci="firewall.{s}.src"
							options={zoneOptions(uci)}
						/>
						<TextField
							label={t('firewall.external_port')}
							uci="firewall.{s}.src_dport"
							validate={validators.all(
								validators.required,
								negatable(validators.portRange),
							)}
							testid="fwd-src-dport"
						/>
						<Select
							label={t('firewall.dest_zone')}
							uci="firewall.{s}.dest"
							options={zoneOptions(uci)}
						/>
						<TextField
							label={t('firewall.internal_ip')}
							uci="firewall.{s}.dest_ip"
							validate={validators.all(validators.required, validators.ipaddr)}
							testid="fwd-dest-ip"
						/>
						<TextField
							label={t('firewall.internal_port')}
							uci="firewall.{s}.dest_port"
							validate={validators.portRange}
							description={t('firewall.internal_port_help')}
							testid="fwd-dest-port"
						/>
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
