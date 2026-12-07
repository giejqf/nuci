<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { DataTable, Modal, poll, Section, Stat, Toggle } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { advancedRebootApi, type Status, type Slot } from './api';
	let { host }: { host: HostContext } = $props();
	const api = $derived(advancedRebootApi(host));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false);
	let action = $state<{
		kind: 'select' | 'poweroff' | 'reboot';
		bank: number;
		expected: number;
	} | null>(null);
	let acknowledged = $state(false);
	let scheduled = $state<'reboot' | 'poweroff' | null>(null);
	const writable = $derived(host.hasAccess('nuci-app-advanced-reboot', 'write'));
	const working = $derived(
		busy || !!st?.job.running || !!st?.inspection.running || scheduled !== null,
	);
	const oneWay = $derived(action?.kind === 'select' && action.bank === st?.one_way);
	async function refresh() {
		try {
			st = await api.status();
			if (scheduled && !st.job.running && st.job.rc != null && st.job.rc !== 0) {
				scheduled = null;
				error = t('advanced-reboot.failed', { code: st.job.rc });
			}
		} catch (e) {
			if (!scheduled) error = String((e as Error).message ?? e);
		}
	}
	onMount(() => poll(refresh, 3000));
	function ask(kind: 'select' | 'poweroff' | 'reboot', bank = 0) {
		acknowledged = false;
		action = { kind, bank, expected: st?.selected ?? 0 };
	}
	async function confirm() {
		if (!action || !writable || (oneWay && !acknowledged)) return;
		busy = true;
		error = '';
		try {
			if (action.kind === 'select')
				await api.select(action.bank, action.expected, acknowledged);
			else if (action.kind === 'reboot') await api.reboot();
			else await api.poweroff();
			scheduled = action.kind === 'poweroff' ? 'poweroff' : 'reboot';
			action = null;
		} catch (e) {
			error = String((e as Error).message ?? e);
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
			error = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}

	const image = (row: Slot) =>
		st?.details?.find((info) => info.bank === row.id)?.description ||
		row.firmware ||
		row.label ||
		t('advanced-reboot.unknown_image');
</script>

<Section title={t('advanced-reboot.nav')} description={t('advanced-reboot.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if scheduled}<p role="status">{t(`advanced-reboot.scheduled_${scheduled}`)}</p>{/if}
	{#if st}
		<dl>
			<Stat label={t('advanced-reboot.device')} value={st.name || st.board} /><Stat
				label={t('advanced-reboot.board')}
				value={st.board}
				testid="ar-board"
			/>
		</dl>
		{#if st.inspection?.running}<p role="status">{t('advanced-reboot.inspect_running')}</p>{/if}
		{#if !writable}<p>{t('advanced-reboot.read_only')}</p>{/if}
		{#if !st.supported}
			<p class="alert" data-testid="ar-unsupported">
				{t(`advanced-reboot.reason_${st.reason ?? 'unknown_board'}`)}
			</p>
		{:else}
			<dl>
				<Stat
					label={t('advanced-reboot.active')}
					value={st.active ?? t('advanced-reboot.unknown')}
				/><Stat
					label={t('advanced-reboot.selected')}
					value={st.selected ?? t('advanced-reboot.unknown')}
				/>
			</dl>
		{/if}
		{#if writable}
			<div class="flex flex-wrap gap-2">
				<button
					type="button"
					class="btn btn-sm"
					disabled={working || !st.reboot}
					onclick={() => ask('reboot')}
					data-testid="ar-reboot">{t('advanced-reboot.reboot')}</button
				>
				<button
					type="button"
					class="btn btn-sm btn-error"
					disabled={working || !st.poweroff}
					onclick={() => ask('poweroff')}
					data-testid="ar-poweroff">{t('advanced-reboot.poweroff')}</button
				>
			</div>
		{/if}
	{/if}
</Section>
{#if st?.supported}
	<Section title={t('advanced-reboot.slots')} description={t('advanced-reboot.image_help')}>
		<DataTable
			rows={st.slots}
			rowKey={(row) => row.id}
			testid="ar-slots"
			columns={[
				{ key: 'id', label: t('advanced-reboot.slot') },
				{ key: 'firmware', label: t('advanced-reboot.firmware'), value: image },
				{ key: 'kernel', label: t('advanced-reboot.kernel') },
				{ key: 'root', label: t('advanced-reboot.root') },
				{ key: 'action', label: t('advanced-reboot.actions'), sortable: false },
			]}
		>
			{#snippet cell(row, column)}
				{#if column.key === 'action'}
					{#if writable}<button
							type="button"
							class="btn btn-xs"
							disabled={working}
							onclick={() => inspect(row.id)}
							data-testid="ar-inspect-{row.id}">{t('advanced-reboot.inspect')}</button
						>{/if}
					{#if row.selected}<span class="badge">{t('advanced-reboot.selected')}</span>
					{:else if writable}<button
							type="button"
							class="btn btn-sm"
							disabled={working}
							onclick={() => ask('select', row.id)}
							data-testid="ar-select-{row.id}"
							>{t('advanced-reboot.boot_slot', { number: row.id })}</button
						>{/if}
				{:else if column.key === 'firmware'}{image(row)}
					{@const details = st?.details?.find((info) => info.bank === row.id)}
					{#if details?.error}<p class="text-base-content/70 text-xs">
							{t(`advanced-reboot.inspect_${details.error}`)}
						</p>{/if}
				{:else if column.key === 'kernel'}{row.kernel ?? '—'}
				{:else if column.key === 'root'}{row.root ?? '—'}
				{:else}{row.id}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}
<Modal
	open={action !== null}
	title={t(
		action?.kind === 'poweroff' ? 'advanced-reboot.poweroff' : 'advanced-reboot.confirm_reboot',
	)}
	locked={busy}
	onclose={() => {
		action = null;
	}}
	testid="ar-confirm"
>
	<p>
		{action?.kind === 'poweroff'
			? t('advanced-reboot.poweroff_help')
			: action?.kind === 'select'
				? t('advanced-reboot.switch_help', { number: action.bank })
				: t('advanced-reboot.reboot_help')}
	</p>
	{#if oneWay}<p class="alert alert-warning mt-3">{t('advanced-reboot.one_way')}</p>
		<Toggle
			label={t('advanced-reboot.acknowledge')}
			bind:checked={acknowledged}
			testid="ar-acknowledge"
		/>{/if}
	{#snippet actions()}
		<button
			type="button"
			class="btn btn-ghost"
			disabled={busy}
			onclick={() => {
				action = null;
			}}
			data-testid="ar-cancel">{t('advanced-reboot.cancel')}</button
		>
		<button
			type="button"
			class="btn btn-error"
			disabled={busy || (oneWay && !acknowledged)}
			onclick={confirm}
			data-testid="ar-confirm-action"
			>{t(
				action?.kind === 'poweroff' ? 'advanced-reboot.poweroff' : 'advanced-reboot.reboot',
			)}</button
		>
	{/snippet}
</Modal>
