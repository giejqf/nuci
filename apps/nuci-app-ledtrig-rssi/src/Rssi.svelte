<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		Fields,
		formatPercent,
		formatNumber,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		TextField,
		toasts,
		validators,
		type SelectOption,
		type ServiceAction,
		type Validator,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { rssiApi, type Action, type Status } from './api';
	import { atLeast, brightness, deviceName, inBounds, monitorId } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(rssiApi(host));
	const writable = $derived(host.uci.canWrite('system'));
	const canRun = $derived(host.hasAccess('nuci-app-ledtrig-rssi', 'write'));
	const { all, required, integer } = validators;

	let st = $state<Status | null>(null);
	let qualities = $state<Record<string, number | null>>({});
	let error = $state('');
	let busy = $state(false);

	const get = (id: string, option: string) => String(uci.get('system', id, option) ?? '');
	const monitors = $derived(uci.sections('system', 'rssid'));
	const leds = $derived(uci.sections('system', 'led'));
	const isOurs = (id: string) => get(id, 'trigger') === 'rssi';
	const options = (values: string[]): SelectOption[] =>
		values.map((value) => ({ value, label: value }));
	const percent = (n: number | null | undefined) => formatPercent(n == null ? n : n / 100);

	const defaults = $derived({
		trigger: 'rssi',
		sysfs: st?.leds.find((l) => !leds.some((s) => s.sysfs === l.name))?.name ?? '',
		iface: monitors[0]?.['.name'] ?? '',
		minq: '0',
		maxq: '100',
		offset: '0',
		factor: '1',
	});

	const oneMonitor =
		(id: string): Validator =>
		(v) =>
			monitors.some((m) => m['.name'] !== id && m.dev === v) ? 'rssi.duplicate_device' : null;
	const freeLed =
		(id: string): Validator =>
		(v) =>
			leds.some((s) => s['.name'] !== id && s.sysfs === v) ? 'rssi.duplicate_led' : null;

	/** Brightness at some signal qualities, for the settings in the dialog. */
	const preview = (id: string) =>
		[0, 25, 50, 75, 100]
			.map((q) => {
				const v = (option: string, unset: number) => Number(get(id, option) || unset);
				const b = brightness(
					q,
					v('minq', 0),
					v('maxq', 100),
					v('offset', 0),
					v('factor', 1),
				);
				return `${percent(q)}: ${formatNumber(b)}`;
			})
			.join(' · ');

	async function read() {
		try {
			await uci.load('system');
			st = await api.status();
			const devices = [...new Set(monitors.map((m) => String(m.dev ?? '')).filter(Boolean))];
			qualities = Object.fromEntries(
				await Promise.all(
					devices
						.slice(0, 32)
						.map(async (device) => [device, await api.quality(device)] as const),
				),
			);
			error = '';
		} catch (e) {
			error = String(e);
		}
	}

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action as Action);
		} catch (e) {
			toasts.error(String(e));
		}
		await read();
		busy = false;
	}

	/** Take over an LED: change its section, or add one if it has none. */
	function use(sysfs: string) {
		if (!monitors.length) return toasts.error(t('rssi.no_monitors'));
		const id = leds.find((s) => s.sysfs === sysfs)?.['.name'];
		if (!id) return void uci.add('system', 'led', undefined, { ...defaults, sysfs });
		for (const [option, value] of Object.entries(defaults))
			if (option !== 'sysfs' && (option === 'trigger' || !get(id, option)))
				uci.set('system', id, option, value);
	}

	onMount(() => poll(read, 3000));
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if st}
	<Section title={t('ui.service.title')} description={t('rssi.help')}>
		<ServiceControls
			running={st.running}
			enabled={st.boot}
			canControl={canRun}
			busy={busy || uci.busy || st.job.running}
			blocked={st.eligible === 0 || st.issues.length > 0}
			rc={st.job.rc}
			onaction={run}
			testid="rssi"
		/>
		{#each st.issues as issue, i (i)}
			<Alert kind="error"
				>{t('rssi.issue', {
					id: issue.id || '—',
					field: t(`rssi.field_${issue.field}`),
				})}</Alert
			>
		{/each}
		{#if !st.leds.length}<Alert kind="warning">{t('rssi.no_leds')}</Alert>
		{:else if !st.wireless.length}<Alert kind="warning">{t('rssi.no_wifi')}</Alert>
		{:else if st.eligible === 0 && !st.issues.length}<Alert>{t('rssi.nothing')}</Alert>{/if}
		{#if st.legacy.length}<Alert>{t('rssi.legacy')}</Alert>{/if}
	</Section>
{:else if !error}
	<Loading />
{/if}

{#if uci.isLoaded('system')}
	<Section title={t('rssi.monitors')} description={t('rssi.monitors_help')}>
		<SectionList
			config="system"
			type="rssid"
			testid="rssi-monitors"
			named={{ label: t('rssi.field_id'), validate: monitorId, placeholder: 'wifi5' }}
			defaults={{
				dev: st?.wireless.find((d) => !monitors.some((m) => m.dev === d)) ?? '',
				refresh: '200000',
				threshold: '1',
			}}
			canRemove={(id) =>
				leds.some((s) => isOurs(s['.name']) && s.iface === id) ? t('rssi.in_use') : null}
			columns={[
				{ option: '.name', label: t('rssi.field_id') },
				{ option: 'dev', label: t('rssi.field_dev'), mono: true },
				{
					option: 'dev',
					key: 'quality',
					label: t('rssi.quality'),
					format: (dev) => percent(qualities[String(dev)]),
				},
			]}
			addLabel={t('rssi.add_monitor')}
			editTitle={t('rssi.monitor_title')}
			empty={t('rssi.monitors_empty')}
			editor={monitor}
		/>
	</Section>

	<Section title={t('rssi.profiles')} description={t('rssi.profiles_help')}>
		<SectionList
			config="system"
			type="led"
			testid="rssi-leds"
			filter={isOurs}
			{defaults}
			columns={[
				{ option: 'sysfs', label: t('rssi.led'), mono: true },
				{ option: 'name', label: t('rssi.field_name') },
				{ option: 'iface', label: t('rssi.field_iface') },
				{
					option: 'minq',
					label: t('rssi.range'),
					format: (min, id) =>
						`${formatNumber(Number(min ?? 0))}–${percent(Number(get(id, 'maxq') || 100))}`,
				},
			]}
			addLabel={t('rssi.add_profile')}
			editTitle={t('rssi.profile_title')}
			empty={t('rssi.profiles_empty')}
			editor={profile}
		/>
	</Section>
{/if}

{#if st?.leds.length && uci.isLoaded('system')}
	<Section title={t('rssi.hardware')} description={t('rssi.hardware_help')}>
		<DataTable
			testid="rssi-hardware"
			columns={[
				{ key: 'name', label: t('rssi.led'), mono: true },
				{ key: 'active', label: t('rssi.trigger') },
				{ key: 'brightness', label: t('rssi.brightness') },
				...(writable
					? [{ key: 'actions', label: t('rssi.actions'), align: 'right' as const }]
					: []),
			]}
			rows={st.leds}
			rowKey={(l) => l.name}
		>
			{#snippet cell(led, column)}
				{#if column.key === 'name'}
					{led.name}
				{:else if column.key === 'brightness'}
					{formatNumber(led.brightness)} / {formatNumber(led.max)}
				{:else if column.key === 'actions'}
					{#if leds.some((s) => s.sysfs === led.name && isOurs(s['.name']))}
						{t('rssi.used')}
					{:else}
						<Button
							size="xs"
							testid="rssi-use-{led.name}"
							disabled={uci.busy}
							onclick={() => use(led.name)}>{t('rssi.convert')}</Button
						>
					{/if}
				{:else}
					{led.active === 'none' ? '—' : led.active}
				{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

{#snippet monitor(id: string)}
	<Fields>
		<TextField
			label={t('rssi.field_dev')}
			uci="system.{id}.dev"
			validate={all(required, deviceName, oneMonitor(id))}
			placeholder="phy0-ap0"
			description={st?.wireless.length
				? t('rssi.devices', { names: st.wireless.slice(0, 8).join(', ') })
				: t('rssi.no_devices')}
			testid="rssi-field-dev"
		/>
		<TextField
			label={t('rssi.field_refresh')}
			uci="system.{id}.refresh"
			validate={all(required, integer(10000, 60000000))}
			description={t('rssi.refresh_help')}
			testid="rssi-field-refresh"
		/>
		<TextField
			label={t('rssi.field_threshold')}
			uci="system.{id}.threshold"
			validate={all(required, integer(0, 100))}
			description={t('rssi.threshold_help')}
			testid="rssi-field-threshold"
		/>
	</Fields>
{/snippet}

{#snippet profile(id: string)}
	<Fields>
		<div>
			<TextField
				label={t('rssi.field_name')}
				uci="system.{id}.name"
				maxlength={64}
				testid="rssi-field-name"
			/>
		</div>
		<Select
			label={t('rssi.led')}
			uci="system.{id}.sysfs"
			options={options((st?.leds ?? []).map((l) => l.name))}
			validate={all(required, freeLed(id))}
			testid="rssi-field-sysfs"
		/>
		<Select
			label={t('rssi.field_iface')}
			uci="system.{id}.iface"
			options={options(monitors.map((m) => m['.name']))}
			validate={(v) =>
				monitors.some((m) => m['.name'] === v) ? null : 'rssi.missing_monitor'}
			testid="rssi-field-iface"
		/>
		<TextField
			label={t('rssi.field_minq')}
			uci="system.{id}.minq"
			validate={all(required, integer(0, 100))}
			testid="rssi-field-minq"
		/>
		<TextField
			label={t('rssi.field_maxq')}
			uci="system.{id}.maxq"
			validate={all(required, integer(0, 100), atLeast(get(id, 'minq')))}
			testid="rssi-field-maxq"
		/>
		<TextField
			label={t('rssi.field_offset')}
			uci="system.{id}.offset"
			validate={all(required, inBounds('offset', get(id, 'factor')))}
			testid="rssi-field-offset"
		/>
		<TextField
			label={t('rssi.field_factor')}
			uci="system.{id}.factor"
			validate={all(required, inBounds('factor', get(id, 'offset')))}
			testid="rssi-field-factor"
		/>
		<div class="space-y-1 text-sm">
			<p class="text-base-content/70">{t('rssi.formula')}</p>
			<p data-testid="rssi-preview">{preview(id)}</p>
		</div>
	</Fields>
{/snippet}
