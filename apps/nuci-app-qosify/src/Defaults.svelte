<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What applies to traffic that no rule matches (the "defaults" section). -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { DynamicList, Fields, getNuciContext, Section, TextField, validators } from '@nuci/ui';
	import ClassSelect from './ClassSelect.svelte';
	import FlowFields from './FlowFields.svelte';
	import { ruleFile } from './validate';

	const uci = getNuciContext().uci;
	const id = $derived(uci.sections('qosify', 'defaults')[0]?.['.name']);
</script>

{#if id}
	<Section title={t('qosify.defaults')} description={t('qosify.defaults_help')}>
		<Fields>
			<ClassSelect
				label={t('qosify.default_tcp')}
				uci="qosify.{id}.dscp_default_tcp"
				testid="qosify-default-tcp"
			/>
			<ClassSelect label={t('qosify.default_udp')} uci="qosify.{id}.dscp_default_udp" />
			<ClassSelect label={t('qosify.icmp')} uci="qosify.{id}.dscp_icmp" />
			<TextField
				label={t('qosify.timeout')}
				description={t('qosify.timeout_help')}
				uci="qosify.{id}.timeout"
				validate={validators.integer(1, 31_536_000)}
			/>
			<DynamicList
				label={t('qosify.files')}
				description={t('qosify.files_help')}
				uci="qosify.{id}.defaults"
				placeholder="/etc/qosify/*.conf"
				validate={ruleFile}
			/>
		</Fields>
	</Section>
	<Section title={t('qosify.flows')} description={t('qosify.flows_help')}>
		<Fields><FlowFields at="qosify.{id}" /></Fields>
	</Section>
{/if}
