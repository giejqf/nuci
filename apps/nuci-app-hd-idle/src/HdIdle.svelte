<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Disk idle timers: service state, one timer per disk (uci hd-idle,
	in order: the last enabled entry of a disk counts), and the attached disks
	with their counters. Nothing here wakes a disk: sysfs and /proc only.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		DataTable,
		Fields,
		formatBytes,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { hdIdleApi, type Disk, type Status } from './api';
	import { disk, formatDelay, interval, sectorBytes, timerState, UNITS } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(hdIdleApi(host));

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);

	const writable = $derived(host.uci.canWrite('hd-idle'));
	const canControl = $derived(host.hasAccess('nuci-app-hd-idle', 'write'));
	const working = $derived(busy || uci.busy || !!status?.job.running);
	const usable = $derived((status?.disks ?? []).filter((d) => d.supported));

	const message = (e: unknown) => String((e as Error)?.message ?? e);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}
	onMount(() => {
		host.uci.load('hd-idle').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	const option = (section: string, name: string) =>
		String(uci.get('hd-idle', section, name) ?? '');
	const unit = (section: string) => option(section, 'idle_time_unit') || 'minutes';
	const delay = (section: string) =>
		formatDelay(option(section, 'idle_time_interval') || '10', unit(section), host.locale) ||
		t('hdidle.never');
	const stateOf = (section: string) =>
		timerState(
			uci.sections('hd-idle', 'hd-idle').map((s) => ({
				id: s['.name'],
				disk: String(s['disk'] ?? ''),
				enabled: s['enabled'] === '1',
			})),
			section,
			status?.disks.map((d) => d.name),
		);
	// virtio has a number in place of a vendor.
	const model = (d: Disk) =>
		[d.vendor, d.model].filter((x) => x && !x.startsWith('0x')).join(' ');
	const TRANSPORTS: Record<string, string> = {
		usb: 'USB',
		sata: 'SATA',
		scsi: 'SCSI',
		nvme: 'NVMe',
		virtio: 'virtio',
	};
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('hdidle.help')}>
	{#if status}
		{@const none = !status.profiles.some((p) => p.enabled)}
		<ServiceControls
			testid="hdidle"
			running={status.running}
			enabled={status.boot}
			{canControl}
			busy={working}
			blocked={none || status.errors.length > 0}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if none}
			<Alert testid="hdidle-none">{t('hdidle.none_enabled')}</Alert>
		{/if}
		{#each status.errors as issue (issue.id + issue.code)}
			<Alert kind="error">
				{t(`hdidle.issue.${issue.code}`, {
					disk: status.profiles.find((p) => p.id === issue.id)?.disk || issue.id,
				})}
			</Alert>
		{/each}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('hd-idle')}
	<Section title={t('hdidle.timers')} description={t('hdidle.order_help')}>
		<SectionList
			config="hd-idle"
			type="hd-idle"
			movable
			columns={[
				{ option: 'disk', label: t('hdidle.disk'), mono: true },
				{
					option: 'idle_time_interval',
					label: t('hdidle.delay'),
					format: (_, section) => delay(section),
				},
				{ option: 'enabled', label: t('hdidle.state') },
			]}
			{cell}
			defaults={{
				enabled: '1',
				disk: usable[0]?.name ?? '',
				idle_time_interval: '10',
				idle_time_unit: 'minutes',
			}}
			addLabel={t('hdidle.add')}
			editTitle={t('hdidle.timer')}
			empty={t('hdidle.no_timers')}
			testid="hdidle-profiles"
		>
			{#snippet editor(name)}
				<Toggle
					label={t('hdidle.enabled')}
					uci="hd-idle.{name}.enabled"
					testid="hdidle-enabled"
				/>
				<Select
					label={t('hdidle.disk')}
					description={usable.length ? undefined : t('hdidle.no_disks')}
					uci="hd-idle.{name}.disk"
					options={usable.map((d) => ({
						value: d.name,
						label: [d.name, model(d)].filter(Boolean).join(', '),
					}))}
					validate={disk}
					testid="hdidle-disk"
				/>
				<Fields>
					<TextField
						label={t('hdidle.delay')}
						description={t('hdidle.zero_help')}
						uci="hd-idle.{name}.idle_time_interval"
						validate={(v) => interval(v, unit(name))}
						placeholder="10"
						testid="hdidle-interval"
					/>
					<Select
						label={t('hdidle.unit')}
						uci="hd-idle.{name}.idle_time_unit"
						default="minutes"
						options={UNITS.map((value) => ({
							value,
							label: t(`hdidle.unit.${value}`),
						}))}
						testid="hdidle-unit"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
{/if}

{#if status}
	<Section title={t('hdidle.devices')} description={t('hdidle.devices_help')}>
		<DataTable
			testid="hdidle-devices"
			rows={status.disks}
			rowKey={(d) => d.name}
			rowTestid={(d) => `hdidle-device-${d.name}`}
			columns={[
				{ key: 'name', label: t('hdidle.disk'), mono: true },
				{ key: 'model', label: t('hdidle.model') },
				{ key: 'transport', label: t('hdidle.transport') },
				{ key: 'size', label: t('hdidle.size'), align: 'right' },
				{ key: 'read', label: t('hdidle.read'), align: 'right' },
				{ key: 'written', label: t('hdidle.written'), align: 'right' },
				{ key: 'supported', label: t('hdidle.timer') },
			]}
			empty={t('hdidle.no_devices')}
			cell={deviceCell}
		/>
		{#if status.truncated}<Alert kind="warning">{t('hdidle.truncated')}</Alert>{/if}
	</Section>
{/if}

{#snippet cell(column: { option: string }, section: string, text: string)}
	{#if column.option === 'enabled'}
		{@const now = stateOf(section)}
		<Badge kind={now === 'active' ? 'success' : now === 'missing' ? 'warning' : 'neutral'}
			>{t(`hdidle.state.${now}`)}</Badge
		>
	{:else}
		{text}
	{/if}
{/snippet}

{#snippet deviceCell(d: Disk, column: { key: string })}
	{#if column.key === 'name'}
		{d.name}
	{:else if column.key === 'model'}
		{model(d) || '—'}
	{:else if column.key === 'transport'}
		{TRANSPORTS[d.transport] ?? '—'}
	{:else if column.key === 'supported'}
		{t(
			!d.supported
				? 'hdidle.unsupported'
				: d.rotational
					? 'hdidle.possible'
					: 'hdidle.not_rotating',
		)}
	{:else}
		{formatBytes(
			sectorBytes(
				column.key === 'size'
					? d.sectors
					: column.key === 'read'
						? d.read_sectors
						: d.write_sectors,
			),
		)}
	{/if}
{/snippet}
