<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- How single connections move to another class; the same for all traffic and for one class. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { TextField, validators } from '@nuci/ui';
	import ClassSelect from './ClassSelect.svelte';

	/** uci reference of the section, e.g. "qosify.voice" */
	let { at }: { at: string } = $props();
	const number = validators.integer(0, 1_000_000);
</script>

<ClassSelect
	label={t('qosify.dscp_prio')}
	description={t('qosify.dscp_prio_help')}
	uci="{at}.dscp_prio"
	testid="qosify-dscp-prio"
/>
<TextField
	label={t('qosify.prio_len')}
	description={t('qosify.prio_len_help')}
	uci="{at}.prio_max_avg_pkt_len"
	validate={number}
	testid="qosify-prio-len"
/>
<ClassSelect
	label={t('qosify.dscp_bulk')}
	description={t('qosify.dscp_bulk_help')}
	uci="{at}.dscp_bulk"
/>
<TextField
	label={t('qosify.bulk_pps')}
	description={t('qosify.bulk_pps_help')}
	uci="{at}.bulk_trigger_pps"
	validate={number}
/>
<TextField
	label={t('qosify.bulk_timeout')}
	description={t('qosify.bulk_timeout_help')}
	uci="{at}.bulk_trigger_timeout"
	validate={number}
/>
