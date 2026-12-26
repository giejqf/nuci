<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Wi-Fi schedule: when the radios are on (uci wifi_schedule, cron). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { CalendarSync, Power, PowerOff, Wifi, WifiOff } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DynamicList,
		Fields,
		getNuciContext,
		ListField,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { getStatus, runAction, type WifiScheduleOp, type WifiScheduleStatus } from './api';
	import { DAYS_OF_WEEK, endsNextDay, mac, modules, readDays, time } from './wifischedule';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const { all, integer, required } = validators;

	let status = $state<WifiScheduleStatus | null>(null);
	/** The action that was started last. */
	let doing = $state<WifiScheduleOp | null>(null);
	let busy = $state(false);
	let error = $state('');
	let asking = $state<'stop' | 'forcestop' | null>(null);
	/** Reads in a row without the cron entries that should be there. */
	let missing = $state(0);

	const writable = $derived(host.uci.canWrite('wifi_schedule'));
	const canControl = $derived(host.hasAccess('nuci-app-wifischedule', 'write'));
	const ready = $derived(uci.isLoaded('wifi_schedule'));
	const global = $derived(uci.sections('wifi_schedule', 'global')[0]);
	const ref = $derived(`wifi_schedule.${global?.['.name']}`);
	const entries = $derived(uci.sections('wifi_schedule', 'entry'));
	const active = $derived(entries.filter((e) => e.enabled === '1'));
	const on = $derived(global?.enabled === '1');
	const working = $derived(busy || !!status?.job.running);
	const off = $derived(working || !status?.installed || !status.has_wifi);

	const get = (id: string, option: string) => String(uci.get('wifi_schedule', id, option) ?? '');
	const dayNames = (days: string[]) =>
		days
			.map((d) =>
				(DAYS_OF_WEEK as readonly string[]).includes(d)
					? t(`app.wifischedule.day_${d}`)
					: d,
			)
			.join(', ');
	const nameOf = (id: string) => {
		const i = entries.findIndex((e) => e['.name'] === id);
		return entries[i]?.['.anonymous'] ? t('app.wifischedule.unnamed', { number: i + 1 }) : id;
	};

	async function refresh() {
		try {
			status = await getStatus(host);
			error = '';
			missing =
				on && active.length && !status.cron_entries.length && !host.uci.busy
					? missing + 1
					: 0;
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('wifi_schedule').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(op: WifiScheduleOp) {
		asking = null;
		doing = op;
		busy = true;
		try {
			await runAction(host, op);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	/** The script gives up when the logging option does not exist. */
	function enabled() {
		if (global && global.logging === undefined)
			uci.set('wifi_schedule', global['.name'], 'logging', '0');
	}
</script>

{#if !writable && !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('app.wifischedule.state')} description={t('app.wifischedule.subtitle')}>
	{#if status && ready}
		{#if !status.installed}
			<Alert kind="warning">{t('ui.service.not_installed')}</Alert>
		{:else if !status.has_wifi || !status.radios.total}
			<Alert kind="warning">{t('app.wifischedule.no_wifi')}</Alert>
		{/if}
		{#if on && !active.length}
			<Alert kind="warning" testid="wifischedule-none"
				>{t('app.wifischedule.none_enabled')}</Alert
			>
		{:else if missing > 2}
			<Alert kind="warning" testid="wifischedule-no-cron">
				{t('app.wifischedule.no_cron')}
				{#snippet actions()}
					{#if canControl}
						<Button
							icon={CalendarSync}
							disabled={off}
							onclick={() => run('cron')}
							testid="wifischedule-sync-cron"
							>{t('app.wifischedule.sync_cron')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{/if}
		<div class="flex flex-wrap items-center justify-between gap-3">
			<div class="flex min-w-0 flex-wrap items-center gap-2">
				{#if status.radios.total}
					<Badge
						kind={status.radios.on ? 'success' : 'neutral'}
						testid="wifischedule-radios"
						>{status.radios.on === status.radios.total
							? t('app.wifischedule.radios_on')
							: status.radios.on
								? t('app.wifischedule.radios_some', status.radios)
								: t('app.wifischedule.radios_off')}</Badge
					>
				{/if}
				<Badge testid="wifischedule-boot"
					>{t(
						status.enabled ? 'app.wifischedule.boot_on' : 'app.wifischedule.boot_off',
					)}</Badge
				>
			</div>
			{#if canControl}
				<div class="flex flex-wrap gap-2">
					<Button
						icon={Wifi}
						disabled={off}
						busy={working && doing === 'start'}
						onclick={() => run('start')}
						testid="wifischedule-on">{t('app.wifischedule.wifi_on')}</Button
					>
					<Button
						icon={WifiOff}
						disabled={off || !status.radios.on}
						busy={working && doing === 'stop'}
						onclick={() => (asking = 'stop')}
						testid="wifischedule-stop">{t('app.wifischedule.wifi_idle_off')}</Button
					>
					<Button
						icon={WifiOff}
						disabled={off || !status.radios.on}
						busy={working && doing === 'forcestop'}
						onclick={() => (asking = 'forcestop')}
						testid="wifischedule-off">{t('app.wifischedule.wifi_off')}</Button
					>
					<Button
						kind="ghost"
						icon={status.enabled ? PowerOff : Power}
						disabled={working || !status.installed}
						onclick={() => run(status?.enabled ? 'disable' : 'enable')}
						testid="wifischedule-{status.enabled ? 'disable' : 'enable'}"
						>{t(
							status.enabled
								? 'app.wifischedule.disable_boot'
								: 'app.wifischedule.enable_boot',
						)}</Button
					>
				</div>
			{/if}
		</div>
		{#if status.job.rc}
			<Alert kind="error" testid="wifischedule-failed"
				>{t('ui.service.failed', { code: status.job.rc })}</Alert
			>
		{/if}
		{#if global}
			<Toggle
				label={t('app.wifischedule.enabled')}
				description={t('app.wifischedule.enabled_hint')}
				uci="{ref}.enabled"
				onchange={enabled}
				testid="wifischedule-enabled"
			/>
		{:else}
			<Alert kind="warning">
				{t('app.wifischedule.no_global')}
				{#snippet actions()}
					{#if writable}
						<Button
							onclick={() =>
								uci.add('wifi_schedule', 'global', undefined, {
									enabled: '0',
									logging: '0',
									recheck_interval: '10',
									modules_retries: '10',
								})}>{t('app.wifischedule.add_global')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if ready}
	<Section title={t('app.wifischedule.entries')} description={t('app.wifischedule.entries_hint')}>
		<SectionList
			config="wifi_schedule"
			type="entry"
			testid="wifischedule-entry"
			columns={[
				{ option: '.name', label: t('app.wifischedule.name') },
				{ option: 'daysofweek', label: t('app.wifischedule.days') },
				{ option: 'starttime', label: t('app.wifischedule.starttime') },
				{ option: 'stoptime', label: t('app.wifischedule.stoptime') },
				{ option: 'enabled', label: t('app.wifischedule.status') },
			]}
			defaults={{
				enabled: '1',
				daysofweek: DAYS_OF_WEEK.join(' '),
				starttime: '06:00',
				stoptime: '22:00',
				forcewifidown: '0',
			}}
			named={{
				label: t('app.wifischedule.name'),
				description: t('app.wifischedule.name_hint'),
				placeholder: 'Nights',
			}}
			addLabel={t('app.wifischedule.add_entry')}
			editTitle={t('app.wifischedule.entry')}
			empty={t('app.wifischedule.no_entries')}
		>
			{#snippet cell(column, id)}
				{#if column.option === '.name'}{nameOf(id)}
				{:else if column.option === 'daysofweek'}
					{readDays(uci.getSection('wifi_schedule', id)).length === 7
						? t('app.wifischedule.every_day')
						: dayNames(readDays(uci.getSection('wifi_schedule', id)))}
				{:else if column.option === 'enabled'}
					<Badge kind={get(id, 'enabled') === '1' ? 'success' : 'neutral'}
						>{t(
							get(id, 'enabled') === '1'
								? 'app.wifischedule.entry_on'
								: 'app.wifischedule.entry_off',
						)}</Badge
					>
				{:else if column.option === 'starttime' && get(id, 'starttime') === get(id, 'stoptime')}
					{t('app.wifischedule.never')}
				{:else}{get(id, column.option) || '—'}{/if}
			{/snippet}
			{#snippet editor(id)}
				{@const entry = uci.getSection('wifi_schedule', id)}
				<Fields>
					<Toggle
						label={t('app.wifischedule.entry_enabled')}
						uci="wifi_schedule.{id}.enabled"
						testid="wifischedule-entry-enabled"
					/>
					<Toggle
						label={t('app.wifischedule.forcewifidown')}
						description={t('app.wifischedule.forcewifidown_hint')}
						uci="wifi_schedule.{id}.forcewifidown"
						testid="wifischedule-entry-force"
					/>
					<TextField
						label={t('app.wifischedule.starttime')}
						description={t('app.wifischedule.starttime_hint')}
						placeholder="06:00"
						uci="wifi_schedule.{id}.starttime"
						validate={all(required, time)}
						testid="wifischedule-entry-start"
					/>
					<TextField
						label={t('app.wifischedule.stoptime')}
						placeholder="22:00"
						uci="wifi_schedule.{id}.stoptime"
						validate={all(required, time)}
						testid="wifischedule-entry-stop"
					/>
				</Fields>
				<ListField
					label={t('app.wifischedule.days')}
					options={DAYS_OF_WEEK.map((d) => ({
						value: d,
						label: t(`app.wifischedule.day_${d}`),
					}))}
					values={readDays(entry)}
					validate={(v) => (v.length ? null : 'app.wifischedule.no_days')}
					readonly={!writable}
					onchange={(v) => uci.set('wifi_schedule', id, 'daysofweek', v.join(' '))}
					testid="wifischedule-entry-days"
				/>
				{#if endsNextDay(get(id, 'starttime'), get(id, 'stoptime'))}
					<div class="mt-3">
						<Alert testid="wifischedule-entry-note"
							>{t('app.wifischedule.same_day', { time: get(id, 'stoptime') })}</Alert
						>
					</div>
				{/if}
			{/snippet}
		</SectionList>
	</Section>

	{#if global}
		<Section
			title={t('app.wifischedule.global')}
			description={t('app.wifischedule.global_hint')}
		>
			{#if status && !status.has_iwinfo}
				<Alert kind="warning">{t('app.wifischedule.no_iwinfo')}</Alert>
			{/if}
			<Fields>
				<TextField
					label={t('app.wifischedule.recheck_interval')}
					description={t('app.wifischedule.recheck_hint')}
					uci="{ref}.recheck_interval"
					validate={all(required, integer(0, 59))}
					testid="wifischedule-recheck"
				/>
				<Toggle
					label={t('app.wifischedule.logging')}
					description={t('app.wifischedule.logging_hint')}
					uci="{ref}.logging"
					testid="wifischedule-logging"
				/>
				<Toggle
					label={t('app.wifischedule.unload_modules')}
					description={t('app.wifischedule.unload_hint')}
					uci="{ref}.unload_modules"
					onchange={(v) => {
						if (v && !global.modules && status?.detected_modules.length)
							uci.set(
								'wifi_schedule',
								global['.name'],
								'modules',
								status.detected_modules.join(' '),
							);
					}}
					testid="wifischedule-unload"
				/>
				{#if global.unload_modules === '1'}
					<TextField
						label={t('app.wifischedule.modules')}
						description={status?.detected_modules.length
							? t('app.wifischedule.detected_modules', {
									modules: status.detected_modules.join(' '),
								})
							: t('app.wifischedule.modules_hint')}
						uci="{ref}.modules"
						validate={all(required, modules)}
						testid="wifischedule-modules"
					/>
					<TextField
						label={t('app.wifischedule.modules_retries')}
						uci="{ref}.modules_retries"
						validate={all(required, integer(1, 100))}
						testid="wifischedule-retries"
					/>
				{/if}
				<DynamicList
					label={t('app.wifischedule.ignore_stations')}
					description={t('app.wifischedule.ignore_hint')}
					placeholder="00:11:22:33:44:55"
					uci="{ref}.ignore_stations"
					validate={mac}
					testid="wifischedule-ignore"
				/>
			</Fields>
		</Section>
	{/if}

	{#if status}
		<Section
			title={t('app.wifischedule.cron_active')}
			description={t('app.wifischedule.cron_hint')}
		>
			<Output
				text={status.cron_entries.join('\n')}
				label={t('app.wifischedule.cron_active')}
				empty={t('app.wifischedule.cron_empty')}
				testid="wifischedule-cron-list"
			/>
		</Section>
	{/if}
{/if}

<Modal
	open={asking !== null}
	title={t(asking === 'stop' ? 'app.wifischedule.wifi_idle_off' : 'app.wifischedule.wifi_off')}
	onclose={() => (asking = null)}
	testid="wifischedule-confirm"
>
	<p>
		{t(
			asking === 'stop'
				? 'app.wifischedule.confirm_idle_off'
				: 'app.wifischedule.confirm_off',
		)}
	</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (asking = null)}>{t('ui.cancel')}</Button>
		<Button
			kind="danger"
			onclick={() => asking && run(asking)}
			testid="wifischedule-confirm-off">{t('app.wifischedule.turn_off')}</Button
		>
	{/snippet}
</Modal>
