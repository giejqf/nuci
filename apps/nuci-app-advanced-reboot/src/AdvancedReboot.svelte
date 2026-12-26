<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- System → Advanced reboot: choose the firmware bank to boot, reboot, power off. -->
<script lang="ts">
	import { Power, RotateCw } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Loading,
		Modal,
		poll,
		Section,
		Stat,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { advancedRebootApi, type Slot, type Status } from './api';

	let { host }: { host: HostContext } = $props();
	const api = $derived(advancedRebootApi(host));
	const writable = $derived(host.hasAccess('nuci-app-advanced-reboot', 'write'));

	interface Action {
		kind: 'select' | 'poweroff' | 'reboot';
		bank: number;
		/** The selection the user saw; the router refuses the switch if it changed since. */
		expected: number;
	}

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	let action = $state<Action | null>(null);
	let refused = $state('');
	let acknowledged = $state(false);
	let scheduled = $state<'reboot' | 'poweroff' | null>(null);

	const working = $derived(
		busy || !!status?.job.running || !!status?.inspection.running || scheduled !== null,
	);
	const oneWay = $derived(action?.kind === 'select' && action.bank === status?.one_way);
	const powersOff = $derived(action?.kind === 'poweroff');

	const message = (e: unknown) => String((e as Error).message ?? e);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
			if (scheduled && !status.job.running && status.job.rc) {
				scheduled = null;
				toasts.error(t('advanced-reboot.failed', { code: status.job.rc }));
			}
		} catch (e) {
			// Losing the connection is what the user asked for.
			if (!scheduled) error = message(e);
		}
	}
	onMount(() => poll(refresh, 3000));

	function ask(kind: Action['kind'], bank = 0) {
		acknowledged = false;
		refused = '';
		action = { kind, bank, expected: status?.selected ?? 0 };
	}

	async function confirm() {
		if (!action || !writable || (oneWay && !acknowledged)) return;
		busy = true;
		refused = '';
		try {
			if (action.kind === 'select')
				await api.select(action.bank, action.expected, acknowledged);
			else if (action.kind === 'reboot') await api.reboot();
			else await api.poweroff();
			scheduled = action.kind === 'poweroff' ? 'poweroff' : 'reboot';
			action = null;
		} catch (e) {
			refused = message(e);
		} finally {
			busy = false;
		}
	}

	async function inspect(bank: number) {
		busy = true;
		try {
			await api.inspect(bank);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	const details = (slot: Slot) => status?.details?.find((info) => info.bank === slot.id);
	const image = (slot: Slot) =>
		details(slot)?.description ||
		slot.firmware ||
		slot.label ||
		t('advanced-reboot.unknown_image');
</script>

{#if !writable}<Alert>{t('advanced-reboot.read_only')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if scheduled}<Alert kind="warning">{t(`advanced-reboot.scheduled_${scheduled}`)}</Alert>{/if}

<Section title={t('advanced-reboot.device')} description={t('advanced-reboot.help')}>
	{#if status}
		<dl>
			<Stat label={t('advanced-reboot.name')} value={status.name || status.board} />
			<Stat label={t('advanced-reboot.board')} value={status.board} testid="ar-board" />
			{#if status.supported}
				<Stat
					label={t('advanced-reboot.active')}
					value={status.active ?? t('advanced-reboot.unknown')}
				/>
				<Stat
					label={t('advanced-reboot.selected')}
					value={status.selected ?? t('advanced-reboot.unknown')}
				/>
			{/if}
		</dl>
		{#if !status.supported}
			<Alert testid="ar-unsupported"
				>{t(`advanced-reboot.reason_${status.reason ?? 'unknown_board'}`)}</Alert
			>
		{/if}
		{#if writable}
			<div class="flex flex-wrap gap-2">
				<Button
					icon={RotateCw}
					disabled={working || !status.reboot}
					onclick={() => ask('reboot')}
					testid="ar-reboot">{t('advanced-reboot.reboot')}</Button
				>
				<Button
					icon={Power}
					disabled={working || !status.poweroff}
					onclick={() => ask('poweroff')}
					testid="ar-poweroff">{t('advanced-reboot.poweroff')}</Button
				>
			</div>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if status?.supported}
	<Section title={t('advanced-reboot.slots')} description={t('advanced-reboot.image_help')}>
		<DataTable
			testid="ar-slots"
			rows={status.slots}
			rowKey={(slot) => slot.id}
			columns={[
				{ key: 'id', label: t('advanced-reboot.slot') },
				{ key: 'firmware', label: t('advanced-reboot.firmware'), value: image },
				{ key: 'kernel', label: t('advanced-reboot.kernel'), mono: true },
				{ key: 'root', label: t('advanced-reboot.root'), mono: true },
				...(writable
					? [{ key: 'action', label: t('ui.actions'), align: 'right' as const }]
					: []),
			]}
		>
			{#snippet cell(slot, column)}
				{#if column.key === 'id'}
					{slot.id}
				{:else if column.key === 'firmware'}
					{@const problem = details(slot)?.error}
					<div class="flex flex-col gap-1">
						<span>{image(slot)}</span>
						{#if problem}<span class="text-base-content/70 text-xs"
								>{t(`advanced-reboot.inspect_${problem}`)}</span
							>{/if}
						{#if slot.active || slot.selected}
							<span class="flex flex-wrap gap-2 @max-[43rem]:justify-end">
								{#if slot.active}<Badge kind="success"
										>{t('advanced-reboot.running')}</Badge
									>{/if}
								{#if slot.selected}<Badge>{t('advanced-reboot.next')}</Badge>{/if}
							</span>
						{/if}
					</div>
				{:else if column.key === 'action'}
					<span class="inline-flex flex-wrap justify-end gap-2">
						<Button
							size="xs"
							disabled={working}
							onclick={() => inspect(slot.id)}
							testid="ar-inspect-{slot.id}">{t('advanced-reboot.inspect')}</Button
						>
						{#if !slot.selected}<Button
								size="xs"
								disabled={working}
								onclick={() => ask('select', slot.id)}
								testid="ar-select-{slot.id}"
								>{t('advanced-reboot.boot_slot', { number: slot.id })}</Button
							>{/if}
					</span>
				{:else}
					{(column.key === 'kernel' ? slot.kernel : slot.root) ?? '—'}
				{/if}
			{/snippet}
		</DataTable>
		{#if status.inspection.running}<Loading label={t('advanced-reboot.inspecting')} />{/if}
	</Section>
{/if}

<Modal
	open={action !== null}
	title={t(powersOff ? 'advanced-reboot.poweroff' : 'advanced-reboot.reboot')}
	locked={busy}
	onclose={() => (action = null)}
	testid="ar-confirm"
>
	<div class="flex flex-col gap-3">
		{#if refused}<Alert kind="error">{refused}</Alert>{/if}
		<p>
			{powersOff
				? t('advanced-reboot.poweroff_help')
				: action?.kind === 'select'
					? t('advanced-reboot.switch_help', { number: action.bank })
					: t('advanced-reboot.reboot_help')}
		</p>
		{#if oneWay}
			<Alert kind="warning">{t('advanced-reboot.one_way')}</Alert>
			<Toggle
				label={t('advanced-reboot.acknowledge')}
				bind:checked={acknowledged}
				testid="ar-acknowledge"
			/>
		{/if}
	</div>
	{#snippet actions()}
		<Button kind="ghost" disabled={busy} onclick={() => (action = null)} testid="ar-cancel"
			>{t('ui.cancel')}</Button
		>
		<Button
			kind="danger"
			disabled={busy || (oneWay && !acknowledged)}
			{busy}
			onclick={confirm}
			testid="ar-confirm-action"
			>{t(powersOff ? 'advanced-reboot.poweroff' : 'advanced-reboot.reboot')}</Button
		>
	{/snippet}
</Modal>
