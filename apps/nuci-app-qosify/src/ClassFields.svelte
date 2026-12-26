<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Fields, getNuciContext, Select, validators } from '@nuci/ui';
	import FlowFields from './FlowFields.svelte';
	import { CODEPOINTS } from './validate';

	let { id }: { id: string } = $props();
	const uci = getNuciContext().uci;
	const options = CODEPOINTS.map((name) => ({ value: name, label: name }));
	// "value" stands for both directions; leaving both empty needs it.
	const both = $derived(String(uci.get('qosify', id, 'value') ?? ''));
	const needed = $derived(both ? undefined : validators.required);
</script>

<div class="flex flex-col gap-3">
	<Fields>
		<Select
			label={t('qosify.mark_down')}
			description={t('qosify.mark_help')}
			uci="qosify.{id}.ingress"
			{options}
			placeholder={both}
			validate={needed}
			testid="qosify-class-in"
		/>
		<Select
			label={t('qosify.mark_up')}
			uci="qosify.{id}.egress"
			{options}
			placeholder={both}
			validate={needed}
			testid="qosify-class-out"
		/>
	</Fields>
	<h4 class="mt-2 text-sm font-semibold">{t('qosify.flows')}</h4>
	<Fields><FlowFields at="qosify.{id}" /></Fields>
</div>
