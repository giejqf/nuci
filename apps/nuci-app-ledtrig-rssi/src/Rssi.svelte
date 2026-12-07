<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext, UciSection } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, TextField, Select, Modal, getNuciContext, poll } from '@nuci/ui';
	import { rssiApi, type Status, type Action } from './api';
	import {
		idOk,
		monitorFields,
		profileFields,
		validate,
		brightness,
		arithmetic,
	} from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(rssiApi(host)),
		writable = $derived(host.uci.canWrite('system')),
		canRun = $derived(host.hasAccess('nuci-app-ledtrig-rssi', 'write'));
	let st = $state<Status | null>(null),
		qualities = $state<Record<string, number | null>>({}),
		error = $state(''),
		busy = $state(false),
		open = $state(false),
		kind = $state('monitor'),
		editing = $state<string | null>(null),
		monitorId = $state(''),
		values = $state<Record<string, string>>({}),
		dialogError = $state(''),
		preview = $state(50);
	const working = $derived(busy || uci.busy || !!st?.job.running),
		monitors = $derived(uci.sections('system', 'rssid')),
		profiles = $derived(uci.sections('system', 'led'));
	async function refresh() {
		try {
			st = await api.status();
			const devs = [...new Set(monitors.map((m) => String(m.dev ?? '')).filter(Boolean))];
			const pairs = await Promise.all(
				devs.slice(0, 32).map(async (dev) => [dev, await api.quality(dev)] as const),
			);
			qualities = Object.fromEntries(pairs);
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('system').catch((e) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function edit(nextKind: string, id: string | null) {
		kind = nextKind;
		editing = id;
		const s = id ? uci.getSection('system', id) : null;
		monitorId = id ?? '';
		values =
			kind === 'monitor'
				? {
						dev: String(s?.dev ?? st?.wireless[0] ?? ''),
						refresh: String(s?.refresh ?? '200000'),
						threshold: String(s?.threshold ?? '1'),
					}
				: {
						name: String(s?.name ?? ''),
						sysfs: String(s?.sysfs ?? st?.leds[0]?.name ?? ''),
						iface: String(s?.iface ?? monitors[0]?.['.name'] ?? ''),
						minq: String(s?.minq ?? '0'),
						maxq: String(s?.maxq ?? '100'),
						offset: String(s?.offset ?? '0'),
						factor: String(s?.factor ?? '1'),
					};
		dialogError = '';
		preview = 50;
		open = true;
	}
	function done() {
		if (!writable) return;
		const invalid = validate(kind, values);
		if (invalid) {
			dialogError = t('rssi.invalid', { field: t(`rssi.field_${invalid}`) });
			return;
		}
		if (kind === 'monitor') {
			if (!editing && (!idOk(monitorId) || uci.getSection('system', monitorId))) {
				dialogError = t('rssi.id_invalid');
				return;
			}
			if (monitors.some((m) => m['.name'] !== editing && m.dev === values.dev)) {
				dialogError = t('rssi.duplicate_device');
				return;
			}
			if (!editing && monitors.length >= 32) {
				dialogError = t('rssi.limit');
				return;
			}
		} else {
			if (!monitors.some((m) => m['.name'] === values.iface)) {
				dialogError = t('rssi.missing_monitor');
				return;
			}
			if (profiles.some((p) => p['.name'] !== editing && p.sysfs === values.sysfs)) {
				dialogError = t('rssi.duplicate_led');
				return;
			}
			if (!editing && profiles.length >= 128) {
				dialogError = t('rssi.limit');
				return;
			}
		}
		const options = { ...values, ...(kind === 'profile' ? { trigger: 'rssi' } : {}) };
		if (!editing)
			uci.add(
				'system',
				kind === 'monitor' ? 'rssid' : 'led',
				kind === 'monitor' ? monitorId : undefined,
				options,
			);
		else
			for (const [key, v] of Object.entries(options))
				if (uci.get('system', editing, key) !== v)
					uci.set('system', editing, key, v || null);
		open = false;
	}
	function removeMonitor(id: string) {
		if (profiles.some((p) => p.trigger === 'rssi' && p.iface === id)) {
			error = t('rssi.in_use');
			return;
		}
		uci.remove('system', id);
	}
	const number = (n: number | null | undefined) =>
		n == null ? '—' : new Intl.NumberFormat(host.locale).format(n);
	function actual(row: UciSection) {
		return st?.leds.find((l) => l.name === row.sysfs);
	}
</script>

<Section title={t('rssi.nav')} description={t('rssi.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('rssi.read_only')}</p>{/if}
	{#if st}<p data-testid="rssi-ready">
			<span class="badge badge-ghost">{t(st.running ? 'rssi.running' : 'rssi.stopped')}</span>
			<span class="badge badge-ghost">{t(st.boot ? 'rssi.boot_on' : 'rssi.boot_off')}</span>
		</p>
		<div class="flex flex-wrap gap-2 my-3">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					type="button"
					class="btn btn-sm"
					disabled={working ||
						!canRun ||
						(['start', 'restart'].includes(action) &&
							(st.eligible === 0 || st.issues.length > 0))}
					onclick={() => run(action as Action)}
					data-testid={`rssi-${action}`}>{t(`rssi.${action}`)}</button
				>{/each}
		</div>
		{#if st.leds.length === 0}<p>{t('rssi.no_leds')}</p>{/if}{#if st.wireless.length === 0}<p>
				{t('rssi.no_wifi')}
			</p>{/if}
		{#if st.legacy.length}<p>{t('rssi.legacy')}</p>{/if}
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('rssi.job_failed', { code: st.job.rc })}
			</p>{/if}
		{#each st.issues as issue, i (i)}<p role="alert" class="text-error">
				{issue.id}: {t('rssi.invalid', { field: t(`rssi.field_${issue.field}`) })}
			</p>{/each}
	{/if}
</Section>
{#if uci.isLoaded('system')}
	<Section title={t('rssi.monitors')} description={t('rssi.monitors_help')}>
		<button
			type="button"
			class="btn btn-sm my-3"
			disabled={!writable || working}
			onclick={() => edit('monitor', null)}
			data-testid="rssi-add-monitor">{t('rssi.add_monitor')}</button
		>
		<table class="table">
			<thead
				><tr
					>{#each ['id', 'dev', 'quality', 'actions'] as c (c)}<th scope="col"
							>{t(`rssi.column_${c}`)}</th
						>{/each}</tr
				></thead
			><tbody
				>{#each monitors as row (row['.name'])}<tr
						data-testid={`rssi-monitor-${row['.name']}`}
						><th scope="row">{row['.name']}</th><td>{row.dev}</td><td
							>{qualities[String(row.dev)] == null
								? t('rssi.unavailable')
								: t('rssi.percent', {
										value: number(qualities[String(row.dev)]),
									})}</td
						><td
							><button
								type="button"
								class="btn btn-ghost btn-sm"
								disabled={working}
								onclick={() => edit('monitor', row['.name'])}
								data-testid={`rssi-edit-monitor-${row['.name']}`}
								>{t(writable ? 'rssi.edit' : 'rssi.view')}</button
							><button
								type="button"
								class="btn btn-ghost btn-sm"
								disabled={!writable || working}
								onclick={() => removeMonitor(row['.name'])}
								data-testid={`rssi-remove-monitor-${row['.name']}`}
								>{t('rssi.remove')}</button
							></td
						></tr
					>{:else}<tr><td colspan="4">{t('rssi.empty')}</td></tr>{/each}</tbody
			>
		</table>
	</Section>
	<Section title={t('rssi.profiles')} description={t('rssi.profiles_help')}>
		<button
			type="button"
			class="btn btn-sm my-3"
			disabled={!writable || working}
			onclick={() => edit('profile', null)}
			data-testid="rssi-add-profile">{t('rssi.add_profile')}</button
		>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="overflow-x-auto" role="region" aria-label={t('rssi.profiles')} tabindex="0">
			<table class="table">
				<thead
					><tr
						>{#each ['name', 'led', 'monitor', 'trigger', 'brightness', 'actions'] as c (c)}<th
								scope="col">{t(`rssi.column_${c}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each profiles as row (row['.name'])}<tr
							data-testid={`rssi-profile-${row['.name']}`}
							><th scope="row">{row.name ?? row['.name']}</th><td>{row.sysfs}</td><td
								>{row.trigger === 'rssi' ? row.iface : '—'}</td
							><td>{row.trigger ?? 'none'}</td><td
								>{number(actual(row)?.brightness)} / {number(actual(row)?.max)}</td
							><td
								><button
									type="button"
									class="btn btn-ghost btn-sm"
									disabled={working}
									onclick={() => edit('profile', row['.name'])}
									data-testid={`rssi-edit-profile-${row['.name']}`}
									>{t(
										!writable
											? 'rssi.view'
											: row.trigger === 'rssi'
												? 'rssi.edit'
												: 'rssi.convert',
									)}</button
								><button
									type="button"
									class="btn btn-ghost btn-sm"
									disabled={!writable || working || row.trigger !== 'rssi'}
									onclick={() => uci.remove('system', row['.name'])}
									data-testid={`rssi-remove-profile-${row['.name']}`}
									>{t('rssi.remove')}</button
								></td
							></tr
						>{:else}<tr><td colspan="6">{t('rssi.empty')}</td></tr>{/each}</tbody
				>
			</table>
		</div>
	</Section>{/if}
<Modal
	bind:open
	title={t(kind === 'monitor' ? 'rssi.monitor_title' : 'rssi.profile_title')}
	testid="rssi-editor"
>
	{#if open}
		{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		{#if kind === 'monitor'}<TextField
				label={t('rssi.monitor_id')}
				bind:value={monitorId}
				readonly={!writable || !!editing}
				testid="rssi-monitor-id"
			/>
			{#each monitorFields as key (key)}<TextField
					label={t(`rssi.field_${key}`)}
					bind:value={values[key]}
					readonly={!writable}
					description={key === 'refresh'
						? t('rssi.refresh_help')
						: key === 'threshold'
							? t('rssi.threshold_help')
							: t('rssi.devices', {
									names: (st?.wireless ?? []).join(', ') || t('rssi.empty'),
								})}
					testid={`rssi-field-${key}`}
				/>{/each}
		{:else}
			{#each profileFields as key (key)}{#if key === 'iface'}<Select
						label={t('rssi.field_iface')}
						bind:value={values.iface}
						options={[
							{ value: '', label: t('rssi.choose_monitor') },
							...monitors.map((m) => ({
								value: m['.name'],
								label: `${m['.name']} (${m.dev ?? ''})`,
							})),
						]}
						readonly={!writable}
						testid="rssi-field-iface"
					/>{:else}<TextField
						label={t(`rssi.field_${key}`)}
						bind:value={values[key]}
						readonly={!writable}
						description={key === 'sysfs'
							? t('rssi.devices', {
									names:
										(st?.leds ?? []).map((l) => l.name).join(', ') ||
										t('rssi.empty'),
								})
							: undefined}
						testid={`rssi-field-${key}`}
					/>{/if}{/each}
			<p>{t('rssi.formula')}</p>
			<label class="block"
				><span class="label text-base-content"
					>{t('rssi.preview_quality', { quality: preview })}</span
				><input
					type="range"
					class="range"
					min="0"
					max="100"
					step="1"
					bind:value={preview}
					data-testid="rssi-preview-quality"
				/></label
			>
			{#if arithmetic(values.offset ?? '', values.factor ?? '')}<p
					data-testid="rssi-preview-value"
				>
					{t('rssi.preview_brightness', {
						brightness: brightness(
							preview,
							Number(values.minq),
							Number(values.maxq),
							Number(values.offset),
							Number(values.factor),
						),
					})}
				</p>{/if}
		{/if}
		<div class="modal-action">
			<button
				type="button"
				class="btn"
				onclick={() => (open = false)}
				data-testid="rssi-cancel">{t('rssi.cancel')}</button
			><button
				type="button"
				class="btn btn-primary"
				disabled={!writable}
				onclick={done}
				data-testid="rssi-done">{t('rssi.done')}</button
			>
		</div>
	{/if}
</Modal>
