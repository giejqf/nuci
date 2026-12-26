<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The station's identity and log, and the concentrator. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Fields, getNuciContext, Section } from '@nuci/ui';
	import type { Status } from './api';
	import Missing from './Missing.svelte';
	import Setting from './Setting.svelte';

	let { status }: { status: Status } = $props();
	const uci = getNuciContext().uci;
	const first = (type: string) => uci.sections('basicstation', type)[0]?.['.name'];
	const station = $derived(first('station'));
	const board = $derived(first('sx130x'));
	const profiles = $derived(uci.sections('basicstation', 'rfconf').map((r) => r['.name']));
</script>

<Section title={t('bst.section_station')}>
	{#if station}
		<Fields>
			<Setting
				id={station}
				name="idGenIf"
				description={t('bst.idGenIf_help')}
				options={status.devices.map((d) => d.name)}
				onchange={(v) =>
					uci.set('basicstation', station, 'routerid', `/sys/class/net/${v}/address`)}
			/>
			<Setting id={station} name="logLevel" />
			<Setting id={station} name="logSize" />
			<Setting id={station} name="logRotate" />
		</Fields>
	{:else}
		<Missing type="station" />
	{/if}
</Section>

<Section title={t('bst.section_sx130x')}>
	{#if board}
		<Fields>
			<Setting id={board} name="devpath" description={t('bst.devpath_help')} />
			<Setting id={board} name="clksrc" />
			<Setting id={board} name="radio0" options={profiles} />
			<Setting id={board} name="radio1" options={profiles} />
			<Setting id={board} name="public" description={t('bst.public_help')} />
			<Setting id={board} name="pps" description={t('bst.pps_help')} />
		</Fields>
	{:else}
		<Missing type="sx130x" />
	{/if}
</Section>
