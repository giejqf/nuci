<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- One native setting of the shared schema as a form field. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Select, TextField, Toggle, validators, type Validator } from '@nuci/ui';
	import { fields, validatorOf } from './validate';

	interface Props {
		/** The section to edit. */
		id: string;
		name: string;
		/** The entry cannot be left empty. */
		required?: boolean;
		description?: string;
		/** Choices of a setting that refers to something on the router. */
		options?: string[];
		validate?: Validator;
		onchange?: (value: string) => void;
	}
	let { id, name, required, description, options, validate, onchange }: Props = $props();

	const field = $derived(fields.find((f) => f.key === name)!);
	const label = $derived(t(`bst.field_${name}`));
	const uci = $derived(`basicstation.${id}.${name}`);
	const testid = $derived(`bst-field-${name}`);
	const choices = $derived(options ?? field.options ?? []);
	const check = $derived(
		validators.all(
			...(required || field.required ? [validators.required] : []),
			validatorOf(field) ?? (() => null),
		),
	);
	const text = (value: string) =>
		['cred', 'mode', 'clksrc'].includes(name) ? t(`bst.option_${name}_${value}`) : value;
</script>

{#if field.kind === 'flag'}
	<Toggle {label} {description} {uci} default={field.default === '1'} {testid} />
{:else if choices.length || options}
	<Select
		{label}
		{description}
		{uci}
		options={choices.map((value) => ({ value, label: text(value) }))}
		placeholder={field.default}
		default={choices.includes(field.default) ? field.default : undefined}
		{validate}
		{onchange}
		{testid}
	/>
{:else}
	<TextField
		{label}
		{description}
		{uci}
		type={field.kind === 'token' ? 'password' : 'text'}
		autocomplete="off"
		placeholder={field.default}
		validate={check}
		{testid}
	/>
{/if}
