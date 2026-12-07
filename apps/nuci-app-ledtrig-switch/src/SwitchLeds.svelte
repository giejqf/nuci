<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, TextField, Select, Modal, getNuciContext, poll } from '@nuci/ui';
	import { switchledApi, type Status } from './api';
	import { fields, validate, ports, mask } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(switchledApi(host)),
		writable = $derived(host.uci.canWrite('system')),
		canApply = $derived(host.hasAccess('nuci-app-ledtrig-switch', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		open = $state(false),
		editing = $state<string | null>(null),
		values = $state<Record<string, string>>({}),
		dialogError = $state('');
	const rows = $derived(uci.sections('system', 'led')),
		working = $derived(busy || uci.busy || !!st?.job.running),
		available = $derived(st?.leds.some((l) => l.triggers.length > 0) ?? false);
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('system').catch((e) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function apply() {
		busy = true;
		try {
			await api.apply();
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function edit(id: string | null) {
		editing = id;
		const row = id ? uci.getSection('system', id) : null;
		values = Object.fromEntries(
			fields.map((key) => [
				key,
				String(
					row?.[key] ??
						(key === 'trigger'
							? 'switch0'
							: key === 'speed_mask'
								? '0xf'
								: key === 'port_mask'
									? '0'
									: key === 'sysfs'
										? (st?.leds[0]?.name ?? '')
										: ''),
				),
			]),
		);
		if (!['switch0', 'switch1'].includes(values.trigger ?? '')) values.trigger = 'switch0';
		dialogError = '';
		open = true;
	}
	function done() {
		if (!writable) return;
		const invalid = validate(values);
		if (invalid) {
			dialogError = t('switchled.invalid', { field: t(`switchled.field_${invalid}`) });
			return;
		}
		if (rows.some((r) => r['.name'] !== editing && r.sysfs === values.sysfs)) {
			dialogError = t('switchled.duplicate');
			return;
		}
		if (!editing) {
			if (rows.length >= 128) {
				dialogError = t('switchled.limit');
				return;
			}
			uci.add(
				'system',
				'led',
				undefined,
				Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '')),
			);
		} else
			for (const key of fields) {
				const next = values[key] || null;
				if (uci.get('system', editing, key) !== next) uci.set('system', editing, key, next);
			}
		open = false;
	}
</script>

<Section title={t('switchled.nav')} description={t('switchled.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('switchled.read_only')}</p>{/if}
	{#if st}<p data-testid="switchled-ready">
			{t(available ? 'switchled.available' : 'switchled.unavailable')}
		</p>
		<button
			type="button"
			class="btn btn-sm my-3"
			disabled={!canApply || working || !available || st.issues.length > 0}
			onclick={apply}
			data-testid="switchled-apply">{t('switchled.refresh')}</button
		>
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('switchled.failed', { code: st.job.rc })}
			</p>{/if}
		{#each st.issues as issue, i (i)}<p role="alert" class="text-error">
				{issue.id}: {t('switchled.invalid', { field: t(`switchled.field_${issue.field}`) })}
			</p>{/each}
		<p>
			{t('switchled.hardware', {
				names:
					st.leds
						.filter((l) => l.triggers.length)
						.map((l) => `${l.name}: ${l.triggers.join(', ')}`)
						.join('; ') || t('switchled.empty'),
			})}
		</p>
	{/if}
</Section>
{#if uci.isLoaded('system')}<Section
		title={t('switchled.profiles')}
		description={t('switchled.profiles_help')}
	>
		<button
			type="button"
			class="btn btn-sm my-3"
			disabled={!writable || working}
			onclick={() => edit(null)}
			data-testid="switchled-add">{t('switchled.add')}</button
		>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="overflow-x-auto"
			role="region"
			aria-label={t('switchled.profiles')}
			tabindex="0"
		>
			<table class="table">
				<thead
					><tr
						>{#each ['name', 'sysfs', 'trigger', 'masks', 'actions'] as key (key)}<th
								scope="col">{t(`switchled.column_${key}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each rows as row (row['.name'])}<tr
							data-testid={`switchled-profile-${row['.name']}`}
							><th scope="row">{row.name ?? row['.name']}</th><td>{row.sysfs}</td><td
								>{row.trigger ?? 'none'}</td
							><td>{row.port_mask ?? '0'} / {row.speed_mask ?? '0xf'}</td><td
								><button
									type="button"
									class="btn btn-ghost btn-sm"
									disabled={working}
									onclick={() => edit(row['.name'])}
									data-testid={`switchled-edit-${row['.name']}`}
									>{t(
										!writable
											? 'switchled.view'
											: ['switch0', 'switch1'].includes(String(row.trigger))
												? 'switchled.edit'
												: 'switchled.convert',
									)}</button
								><button
									type="button"
									class="btn btn-ghost btn-sm"
									disabled={!writable ||
										working ||
										!['switch0', 'switch1'].includes(String(row.trigger))}
									onclick={() => uci.remove('system', row['.name'])}
									data-testid={`switchled-remove-${row['.name']}`}
									>{t('switchled.remove')}</button
								></td
							></tr
						>{:else}<tr><td colspan="5">{t('switchled.empty')}</td></tr>{/each}</tbody
				>
			</table>
		</div>
	</Section>{/if}
<Modal bind:open title={t('switchled.editor')} testid="switchled-editor">
	{#if open}
		{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		{#each fields as key (key)}{#if key === 'trigger'}<Select
					label={t('switchled.field_trigger')}
					bind:value={values.trigger}
					options={['switch0', 'switch1'].map((value) => ({ value, label: value }))}
					readonly={!writable}
					testid="switchled-field-trigger"
				/>{:else}<TextField
					label={t(`switchled.field_${key}`)}
					bind:value={values[key]}
					readonly={!writable}
					description={key === 'sysfs'
						? t('switchled.devices', {
								names:
									(st?.leds ?? []).map((l) => l.name).join(', ') ||
									t('switchled.empty'),
							})
						: key === 'port_mask'
							? t('switchled.port_help')
							: key === 'speed_mask'
								? t('switchled.speed_help')
								: undefined}
					testid={`switchled-field-${key}`}
				/>{/if}{/each}
		<p data-testid="switchled-port-preview">
			{t('switchled.preview_ports', {
				ports: ports(values.port_mask ?? '').join(', ') || t('switchled.none'),
			})}
		</p>
		<p data-testid="switchled-speed-preview">
			{t('switchled.preview_speed', {
				mask: ((mask(values.speed_mask || '0xf', 255) ?? 15) & 15).toString(16),
			})}
		</p>
		<div class="modal-action">
			<button
				type="button"
				class="btn"
				onclick={() => (open = false)}
				data-testid="switchled-cancel">{t('switchled.cancel')}</button
			><button
				type="button"
				class="btn btn-primary"
				disabled={!writable}
				onclick={done}
				data-testid="switchled-done">{t('switchled.done')}</button
			>
		</div>
	{/if}
</Modal>
