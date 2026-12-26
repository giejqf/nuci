<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The entries of one section type: a list, and a dialog with the fields in groups. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Fields, getNuciContext, Section, SectionList } from '@nuci/ui';
	import { columns, defaults, groups, label, mono, onByDefault } from './layout';
	import { entryLabel, inUse, list } from './references';
	import SchemaField from './SchemaField.svelte';
	import { schema, shown } from './validate';

	let { kind }: { kind: string } = $props();
	const uci = getNuciContext().uci;
	const read = (id: string) => (key: string) => String(uci.get('keepalived', id, key) ?? '');

	function text(key: string, value: unknown): string {
		const field = schema[kind]!.find((f) => f.key === key);
		if (field?.kind === 'bool') {
			const on = value === undefined ? onByDefault.has(key) : value !== '0';
			return t(on ? 'keepalived.yes' : 'keepalived.no');
		}
		if (field?.kind === 'list') {
			const names = list(value);
			return (
				(field.ref ? names.map((n) => entryLabel(uci, field.ref!, n)) : names).join(', ') ||
				'—'
			);
		}
		if (key === 'lb_algo') return t(`keepalived.choice_${String(value ?? 'rr')}`);
		return String(value ?? '') || '—';
	}

	/** Leave out a group whose fields all depend on something not chosen. */
	const visible = (id: string) =>
		groups[kind]!.filter((group) =>
			group.fields.some((name) =>
				shown(
					kind,
					schema[kind]!.find((f) => f.key === name)!,
					read(id),
				),
			),
		);
</script>

<Section title={t(`keepalived.kind_${kind}`)} description={t(`keepalived.help_${kind}`)}>
	<SectionList
		config="keepalived"
		type={kind}
		testid="keepalived-{kind}"
		columns={columns[kind]!.map((key) => ({
			option: key,
			label: t(`keepalived.field_${label(kind, key)}`),
			mono: mono.has(schema[kind]!.find((f) => f.key === key)!.kind),
			format: (value) => text(key, value),
		}))}
		defaults={defaults[kind]}
		addLabel={t(`keepalived.add_${kind}`)}
		canRemove={(id) => (inUse(uci, kind, read(id)('name')) ? t('keepalived.in_use') : null)}
		{editor}
	/>
</Section>

{#snippet editor(id: string)}
	<div class="flex flex-col gap-3">
		{#each visible(id) as group (group.id ?? '')}
			{#if group.id}
				<h4 class="mt-2 text-sm font-semibold">{t(`keepalived.group_${group.id}`)}</h4>
			{/if}
			<Fields>
				{#each group.fields as name (name)}<SchemaField {kind} {id} {name} />{/each}
			</Fields>
		{/each}
	</div>
{/snippet}
