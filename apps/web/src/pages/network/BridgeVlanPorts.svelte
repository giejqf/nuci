<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Port membership of one bridge-vlan section: not a member / untagged / tagged, plus PVID. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { asList, Fields, Select, Toggle } from '@nuci/ui';
	import { uci } from '../../lib/services';
	import { parsePort, setPort, type PortMode } from './bridge-vlan';

	interface Props {
		section: string;
		/** Ports of the bridge this VLAN belongs to. */
		ports: string[];
		readonly?: boolean;
	}
	let { section, ports, readonly = false }: Props = $props();

	const specs = $derived(asList(uci.get('network', section, 'ports')));
	const byPort = $derived(new Map(specs.map((s) => [parsePort(s).port, parsePort(s)])));
	// With members the bridge does not have (any more), so that they can be removed.
	const all = $derived([...new Set([...ports, ...byPort.keys()])]);
	const headingId = $props.id();

	function update(port: string, mode: PortMode | null, pvid: boolean) {
		const next = setPort(specs, port, mode, pvid);
		uci.set('network', section, 'ports', next.length ? next : null);
	}
</script>

<div role="group" aria-labelledby={headingId} data-testid="bvlan-ports">
	<h3 id={headingId} class="mt-2 text-sm font-semibold">{t('network.port_membership')}</h3>
	{#if all.length === 0}
		<p class="text-base-content/70 text-sm">{t('network.no_bridge_ports')}</p>
	{:else}
		<p class="text-base-content/70 text-sm">{t('network.pvid_help')}</p>
		<Fields>
			{#each all as port (port)}
				{@const p = byPort.get(port)}
				<Select
					label={t('network.membership_of', { port })}
					value={p?.mode ?? ''}
					options={[
						{ value: '', label: t('network.port_not_member') },
						{ value: 'u', label: t('network.port_untagged') },
						{ value: 't', label: t('network.port_tagged') },
					]}
					{readonly}
					onchange={(v) => update(port, (v as PortMode) || null, !!v && !!p?.pvid)}
					testid="bvlan-port-{port}"
				/>
				<Toggle
					label={t('network.pvid_of', { port })}
					checked={p?.pvid ?? false}
					readonly={readonly || !p}
					onchange={(on) => p && update(port, p.mode, on)}
					testid="bvlan-pvid-{port}"
				/>
			{/each}
		</Fields>
	{/if}
</div>
