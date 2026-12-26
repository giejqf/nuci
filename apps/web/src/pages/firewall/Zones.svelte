<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Firewall → Zones: zone policies, covered networks and forwardings. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, errorText, Loading, Page, Section, SectionList } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import { show, showPolicy } from './options';
	import ZoneEditor from './ZoneEditor.svelte';
	import { dropDanglingForwards, forwardsFrom, zoneReferences, type ZoneDialog } from './zones';

	let error = $state('');
	const dialog: ZoneDialog = { cancelled: false };
	const zoneName = (s: string) => String(uci.get('firewall', s, 'name') ?? '');

	onMount(() => {
		uci.load('firewall', 'network').catch((e) => (error = errorText(e)));
	});

	function inUse(section: string): string | null {
		const name = zoneName(section);
		const rules = new Set(
			zoneReferences(uci, name)
				.filter((r) => r.type !== 'forwarding')
				.map((r) => r.section),
		);
		return rules.size > 0 ? t('firewall.zone_in_use', { name, count: rules.size }) : null;
	}
</script>

<Page
	title={t('firewall.zones_title')}
	description={t('firewall.zones_help')}
	readonly={!session.canWriteUci('firewall')}
>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if uci.isLoaded('firewall') && uci.isLoaded('network')}
		<Section>
			<SectionList
				config="firewall"
				type="zone"
				testid="zones"
				addLabel={t('firewall.add_zone')}
				editTitle={t('firewall.zone')}
				defaults={{ input: 'ACCEPT', output: 'ACCEPT', forward: 'REJECT' }}
				canRemove={inUse}
				onremove={() => dropDanglingForwards(uci)}
				oncancel={() => (dialog.cancelled = true)}
				columns={[
					{ option: 'name', label: t('firewall.zone') },
					{
						option: 'network',
						label: t('firewall.networks'),
						format: show,
					},
					{ option: 'input', label: t('firewall.input'), format: showPolicy },
					{ option: 'output', label: t('firewall.output'), format: showPolicy },
					{ option: 'forward', label: t('firewall.forward'), format: showPolicy },
					{
						option: 'masq',
						label: t('firewall.masq'),
						format: (v) => (v === '1' ? t('firewall.enabled') : '—'),
					},
					{
						option: '.forwards',
						label: t('firewall.forwards_to'),
						format: (_v, s) => show(forwardsFrom(uci, zoneName(s))),
					},
				]}
			>
				{#snippet editor(s)}<ZoneEditor section={s} {dialog} />{/snippet}
			</SectionList>
		</Section>
	{:else if !error}
		<Loading />
	{/if}
</Page>
