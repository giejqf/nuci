<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Fields,
		formatNumber,
		getNuciContext,
		ListField,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		TextField,
		toasts,
		validators,
		type SelectOption,
		type Validator,
	} from '@nuci/ui';
	import { RefreshCw } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { switchledApi, type Status } from './api';
	import { bits, toMask } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(switchledApi(host));
	const writable = $derived(host.uci.canWrite('system'));
	const canApply = $derived(host.hasAccess('nuci-app-ledtrig-switch', 'write'));
	const { all, required } = validators;

	let st = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);

	const get = (id: string, option: string) => String(uci.get('system', id, option) ?? '');
	const leds = $derived(uci.sections('system', 'led'));
	const isOurs = (id: string) => ['switch0', 'switch1'].includes(get(id, 'trigger'));
	const available = $derived(st?.leds.some((l) => l.triggers.length > 0) ?? false);
	const options = (values: string[]): SelectOption[] =>
		values.map((value) => ({ value, label: value }));

	const defaults = $derived({
		sysfs: st?.leds.find((l) => !leds.some((s) => s.sysfs === l.name))?.name ?? '',
		trigger: 'switch0',
		port_mask: '0x0',
		speed_mask: '0xf',
	});

	const freeLed =
		(id: string): Validator =>
		(v) =>
			leds.some((s) => s['.name'] !== id && s.sysfs === v) ? 'switchled.duplicate_led' : null;

	const PORTS = options(Array.from({ length: 32 }, (_, port) => String(port)));
	const SPEEDS: SelectOption[] = [
		{ value: '1', label: t('switchled.speed', { speed: formatNumber(10) }) },
		{ value: '2', label: t('switchled.speed', { speed: formatNumber(100) }) },
		{ value: '3', label: t('switchled.speed_gigabit') },
		{ value: '0', label: t('switchled.speed_unknown') },
	];
	const speeds = (id: string) => bits(get(id, 'speed_mask') || '0xf', 4);

	async function read() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}

	async function apply() {
		busy = true;
		try {
			await api.apply();
		} catch (e) {
			toasts.error(String(e));
		}
		await read();
		busy = false;
	}

	/** Take over an LED: change its section, or add one if it has none. */
	function use(sysfs: string) {
		const id = leds.find((s) => s.sysfs === sysfs)?.['.name'];
		if (!id) return void uci.add('system', 'led', undefined, { ...defaults, sysfs });
		for (const [option, value] of Object.entries(defaults))
			if (option !== 'sysfs' && (option === 'trigger' || !get(id, option)))
				uci.set('system', id, option, value);
	}

	onMount(() => {
		void uci.load('system').catch((e) => (error = String(e)));
		return poll(read, 3000);
	});
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if st}
	<Section title={t('switchled.outputs')} description={t('switchled.help')}>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<Badge kind={available ? 'success' : 'neutral'} testid="switchled-ready"
				>{t(available ? 'switchled.available' : 'switchled.unavailable')}</Badge
			>
			{#if canApply}
				<Button
					icon={RefreshCw}
					busy={busy || st.job.running}
					disabled={uci.busy || !available || st.issues.length > 0}
					onclick={apply}
					testid="switchled-apply">{t('switchled.apply')}</Button
				>
			{/if}
		</div>
		{#each st.issues as issue, i (i)}
			<Alert kind="error"
				>{t('switchled.issue', {
					id: issue.id || '—',
					field: t(`switchled.field_${issue.field}`),
				})}</Alert
			>
		{/each}
		{#if st.job.rc}<Alert kind="error">{t('switchled.failed', { code: st.job.rc })}</Alert>{/if}
		{#if !available}<Alert>{t('switchled.unavailable_help')}</Alert>{/if}
	</Section>
{:else if !error}
	<Loading />
{/if}

{#if uci.isLoaded('system')}
	<Section title={t('switchled.profiles')} description={t('switchled.profiles_help')}>
		<SectionList
			config="system"
			type="led"
			testid="switchled-leds"
			filter={isOurs}
			{defaults}
			columns={[
				{ option: 'sysfs', label: t('switchled.led'), mono: true },
				{ option: 'name', label: t('switchled.field_name') },
				{ option: 'trigger', label: t('switchled.field_trigger') },
				{
					option: 'port_mask',
					label: t('switchled.ports'),
					format: (v) => bits(String(v ?? ''), 32).join(', ') || t('switchled.none'),
				},
			]}
			addLabel={t('switchled.add_profile')}
			editTitle={t('switchled.profile_title')}
			empty={t('switchled.profiles_empty')}
			editor={profile}
		/>
	</Section>
{/if}

{#if st?.leds.length && uci.isLoaded('system')}
	<Section title={t('switchled.hardware')} description={t('switchled.hardware_help')}>
		<DataTable
			testid="switchled-hardware"
			columns={[
				{ key: 'name', label: t('switchled.led'), mono: true },
				{ key: 'active', label: t('switchled.trigger') },
				{ key: 'brightness', label: t('switchled.brightness') },
				...(writable
					? [{ key: 'actions', label: t('switchled.actions'), align: 'right' as const }]
					: []),
			]}
			rows={st.leds}
			rowKey={(l) => l.name}
			rowTestid={(l) => `switchled-output-${l.name}`}
		>
			{#snippet cell(led, column)}
				{#if column.key === 'name'}
					{led.name}
				{:else if column.key === 'brightness'}
					{formatNumber(led.brightness)}
				{:else if column.key === 'actions'}
					{#if leds.some((s) => s.sysfs === led.name && isOurs(s['.name']))}
						{t('switchled.used')}
					{:else}
						<Button
							size="xs"
							testid="switchled-use-{led.name}"
							disabled={uci.busy}
							onclick={() => use(led.name)}>{t('switchled.convert')}</Button
						>
					{/if}
				{:else}
					{led.active === 'none' ? '—' : led.active}
				{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}

{#snippet profile(id: string)}
	<Fields>
		<div>
			<TextField
				label={t('switchled.field_name')}
				uci="system.{id}.name"
				maxlength={64}
				testid="switchled-field-name"
			/>
		</div>
		<Select
			label={t('switchled.led')}
			uci="system.{id}.sysfs"
			options={options((st?.leds ?? []).map((l) => l.name))}
			validate={all(required, freeLed(id))}
			testid="switchled-field-sysfs"
		/>
		<Select
			label={t('switchled.field_trigger')}
			uci="system.{id}.trigger"
			options={options(['switch0', 'switch1'])}
			description={t('switchled.trigger_help')}
			testid="switchled-field-trigger"
		/>
		<ListField
			label={t('switchled.speeds')}
			values={speeds(id)}
			options={SPEEDS}
			readonly={!writable}
			validate={(v) => (v.length ? null : 'switchled.no_speed')}
			onchange={(v) => uci.set('system', id, 'speed_mask', toMask(v))}
			testid="switchled-field-speeds"
		/>
		<div>
			<ListField
				label={t('switchled.ports')}
				values={bits(get(id, 'port_mask'), 32)}
				options={PORTS}
				readonly={!writable}
				validate={(v) => (v.length ? null : 'switchled.no_port')}
				description={t('switchled.ports_help')}
				onchange={(v) => uci.set('system', id, 'port_mask', toMask(v))}
				testid="switchled-field-ports"
			/>
		</div>
	</Fields>
{/snippet}
