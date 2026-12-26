<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- One setting of the Keepalived schema, bound to its uci option. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		getNuciContext,
		ListField,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { hints, label as textOf, named, native, onByDefault } from './layout';
	import { entryNames, inUse } from './references';
	import { listRule, rule, schema, shown, type Field } from './validate';

	interface Props {
		kind: string;
		/** uci section */
		id: string;
		name: string;
	}
	let { kind, id, name }: Props = $props();

	const uci = getNuciContext().uci;
	const field = $derived(schema[kind]!.find((f) => f.key === name) as Field);
	const read = (key: string) => String(uci.get('keepalived', id, key) ?? '');

	const ref = $derived(`keepalived.${id}.${name}`);
	const testid = $derived(`keepalived-field-${name}`);
	const text = $derived(textOf(kind, name));
	const label = $derived(t(`keepalived.field_${text}`));
	const used = $derived(name === 'name' && inUse(uci, kind, read('name')));
	const hint = $derived(
		used
			? t('keepalived.name_in_use')
			: hints.has(text)
				? t(`keepalived.hint_${text}`)
				: undefined,
	);
	const choices = $derived(field.ref ? entryNames(uci, field.ref) : []);
	const nothing = $derived(
		field.ref && choices.length === 0
			? t('keepalived.no_choices', { kind: t(`keepalived.kind_${field.ref}`) })
			: undefined,
	);
	const option = (value: string) => ({
		value,
		label: named.has(value) ? t(`keepalived.choice_${value}`) : value,
	});

	/** Other entries refer to this name, so it has to be unique. */
	const unique = (v: string) =>
		uci
			.sections('keepalived', kind)
			.some((s) => s['.name'] !== id && String(s.name ?? '') === v)
			? 'validate.name_taken'
			: null;
</script>

{#if shown(kind, field, read)}
	{#if field.kind === 'bool'}
		<Toggle {label} description={hint} uci={ref} default={onByDefault.has(name)} {testid} />
	{:else if field.kind === 'flag'}
		<!-- keepalived takes any value as "on", also 0: off removes the option. -->
		<Toggle {label} description={hint} uci={ref} off="" {testid} />
	{:else if field.kind === 'list' && field.ref}
		<ListField
			{label}
			description={nothing ?? hint}
			uci={ref}
			options={choices}
			validate={listRule(kind, field)}
			{testid}
		/>
	{:else if field.kind === 'list'}
		<DynamicList {label} description={hint} uci={ref} validate={rule(kind, field)} {testid} />
	{:else if field.ref}
		<Select
			{label}
			description={nothing ?? hint}
			uci={ref}
			options={choices}
			validate={rule(kind, field)}
			{testid}
		/>
	{:else if field.kind === 'enum'}
		<Select
			{label}
			description={hint}
			uci={ref}
			default={native[name]}
			options={[
				...(native[name] ? [] : [{ value: '', label: t('keepalived.default') }]),
				...(field.choices ?? []).map(option),
			]}
			{testid}
		/>
	{:else}
		<TextField
			{label}
			description={hint}
			uci={ref}
			type={field.kind === 'password' ? 'password' : 'text'}
			autocomplete={field.kind === 'password' ? 'new-password' : undefined}
			placeholder={native[name]}
			readonly={used}
			validate={name === 'name'
				? validators.all(rule(kind, field), unique)
				: rule(kind, field)}
			{testid}
		/>
	{/if}
{/if}
