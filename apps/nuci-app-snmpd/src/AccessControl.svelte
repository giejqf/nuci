<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	View-based access control: a community becomes a security name (com2sec),
	names form groups, and a group gets views to read, write and notify. The
	stock configuration grants its public and private communities this way.
-->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Fields,
		getNuciContext,
		Section,
		SectionList,
		Select,
		TextField,
		validators,
	} from '@nuci/ui';
	import { maskCommunity, oid, source, withStored, word } from './validate';

	const uci = getNuciContext().uci;
	const required = (v: (value: string) => string | null) =>
		validators.all(validators.required, v);
	const text = (id: string, option: string) => String(uci.get('snmpd', id, option) ?? '');
	const views = $derived([
		'none',
		...new Set(uci.sections('snmpd', 'view').map((s) => text(s['.name'], 'viewname'))),
	]);
	const LEVELS = [
		{ value: 'noauth', label: t('app.snmpd.level.noauth') },
		{ value: 'auth', label: t('app.snmpd.level.auth') },
		{ value: 'priv', label: t('app.snmpd.level.priv') },
	];
	const MODELS = ['v1', 'v2c', 'usm'].map((value) => ({
		value,
		label: value === 'usm' ? 'v3 (usm)' : value,
	}));
	const ANY = [{ value: 'any', label: t('app.snmpd.any') }, ...MODELS];
	const label = (options: { value: string; label: string }[]) => (v: unknown) =>
		options.find((o) => o.value === v)?.label ?? String(v ?? '—');
	const view = (v: unknown) => (v === 'none' || !v ? t('app.snmpd.none') : String(v));
</script>

<Alert>{t('app.snmpd.vacm_help')}</Alert>

{#each [['com2sec', 'IPv4'], ['com2sec6', 'IPv6']] as const as [type, family] (type)}
	<Section title={t('app.snmpd.com2sec', { family })}>
		<SectionList
			config="snmpd"
			{type}
			testid="snmpd-{type}"
			columns={[
				{ option: 'secname', label: t('app.snmpd.secname') },
				{ option: 'source', label: t('app.snmpd.source'), mono: true },
				{
					option: 'community',
					label: t('app.snmpd.community'),
					format: (v) => maskCommunity(String(v ?? '')),
				},
			]}
			defaults={{ source: 'default' }}
			addLabel={t('app.snmpd.add_community')}
			editTitle={t('app.snmpd.community')}
			empty={t('app.snmpd.no_communities')}
			editor={com2sec}
		/>
	</Section>
{/each}

<Section title={t('app.snmpd.groups')}>
	<SectionList
		config="snmpd"
		type="group"
		testid="snmpd-group"
		columns={[
			{ option: 'group', label: t('app.snmpd.group') },
			{ option: 'version', label: t('app.snmpd.model'), format: label(MODELS) },
			{ option: 'secname', label: t('app.snmpd.secname') },
		]}
		defaults={{ version: 'v2c' }}
		addLabel={t('app.snmpd.add_group')}
		editTitle={t('app.snmpd.group')}
		empty={t('app.snmpd.no_groups')}
		editor={group}
	/>
</Section>

<Section title={t('app.snmpd.views')}>
	<SectionList
		config="snmpd"
		type="view"
		testid="snmpd-view"
		columns={[
			{ option: 'viewname', label: t('app.snmpd.view') },
			{
				option: 'type',
				label: t('app.snmpd.rule'),
				format: (v) => t(v === 'excluded' ? 'app.snmpd.excluded' : 'app.snmpd.included'),
			},
			{ option: 'oid', label: t('app.snmpd.oid'), mono: true },
		]}
		defaults={{ type: 'included' }}
		addLabel={t('app.snmpd.add_view')}
		editTitle={t('app.snmpd.view')}
		empty={t('app.snmpd.no_views')}
		editor={viewEditor}
	/>
</Section>

<Section title={t('app.snmpd.rights')}>
	<SectionList
		config="snmpd"
		type="access"
		testid="snmpd-access"
		columns={[
			{ option: 'group', label: t('app.snmpd.group') },
			{ option: 'version', label: t('app.snmpd.model'), format: label(ANY) },
			{ option: 'level', label: t('app.snmpd.level'), format: label(LEVELS) },
			{ option: 'read', label: t('app.snmpd.read'), format: view },
			{ option: 'write', label: t('app.snmpd.write'), format: view },
			{ option: 'notify', label: t('app.snmpd.notify'), format: view },
		]}
		defaults={{
			context: 'none',
			version: 'any',
			level: 'noauth',
			prefix: 'exact',
			read: 'all',
			write: 'none',
			notify: 'none',
		}}
		addLabel={t('app.snmpd.add_right')}
		editTitle={t('app.snmpd.rights')}
		empty={t('app.snmpd.no_rights')}
		editor={right}
	/>
</Section>

{#snippet com2sec(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.secname')}
			uci="snmpd.{id}.secname"
			validate={required(word)}
			placeholder="ro"
		/>
		<TextField
			label={t('app.snmpd.source')}
			description={t('app.snmpd.source_help')}
			uci="snmpd.{id}.source"
			validate={required(source)}
			placeholder="default"
		/>
		<TextField
			label={t('app.snmpd.community')}
			type="password"
			autocomplete="new-password"
			uci="snmpd.{id}.community"
			validate={required(word)}
		/>
	</Fields>
{/snippet}

{#snippet group(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.group')}
			uci="snmpd.{id}.group"
			validate={required(word)}
			placeholder="public"
		/>
		<Select label={t('app.snmpd.model')} uci="snmpd.{id}.version" options={MODELS} />
		<TextField
			label={t('app.snmpd.secname')}
			uci="snmpd.{id}.secname"
			validate={required(word)}
			placeholder="ro"
		/>
	</Fields>
{/snippet}

{#snippet viewEditor(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.view')}
			uci="snmpd.{id}.viewname"
			validate={required(word)}
			placeholder="all"
		/>
		<Select
			label={t('app.snmpd.rule')}
			uci="snmpd.{id}.type"
			options={[
				{ value: 'included', label: t('app.snmpd.included') },
				{ value: 'excluded', label: t('app.snmpd.excluded') },
			]}
		/>
		<TextField
			label={t('app.snmpd.oid')}
			uci="snmpd.{id}.oid"
			validate={required(oid)}
			placeholder=".1"
		/>
		<TextField
			label={t('app.snmpd.mask')}
			description={t('app.snmpd.mask_help')}
			uci="snmpd.{id}.mask"
			validate={(v) =>
				/^([0-9a-f]{2}([.:][0-9a-f]{2})*)?$/i.test(v) ? null : 'app.snmpd.err.mask'}
			placeholder="ff.a0"
		/>
	</Fields>
{/snippet}

{#snippet right(id: string)}
	<Fields>
		<TextField
			label={t('app.snmpd.group')}
			uci="snmpd.{id}.group"
			validate={required(word)}
			placeholder="public"
		/>
		<Select label={t('app.snmpd.model')} uci="snmpd.{id}.version" options={ANY} />
		<Select label={t('app.snmpd.level')} uci="snmpd.{id}.level" options={LEVELS} />
		{#each ['read', 'write', 'notify'] as const as option (option)}
			<Select
				label={t(`app.snmpd.${option}`)}
				uci="snmpd.{id}.{option}"
				options={withStored(views, text(id, option)).map((o) => ({
					value: o.value,
					label: view(o.value),
				}))}
			/>
		{/each}
		<TextField
			label={t('app.snmpd.context')}
			description={t('app.snmpd.context_help')}
			uci="snmpd.{id}.context"
			validate={required(word)}
			placeholder="none"
		/>
		<Select
			label={t('app.snmpd.match')}
			uci="snmpd.{id}.prefix"
			options={[
				{ value: 'exact', label: t('app.snmpd.match.exact') },
				{ value: 'prefix', label: t('app.snmpd.match.prefix') },
			]}
		/>
	</Fields>
{/snippet}
