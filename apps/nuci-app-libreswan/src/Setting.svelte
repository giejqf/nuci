<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- One option of schema.json as the field its kind calls for. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		asString,
		DynamicList,
		getNuciContext,
		ListField,
		Select,
		TextField,
		Toggle,
	} from '@nuci/ui';
	import { check, checkList, HINTS, valueOf, words, type Field } from './validate';

	interface Props {
		field: Field;
		section: string;
		/** Names on offer for a reference: proposals, networks or tunnel interfaces. */
		names?: string[];
	}
	let { field: f, section, names = [] }: Props = $props();
	const uci = getNuciContext().uci;

	const ref = $derived(`libreswan.${section}.${f.key}`);
	const label = $derived(t(`lswan.field_${f.key}`));
	const hint = $derived(HINTS.includes(f.key) ? t(`lswan.hint_${f.key}`) : undefined);
	const testid = $derived(`lswan-field-${f.key}`);
	const stored = $derived(asString(uci.get('libreswan', section, f.key)));
	const fallback = $derived(words(valueOf(f, undefined)).join(', '));

	const named = (v: string) =>
		['auto', 'authby', 'debug', 'dpdaction'].includes(f.key)
			? t(`lswan.option_${v}`)
			: v.toUpperCase();
	/** The stock file writes `debug '0'`; the choice it means stands for it. */
	const options = $derived(
		f.kind === 'enum'
			? (f.options ?? []).map((v) => ({
					value: stored && valueOf(f, stored) === v ? stored : v,
					label: named(v),
				}))
			: [
					...(['interface', 'binding'].includes(f.kind)
						? [{ value: '', label: t('lswan.unset') }]
						: []),
					...(f.kind === 'choices' ? (f.options ?? []) : names).map((v) => ({
						value: v,
						label: v,
					})),
				],
	);
</script>

{#if f.kind === 'flag'}
	<Toggle {label} uci={ref} default={f.default === '1'} description={hint} {testid} />
{:else if f.kind === 'choices' || f.kind === 'references'}
	<div class="nuci-wide">
		<ListField
			{label}
			uci={ref}
			{options}
			validate={checkList(f)}
			description={!options.length ? t('lswan.no_proposals') : hint}
			{testid}
		/>
	</div>
{:else if f.kind === 'subnets' || f.kind === 'private'}
	<DynamicList
		{label}
		uci={ref}
		validate={check(f)}
		description={hint}
		placeholder={f.kind === 'subnets' ? '192.168.2.0/24' : '10.0.0.0/8'}
		{testid}
	/>
{:else if f.kind === 'enum' || f.kind === 'interface' || f.kind === 'binding'}
	<Select {label} uci={ref} {options} default={String(f.default)} description={hint} {testid} />
{:else}
	<TextField
		{label}
		uci={ref}
		type={f.kind === 'secret' ? 'password' : 'text'}
		autocomplete={f.kind === 'secret' ? 'new-password' : 'off'}
		placeholder={fallback}
		validate={check(f)}
		description={hint}
		{testid}
	/>
{/if}
