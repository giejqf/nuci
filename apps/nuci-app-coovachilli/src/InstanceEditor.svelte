<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	The settings of one chilli instance. What an instance cannot run without
	stays above the tabs, so an incomplete entry is noticed in every tab.
-->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Fields, getNuciContext, Select, Tabs, TextField, Toggle } from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		BASIC,
		fields,
		groups,
		IPV6_MODES,
		LISTS,
		managedHook,
		rule,
		sectionError,
		type Values,
	} from './validate';

	let { section, values, writable }: { section: string; values: Values; writable: boolean } =
		$props();
	const uci = getNuciContext().uci;
	let group = $state('general');

	const enabled = $derived(!['1', 'true'].includes(values.disabled ?? ''));
	/** The switches of a group follow its text fields. */
	const fieldsOf = (id: string) =>
		fields
			.filter((f) => f.group === id && !BASIC.includes(f.key))
			.sort((a, b) => Number(a.kind === 'bool') - Number(b.kind === 'bool'));
	const at = (key: string) => `chilli.${section}.${key}`;
	/** The field's own rule, then what it must not contradict. */
	const check = (key: string, kind: string) => (v: string) =>
		rule(kind)(v) ?? sectionError(key, { ...values, [key]: v });

	// The package's own hooks let guests reach the router past the portal.
	// Cancelling the dialog puts them back.
	onMount(() => {
		if (!writable) return;
		for (const key of ['ipup', 'ipdown']) {
			const managed = managedHook(key, values[key] ?? '');
			if (managed !== (values[key] ?? '')) uci.set('chilli', section, key, managed);
		}
	});
</script>

<Fields>
	<Toggle
		label={t('coovachilli.enabled')}
		checked={enabled}
		readonly={!writable}
		onchange={(on) => uci.set('chilli', section, 'disabled', on ? '0' : '1')}
		testid="cc-enabled"
	/>
	{#each ['tundev', 'dhcpif', 'network'] as key (key)}
		<TextField
			label={t(`coovachilli.field_${key}`)}
			uci={at(key)}
			validate={check(key, key === 'network' ? 'name' : 'device')}
			description={t(`coovachilli.help_${key}`)}
			testid="cc-field-{key}"
		/>
	{/each}
</Fields>
<div class="h-4"></div>
<Tabs bind:active={group} tabs={groups.map((id) => ({ id, label: t(`coovachilli.group_${id}`) }))}>
	{#snippet children(id)}<Fields>
			{#each fieldsOf(id) as f (f.key)}
				{@const label = t(`coovachilli.field_${f.key}`)}
				{#if f.kind === 'bool'}
					<Toggle {label} uci={at(f.key)} testid="cc-field-{f.key}" />
				{:else if f.kind === 'ipv6mode'}
					<Select
						{label}
						uci={at(f.key)}
						options={[
							{ value: '', label: t('coovachilli.default') },
							...IPV6_MODES.map((value) => ({ value, label: value })),
						]}
						testid="cc-field-{f.key}"
					/>
				{:else}
					<TextField
						{label}
						uci={at(f.key)}
						validate={check(f.key, f.kind)}
						type={f.kind === 'secret' ? 'password' : 'text'}
						autocomplete={f.kind === 'secret' ? 'new-password' : 'off'}
						description={LISTS.includes(f.kind)
							? t('coovachilli.help_list')
							: ['ipup', 'ipdown'].includes(f.key)
								? t('coovachilli.help_hook')
								: undefined}
						testid="cc-field-{f.key}"
					/>
				{/if}
			{/each}
		</Fields>{/snippet}
</Tabs>
