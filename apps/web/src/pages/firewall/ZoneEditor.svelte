<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	One firewall zone. Rules, port forwards and forwardings refer to it by name:
	they follow a rename once the dialog closes, unless it was cancelled.
-->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Fields, ListField, Select, TextField, Toggle } from '@nuci/ui';
	import { onDestroy, untrack } from 'svelte';
	import { uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import { policyOptions, zoneOptions } from './options';
	import { forwardsFrom, setForwards, zoneReferences, type ZoneDialog } from './zones';

	let props: { section: string; dialog: ZoneDialog } = $props();
	const { section, dialog } = untrack(() => props);
	dialog.cancelled = false;

	const nameNow = () => String(uci.get('firewall', section, 'name') ?? '');
	const oldName = untrack(nameNow);
	const others = $derived(zoneOptions(uci).filter((o) => o.value !== nameNow()));
	const networks = $derived(
		uci
			.sections('network', 'interface')
			.map((s) => s['.name'])
			.filter((n) => n !== 'loopback'),
	);
	let forwards = $state(untrack(() => forwardsFrom(uci, oldName)));

	const validName = (v: string) => {
		if (!/^[A-Za-z0-9_]{1,11}$/.test(v)) return 'firewall.zone_name_invalid';
		const taken = uci
			.sections('firewall', 'zone')
			.some((z) => z['.name'] !== section && z.name === v);
		return taken ? 'validate.name_taken' : null;
	};

	onDestroy(() => {
		if (dialog.cancelled) return;
		const wanted = forwards;
		// Not while the dialog is taken down: the table would miss the change.
		queueMicrotask(() => {
			if (!uci.getSection('firewall', section)) return; // the draft was discarded
			const name = nameNow();
			if (name !== oldName)
				for (const r of zoneReferences(uci, oldName))
					uci.set('firewall', r.section, r.option, name);
			setForwards(uci, name, wanted);
		});
	});
</script>

<Fields>
	<TextField
		label={t('firewall.zone_name')}
		uci="firewall.{section}.name"
		validate={validName}
		testid="zone-name"
	/>
	<Select
		label={t('firewall.input')}
		uci="firewall.{section}.input"
		options={policyOptions()}
		placeholder={t('firewall.policy.default')}
	/>
	<Select
		label={t('firewall.output')}
		uci="firewall.{section}.output"
		options={policyOptions()}
		placeholder={t('firewall.policy.default')}
	/>
	<Select
		label={t('firewall.forward')}
		uci="firewall.{section}.forward"
		options={policyOptions()}
		placeholder={t('firewall.policy.default')}
	/>
	<Toggle
		label={t('firewall.masq')}
		uci="firewall.{section}.masq"
		default={false}
		description={t('firewall.masq_help')}
	/>
	<Toggle
		label={t('firewall.masq_allow_invalid')}
		uci="firewall.{section}.masq_allow_invalid"
		default={false}
		description={t('firewall.masq_allow_invalid_help')}
		testid="zone-masq-invalid"
	/>
	<Toggle label={t('firewall.mtu_fix')} uci="firewall.{section}.mtu_fix" default={false} />
	<ListField
		label={t('firewall.networks')}
		uci="firewall.{section}.network"
		options={networks.map((n) => ({ value: n, label: n }))}
		testid="zone-networks"
	/>
	{#if others.length > 0}
		<ListField
			label={t('firewall.forwards_to')}
			bind:values={forwards}
			options={others}
			readonly={!session.canWriteUci('firewall')}
			description={t('firewall.forwards_help')}
			testid="zone-forwards"
		/>
	{/if}
</Fields>
