<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	A list of uci sections: <SectionList> brings the table, the dialog to add
	and edit, and undo on Cancel. `named` would ask for a section name first,
	for sections that others refer to; `movable` is for lists with an order.
-->
<script lang="ts">
	import { Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Button,
		Fields,
		getNuciContext,
		Modal,
		Section,
		SectionList,
		Select,
		TextField,
		validators,
	} from '@nuci/ui';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const devices = $derived(uci.sections('nuci_example', 'device'));
	const kinds = ['computer', 'phone', 'media', 'other'].map((value) => ({
		value,
		label: t(`example.kinds.${value}`),
	}));
	let asking = $state(false);

	function removeAll() {
		for (const device of devices) uci.remove('nuci_example', device['.name']);
		asking = false;
	}
</script>

<Section title={t('example.devices')} description={t('example.devices_help')}>
	{#snippet actions()}
		{#if host.uci.canWrite('nuci_example')}
			<Button
				kind="ghost-danger"
				icon={Trash2}
				disabled={!devices.length}
				onclick={() => (asking = true)}
				testid="example-remove-all">{t('example.remove_all')}</Button
			>
		{/if}
	{/snippet}
	<SectionList
		config="nuci_example"
		type="device"
		testid="example-devices"
		columns={[
			{ option: 'name', label: t('example.name') },
			{
				option: 'kind',
				label: t('example.kind'),
				format: (v) => kinds.find((k) => k.value === v)?.label ?? '—',
			},
			{ option: 'address', label: t('example.address'), mono: true },
		]}
		defaults={{ kind: 'computer' }}
		addLabel={t('example.device_add')}
		editTitle={t('example.device')}
		empty={t('example.devices_empty')}
	>
		{#snippet editor(id)}
			<Fields>
				<TextField
					label={t('example.name')}
					uci="nuci_example.{id}.name"
					validate={validators.required}
					testid="example-device-name"
				/>
				<Select label={t('example.kind')} uci="nuci_example.{id}.kind" options={kinds} />
				<TextField
					label={t('example.address')}
					uci="nuci_example.{id}.address"
					placeholder="192.168.1.20"
					validate={validators.ipaddr}
					testid="example-device-address"
				/>
				<TextField
					label={t('example.quota')}
					description={t('example.quota_help')}
					uci="nuci_example.{id}.quota"
					validate={validators.integer(1, 9999999)}
				/>
			</Fields>
		{/snippet}
	</SectionList>
</Section>

<!-- Ask before an action that is hard to undo or cuts the connection. -->
<Modal bind:open={asking} title={t('example.remove_all_title')}>
	{t('example.remove_all_text')}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (asking = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={removeAll} testid="example-remove-all-confirm"
			>{t('example.remove_all')}</Button
		>
	{/snippet}
</Modal>
