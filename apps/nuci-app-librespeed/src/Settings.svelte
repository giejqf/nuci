<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { getLocale, t } from '@nuci/i18n';
	import {
		Badge,
		Fields,
		getNuciContext,
		ListField,
		Loading,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
	} from '@nuci/ui';
	import type { Links } from './api';
	import {
		filePath,
		hours,
		INTERVALS,
		joinDays,
		parseDays,
		serverId,
		serverList,
		WEEKDAYS,
	} from './model';

	let { links }: { links: Links } = $props();
	const ctx = getNuciContext();
	const uci = ctx.uci;
	const writable = $derived(ctx.canWrite?.('librespeed') ?? true);

	const get = (section: string, option: string) =>
		String(uci.get('librespeed', section, option) ?? '');
	const on = (section: string) =>
		['1', 'on', 'true', 'yes', 'enabled'].includes(get(section, 'enabled'));
	const main = $derived(get('main', 'interface') || 'wan');
	const names = $derived(Object.keys(links.interfaces ?? {}).sort());
	const choices = (option: string, values: string[]) =>
		values.map((value) => ({ value, label: t(`lspeed.${option}_${value}`) }));

	// 2023-01-01 was a Sunday.
	const weekday = (day: string, style: 'long' | 'short') =>
		new Date(Date.UTC(2023, 0, 1 + Number(day))).toLocaleDateString(getLocale(), {
			weekday: style,
			timeZone: 'UTC',
		});
	function days(id: string): string {
		const list = parseDays(get(id, 'days'));
		return list.length % 7 === 0
			? t('lspeed.every_day')
			: list.map((d) => weekday(d, 'short')).join(', ');
	}

	/** The router runs one schedule per interface and skips the others. */
	function taken(id: string, iface: string): string | null {
		const others = uci
			.sections('librespeed', 'schedule')
			.filter((s) => s['.name'] !== id && on(s['.name']))
			.map((s) => get(s['.name'], 'interface'));
		if (on('schedule')) others.push(main);
		return others.includes(iface) ? 'lspeed.err_taken' : null;
	}
</script>

{#snippet schedule(id: string, testid: string)}
	{@const at = `librespeed.${id}`}
	<Select
		label={t('lspeed.field_schedule_interval')}
		uci="{at}.interval"
		options={choices('option', INTERVALS)}
		default="1d"
		testid="{testid}-interval"
	/>
	<TextField
		label={t('lspeed.field_schedule_hours')}
		description={t('lspeed.help_schedule_hours')}
		uci="{at}.hours"
		validate={hours}
		placeholder="0-23"
		testid="{testid}-hours"
	/>
	<ListField
		label={t('lspeed.field_schedule_days')}
		description={t('lspeed.help_schedule_days')}
		values={parseDays(get(id, 'days'))}
		options={WEEKDAYS.map((value) => ({ value, label: weekday(value, 'long') }))}
		readonly={!writable}
		onchange={(values) => uci.set('librespeed', id, 'days', joinDays(values))}
		testid="{testid}-days"
	/>
{/snippet}

{#if uci.isLoaded('librespeed')}
	<Section title={t('lspeed.section_main')}>
		<Fields>
			<Select
				label={t('lspeed.field_main_interface')}
				description={t('lspeed.help_main_interface')}
				uci="librespeed.main.interface"
				options={names.map((value) => ({ value, label: value }))}
				placeholder="wan"
				testid="lspeed-field-main_interface"
			/>
			<TextField
				label={t('lspeed.field_main_server')}
				description={t('lspeed.help_main_server')}
				uci="librespeed.main.server"
				validate={serverId}
				placeholder="auto"
				testid="lspeed-field-main_server"
			/>
			<TextField
				label={t('lspeed.field_main_server_list')}
				description={t('lspeed.help_main_server_list')}
				uci="librespeed.main.server_list"
				validate={serverList}
				placeholder="https://speed.example.org/servers.json"
				testid="lspeed-field-main_server_list"
			/>
			<Select
				label={t('lspeed.field_main_scheme')}
				description={t('lspeed.help_main_scheme')}
				uci="librespeed.main.scheme"
				options={choices('scheme', ['auto', 'http', 'https'])}
				default="auto"
				testid="lspeed-field-main_scheme"
			/>
		</Fields>
	</Section>

	<Section title={t('lspeed.schedule')} description={t('lspeed.schedule_help')}>
		<Fields>
			<Toggle
				label={t('lspeed.field_schedule_enabled', { interface: main })}
				uci="librespeed.schedule.enabled"
				testid="lspeed-field-schedule_enabled"
			/>
			{#if on('schedule')}
				{@render schedule('schedule', 'lspeed-field-schedule')}
			{/if}
		</Fields>
	</Section>

	<Section title={t('lspeed.schedules')} description={t('lspeed.schedules_help')}>
		<SectionList
			config="librespeed"
			type="schedule"
			testid="lspeed-extra"
			columns={[
				{ option: 'interface', label: t('lspeed.interface') },
				{
					option: 'interval',
					label: t('lspeed.field_schedule_interval'),
					format: (v) => t(`lspeed.option_${v || '1d'}`),
				},
				{
					option: 'days',
					label: t('lspeed.field_schedule_days'),
					format: (_, id) => days(id),
				},
				{ option: 'hours', label: t('lspeed.hours') },
				{ option: 'enabled', label: t('lspeed.state') },
			]}
			defaults={{ enabled: '1', interval: '1d', hours: '2-5' }}
			addLabel={t('lspeed.add_schedule')}
			editTitle={t('lspeed.schedule_entry')}
			empty={t('lspeed.no_schedules')}
			{cell}
			{editor}
		/>
	</Section>

	<Section title={t('lspeed.section_history')}>
		<Fields>
			<Toggle
				label={t('lspeed.field_history_enabled')}
				uci="librespeed.history.enabled"
				default={true}
				testid="lspeed-field-history_enabled"
			/>
			<Select
				label={t('lspeed.field_history_retention')}
				uci="librespeed.history.retention"
				options={choices('keep', ['7d', '30d', '90d', '365d'])}
				default="30d"
				testid="lspeed-field-history_retention"
			/>
			<TextField
				label={t('lspeed.field_history_path')}
				description={t('lspeed.help_history_path')}
				uci="librespeed.history.path"
				validate={filePath}
				placeholder="/tmp/librespeed/history.jsonl"
				testid="lspeed-field-history_path"
			/>
			<TextField
				label={t('lspeed.field_history_archive_path')}
				description={t('lspeed.help_history_archive_path')}
				uci="librespeed.history.archive_path"
				validate={filePath}
				placeholder="/etc/librespeed/daily.jsonl"
				testid="lspeed-field-history_archive_path"
			/>
			{#if get('history', 'archive_path')}
				<Select
					label={t('lspeed.field_history_archive_retention')}
					uci="librespeed.history.archive_retention"
					options={choices('keep', ['90d', '365d', '730d'])}
					default="365d"
					testid="lspeed-field-history_archive_retention"
				/>
			{/if}
		</Fields>
	</Section>
{:else}
	<Loading />
{/if}

{#snippet cell(column: { option: string }, id: string, text: string)}
	{#if column.option !== 'enabled'}
		{text}
	{:else if on(id)}
		<Badge kind="success">{t('lspeed.active')}</Badge>
	{:else}
		<Badge>{t('lspeed.inactive')}</Badge>
	{/if}
{/snippet}

{#snippet editor(id: string)}
	<Fields>
		<Toggle
			label={t('lspeed.active')}
			uci="librespeed.{id}.enabled"
			testid="lspeed-extra-enabled"
		/>
		<Select
			label={t('lspeed.interface')}
			uci="librespeed.{id}.interface"
			options={names.map((value) => ({ value, label: value }))}
			placeholder={t('lspeed.choose_interface')}
			validate={(v) => (v ? taken(id, v) : 'validate.required')}
			testid="lspeed-extra-interface"
		/>
		{@render schedule(id, 'lspeed-extra')}
	</Fields>
{/snippet}
