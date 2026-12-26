<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Radio profiles and the calibration tables they use. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Fields,
		formatNumber,
		getNuciContext,
		ListField,
		Section,
		SectionList,
	} from '@nuci/ui';
	import Setting from './Setting.svelte';
	import { gainRowsFull, list, profileName } from './validate';

	const uci = getNuciContext().uci;
	const rows = (type: string) => uci.sections('basicstation', type);
	const names = (type: string) => rows(type).map((r) => r['.name']);
	const yes = (v: unknown) =>
		t(['1', 'yes', 'on', 'true', 'enabled'].includes(String(v)) ? 'bst.yes' : 'bst.no');
	const megahertz = (v: unknown) =>
		Number(v ?? 0) ? `${formatNumber(Number(v) / 1e6, 4)} MHz` : t('bst.from_server');

	const uses = (id: string, type: string, options: string[]) =>
		rows(type).some((r) => options.some((o) => list(r[o]).includes(id)));
</script>

<Section title={t('bst.rfconf')} description={t('bst.rfconf_help')}>
	<SectionList
		config="basicstation"
		type="rfconf"
		testid="bst-rfconf"
		named={{
			label: t('bst.name'),
			validate: (v) => profileName(names('rfconf'))(v),
		}}
		columns={[
			{ option: '.name', label: t('bst.name') },
			{ option: 'txEnable', label: t('bst.field_txEnable'), format: yes },
			{ option: 'freq', label: t('bst.freq'), format: megahertz },
			{ option: 'useRssiTcomp', label: t('bst.field_useRssiTcomp') },
		]}
		defaults={{ type: 'SX1250', useRssiTcomp: names('rssitcomp')[0] ?? 'std' }}
		canRemove={(id) =>
			uses(id, 'sx130x', ['radio0', 'radio1']) || uses(id, 'txlut', ['usedBy'])
				? t('bst.in_use')
				: null}
		addLabel={t('bst.rfconf_add')}
		editTitle={t('bst.rfconf_one')}
		editor={rfconf}
	/>
</Section>

<Section title={t('bst.rssitcomp')} description={t('bst.rssitcomp_help')}>
	<SectionList
		config="basicstation"
		type="rssitcomp"
		testid="bst-rssitcomp"
		named={{ label: t('bst.name'), validate: profileName([]) }}
		columns={[
			{ option: '.name', label: t('bst.name') },
			...['a', 'b', 'c', 'd', 'e'].map((c) => ({
				option: `coeff_${c}`,
				label: c.toUpperCase(),
			})),
		]}
		defaults={{
			coeff_a: '0',
			coeff_b: '0',
			coeff_c: '20.41',
			coeff_d: '2162.56',
			coeff_e: '0',
		}}
		canRemove={(id) => (uses(id, 'rfconf', ['useRssiTcomp']) ? t('bst.in_use') : null)}
		addLabel={t('bst.rssitcomp_add')}
		editTitle={t('bst.rssitcomp_one')}
		editor={rssitcomp}
	/>
</Section>

<Section title={t('bst.txlut')} description={t('bst.txlut_help')}>
	<SectionList
		config="basicstation"
		type="txlut"
		testid="bst-txlut"
		columns={[
			{ option: 'rfPower', label: t('bst.field_rfPower') },
			{ option: 'paGain', label: t('bst.field_paGain'), format: yes },
			{ option: 'pwrIdx', label: t('bst.field_pwrIdx') },
			{
				option: 'usedBy',
				label: t('bst.field_usedBy'),
				format: (v) => list(v).join(', ') || '—',
			},
		]}
		defaults={{ rfPower: '0', paGain: '0', pwrIdx: '0' }}
		addLabel={t('bst.txlut_add')}
		editTitle={t('bst.txlut_one')}
		editor={txlut}
	/>
</Section>

{#snippet rfconf(id: string)}
	<Fields>
		<Setting {id} name="txEnable" />
		<Setting {id} name="freq" description={t('bst.freq_help')} />
		<Setting {id} name="antennaGain" />
		<Setting {id} name="rssiOffset" />
		<Setting {id} name="useRssiTcomp" options={names('rssitcomp')} />
	</Fields>
{/snippet}

{#snippet rssitcomp(id: string)}
	<Fields>
		{#each ['a', 'b', 'c', 'd', 'e'] as c (c)}<Setting {id} name="coeff_{c}" />{/each}
	</Fields>
{/snippet}

{#snippet txlut(id: string)}
	<Fields>
		<Setting {id} name="rfPower" />
		<Setting {id} name="pwrIdx" description={t('bst.pwrIdx_help')} />
		<Setting {id} name="paGain" />
		<ListField
			label={t('bst.field_usedBy')}
			uci="basicstation.{id}.usedBy"
			options={names('rfconf').map((value) => ({ value, label: value }))}
			validate={(chosen) =>
				gainRowsFull(id, chosen, rows('txlut')) ? 'bst.err_gain_rows' : null}
			testid="bst-field-usedBy"
		/>
	</Fields>
{/snippet}
