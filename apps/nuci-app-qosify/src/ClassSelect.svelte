<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	A class for some traffic. "+voice" assigns it only to packets whose sender
	did not mark them. qosify refuses the whole configuration for a name it
	does not know, so the classes are offered instead of typed.
-->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { getNuciContext, Select } from '@nuci/ui';
	import { CODEPOINTS } from './validate';

	interface Props {
		label: string;
		description?: string;
		uci: string;
		testid?: string;
	}
	let { label, description, uci: ref, testid }: Props = $props();
	const uci = getNuciContext().uci;
	const classes = $derived(uci.sections('qosify', 'class').map((s) => s['.name']));
</script>

<Select
	{label}
	{description}
	uci={ref}
	options={[
		{ value: '', label: t('qosify.unchanged') },
		...classes.map((name) => ({ value: name, label: name })),
		...classes.map((name) => ({
			value: `+${name}`,
			label: t('qosify.if_unmarked', { name }),
		})),
		...CODEPOINTS.map((name) => ({ value: name, label: name })),
	]}
	{testid}
/>
