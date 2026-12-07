<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, TextField, Modal, getNuciContext, poll } from '@nuci/ui';
	import { usbledApi, type Status } from './api';
	import { fields, validate, selection } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(usbledApi(host)),
		writable = $derived(host.uci.canWrite('system')),
		canApply = $derived(host.hasAccess('nuci-app-ledtrig-usbport', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		open = $state(false),
		editing = $state<string | null>(null),
		values = $state<Record<string, string>>({}),
		dialogError = $state('');
	const rows = $derived(uci.sections('system', 'led')),
		working = $derived(busy || uci.busy || !!st?.job.running),
		available = $derived(st?.leds.some((l) => l.available) ?? false);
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
				key === 'port'
					? Array.isArray(row?.port)
						? row.port.join(' ')
						: String(row?.port ?? '')
					: String(row?.[key] ?? (key === 'sysfs' ? (st?.leds[0]?.name ?? '') : '')),
			]),
		);
		dialogError = '';
		open = true;
	}
	function done() {
		if (!writable) return;
		const invalid = validate(values);
		if (invalid) {
			dialogError = t('usbled.invalid', { field: t(`usbled.field_${invalid}`) });
			return;
		}
		if (rows.some((r) => r['.name'] !== editing && r.sysfs === values.sysfs)) {
			dialogError = t('usbled.duplicate');
			return;
		}
		if (!editing) {
			if (rows.length >= 128) {
				dialogError = t('usbled.limit');
				return;
			}
			uci.add('system', 'led', undefined, {
				...Object.fromEntries(
					Object.entries(values).filter(([key, v]) => key !== 'port' && v !== ''),
				),
				trigger: 'usbport',
				...(values.port ? { port: selection(values.port)! } : {}),
			});
		} else {
			uci.set('system', editing, 'trigger', 'usbport');
			for (const key of fields)
				uci.set(
					'system',
					editing,
					key,
					key === 'port'
						? selection(values.port ?? '')?.length
							? selection(values.port ?? '')
							: null
						: values[key] || null,
				);
		}
		open = false;
	}
</script>

<Section title={t('usbled.nav')} description={t('usbled.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('usbled.read_only')}</p>{/if}
	{#if st}<p data-testid="usbled-ready">
			{t(available ? 'usbled.available' : 'usbled.unavailable')}
		</p>
		<button
			type="button"
			class="btn btn-sm my-3"
			disabled={!canApply || working || !available || st.issues.length > 0}
			onclick={apply}
			data-testid="usbled-apply">{t('usbled.refresh')}</button
		>
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('usbled.failed', { code: st.job.rc })}
			</p>{/if}
		{#each st.issues as issue, i (i)}<p role="alert" class="text-error">
				{issue.id}: {t('usbled.invalid', { field: t(`usbled.field_${issue.field}`) })}
			</p>{/each}
		{#each st.profiles.filter((p) => p.missing.length) as profile (profile.id)}<p>
				{t('usbled.missing', { id: profile.id, ports: profile.missing.join(', ') })}
			</p>{/each}
		{#each st.leds as led (led.name)}<p data-testid={`usbled-output-${led.name}`}>
				{led.name}: {led.active}, {led.brightness ?? '—'}
			</p>{/each}
		<p>
			{t('usbled.hardware', {
				names:
					st.leds
						.filter((l) => l.available)
						.map((l) => l.name)
						.join('; ') || t('usbled.empty'),
			})}
		</p>
	{/if}
</Section>
{#if uci.isLoaded('system')}<Section
		title={t('usbled.profiles')}
		description={t('usbled.profiles_help')}
	>
		<button
			type="button"
			class="btn btn-sm my-3"
			disabled={!writable || working}
			onclick={() => edit(null)}
			data-testid="usbled-add">{t('usbled.add')}</button
		>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="overflow-x-auto" role="region" aria-label={t('usbled.profiles')} tabindex="0">
			<table class="table">
				<thead
					><tr
						>{#each ['name', 'sysfs', 'trigger', 'ports', 'actions'] as key (key)}<th
								scope="col">{t(`usbled.column_${key}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each rows as row (row['.name'])}<tr
							data-testid={`usbled-profile-${row['.name']}`}
							><th scope="row">{row.name ?? row['.name']}</th><td>{row.sysfs}</td><td
								>{row.trigger ?? 'none'}</td
							><td
								>{Array.isArray(row.port)
									? row.port.join(', ')
									: (row.port ?? t('usbled.none'))}</td
							><td
								><button
									type="button"
									class="btn btn-ghost btn-sm"
									disabled={working}
									onclick={() => edit(row['.name'])}
									data-testid={`usbled-edit-${row['.name']}`}
									>{t(
										!writable
											? 'usbled.view'
											: row.trigger === 'usbport'
												? 'usbled.edit'
												: 'usbled.convert',
									)}</button
								><button
									type="button"
									class="btn btn-ghost btn-sm"
									disabled={!writable || working || row.trigger !== 'usbport'}
									onclick={() => uci.remove('system', row['.name'])}
									data-testid={`usbled-remove-${row['.name']}`}
									>{t('usbled.remove')}</button
								></td
							></tr
						>{:else}<tr><td colspan="5">{t('usbled.empty')}</td></tr>{/each}</tbody
				>
			</table>
		</div>
	</Section>{/if}
<Modal bind:open title={t('usbled.editor')} testid="usbled-editor">
	{#if open}
		{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		{#each fields as key (key)}
			<TextField
				label={t(`usbled.field_${key}`)}
				bind:value={values[key]}
				readonly={!writable}
				description={key === 'port'
					? t('usbled.port_help')
					: key === 'sysfs'
						? t('usbled.devices', {
								names:
									(st?.leds ?? []).map((l) => l.name).join(', ') ||
									t('usbled.empty'),
							})
						: undefined}
				testid={`usbled-field-${key}`}
			/>
		{/each}
		<fieldset class="fieldset">
			<legend class="fieldset-legend">{t('usbled.available_ports')}</legend>
			{#each st?.ports ?? [] as port (port.name)}
				<label class="label"
					><input
						type="checkbox"
						class="checkbox checkbox-sm"
						disabled={!writable}
						checked={selection(values.port ?? '')?.includes(port.name) ?? false}
						onchange={(e) => {
							const selected = selection(values.port ?? '') ?? [];
							values.port = (
								e.currentTarget.checked
									? [...new Set([...selected, port.name])]
									: selected.filter((p) => p !== port.name)
							).join(' ');
						}}
						data-testid={`usbled-port-${port.name}`}
					/>
					<span
						>{port.name} — {t(
							port.connected ? 'usbled.connected' : 'usbled.disconnected',
						)}{port.product ? `: ${port.product}` : ''}</span
					></label
				>
			{:else}<p>{t('usbled.empty')}</p>{/each}
		</fieldset>
		<p data-testid="usbled-preview">
			{t('usbled.preview', {
				ports: selection(values.port ?? '')?.join(', ') || t('usbled.none'),
			})}
		</p>

		<div class="modal-action">
			<button
				type="button"
				class="btn"
				onclick={() => (open = false)}
				data-testid="usbled-cancel">{t('usbled.cancel')}</button
			><button
				type="button"
				class="btn btn-primary"
				disabled={!writable}
				onclick={done}
				data-testid="usbled-done">{t('usbled.done')}</button
			>
		</div>
	{/if}
</Modal>
