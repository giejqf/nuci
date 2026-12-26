<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		Button,
		DataTable,
		DynamicList,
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
	import { usbledApi, type Status } from './api';
	import { portName, selection } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(usbledApi(host));
	const writable = $derived(host.uci.canWrite('system'));
	const canApply = $derived(host.hasAccess('nuci-app-ledtrig-usbport', 'write'));
	const { all, required } = validators;

	let st = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);

	const get = (id: string, option: string) => String(uci.get('system', id, option) ?? '');
	const leds = $derived(uci.sections('system', 'led'));
	const isOurs = (id: string) => get(id, 'trigger') === 'usbport';
	const available = $derived(st?.leds.some((l) => l.available) ?? false);
	const options = (values: string[]): SelectOption[] =>
		values.map((value) => ({ value, label: value }));

	const defaults = $derived({
		sysfs: st?.leds.find((l) => !leds.some((s) => s.sysfs === l.name))?.name ?? '',
		trigger: 'usbport',
	});

	const freeLed =
		(id: string): Validator =>
		(v) =>
			leds.some((s) => s['.name'] !== id && s.sysfs === v) ? 'usbled.duplicate_led' : null;

	const ports = $derived(st?.ports ?? []);
	const stored = (id: string) => selection(asList(uci.get('system', id, 'port')));
	const present = (id: string) => stored(id).filter((p) => ports.some((x) => x.name === p));
	const absent = (id: string) => stored(id).filter((p) => !ports.some((x) => x.name === p));
	const store = (id: string, list: string[]) =>
		uci.set('system', id, 'port', list.length ? selection(list) : null);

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
	<Section title={t('usbled.outputs')} description={t('usbled.help')}>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<Badge kind={available ? 'success' : 'neutral'} testid="usbled-ready"
				>{t(available ? 'usbled.available' : 'usbled.unavailable')}</Badge
			>
			{#if canApply}
				<Button
					icon={RefreshCw}
					busy={busy || st.job.running}
					disabled={uci.busy || !available || st.issues.length > 0}
					onclick={apply}
					testid="usbled-apply">{t('usbled.apply')}</Button
				>
			{/if}
		</div>
		{#each st.issues as issue, i (i)}
			<Alert kind="error"
				>{t('usbled.issue', {
					id: issue.id || '—',
					field: t(`usbled.field_${issue.field}`),
				})}</Alert
			>
		{/each}
		{#if st.job.rc}<Alert kind="error">{t('usbled.failed', { code: st.job.rc })}</Alert>{/if}
		{#if !available}<Alert>{t('usbled.unavailable_help')}</Alert>{/if}
		{#each st.profiles.filter((p) => p.missing.length) as profile (profile.id)}
			<Alert
				>{t('usbled.missing', {
					id: get(profile.id, 'name') || get(profile.id, 'sysfs'),
					ports: profile.missing.join(', '),
				})}</Alert
			>
		{/each}
	</Section>
{:else if !error}
	<Loading />
{/if}

{#if uci.isLoaded('system')}
	<Section title={t('usbled.profiles')} description={t('usbled.profiles_help')}>
		<SectionList
			config="system"
			type="led"
			testid="usbled-leds"
			filter={isOurs}
			{defaults}
			columns={[
				{ option: 'sysfs', label: t('usbled.led'), mono: true },
				{ option: 'name', label: t('usbled.field_name') },
				{
					option: 'port',
					label: t('usbled.field_port'),
					format: (_, id) => stored(id).join(', ') || t('usbled.none'),
				},
			]}
			addLabel={t('usbled.add_profile')}
			editTitle={t('usbled.profile_title')}
			empty={t('usbled.profiles_empty')}
			editor={profile}
		/>
	</Section>
{/if}

{#if st?.leds.length && uci.isLoaded('system')}
	<Section title={t('usbled.hardware')} description={t('usbled.hardware_help')}>
		<DataTable
			testid="usbled-hardware"
			columns={[
				{ key: 'name', label: t('usbled.led'), mono: true },
				{ key: 'active', label: t('usbled.trigger') },
				{ key: 'brightness', label: t('usbled.brightness') },
				...(writable
					? [{ key: 'actions', label: t('usbled.actions'), align: 'right' as const }]
					: []),
			]}
			rows={st.leds}
			rowKey={(l) => l.name}
			rowTestid={(l) => `usbled-output-${l.name}`}
		>
			{#snippet cell(led, column)}
				{#if column.key === 'name'}
					{led.name}
				{:else if column.key === 'brightness'}
					{formatNumber(led.brightness)}
				{:else if column.key === 'actions'}
					{#if leds.some((s) => s.sysfs === led.name && isOurs(s['.name']))}
						{t('usbled.used')}
					{:else}
						<Button
							size="xs"
							testid="usbled-use-{led.name}"
							disabled={uci.busy}
							onclick={() => use(led.name)}>{t('usbled.convert')}</Button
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
				label={t('usbled.field_name')}
				uci="system.{id}.name"
				maxlength={64}
				testid="usbled-field-name"
			/>
		</div>
		<Select
			label={t('usbled.led')}
			uci="system.{id}.sysfs"
			options={options((st?.leds ?? []).map((l) => l.name))}
			validate={all(required, freeLed(id))}
			testid="usbled-field-sysfs"
		/>
		{#if ports.length}
			<div>
				<ListField
					label={t('usbled.field_port')}
					values={present(id)}
					options={ports.map((p) => ({
						value: p.name,
						label: p.connected
							? `${p.name} (${p.product || t('usbled.connected')})`
							: p.name,
					}))}
					readonly={!writable}
					description={t('usbled.port_help')}
					onchange={(v) => store(id, [...v, ...absent(id)])}
					testid="usbled-field-port"
				/>
			</div>
		{/if}
		<DynamicList
			label={t(ports.length ? 'usbled.absent_ports' : 'usbled.field_port')}
			bind:values={() => absent(id), (v) => store(id, [...present(id), ...v])}
			validate={portName}
			readonly={!writable}
			placeholder="1-2-port1"
			description={t('usbled.absent_help')}
			testid="usbled-field-absent"
		/>
	</Fields>
{/snippet}
