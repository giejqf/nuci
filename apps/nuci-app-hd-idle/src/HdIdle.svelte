<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { ArrowUp, ArrowDown } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Section,
		SectionList,
		Toggle,
		Select,
		TextField,
		getNuciContext,
		poll,
		formatBytes,
	} from '@nuci/ui';
	import { hdIdleApi, type Status, type Action } from './api';
	import { interval, disk } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(hdIdleApi(host));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false);
	const writable = $derived(host.uci.canWrite('hd-idle')),
		working = $derived(busy || uci.busy || !!st?.job.running),
		candidates = $derived((st?.disks ?? []).filter((d) => d.supported && d.rotational)),
		rows = $derived(uci.sections('hd-idle', 'hd-idle'));
	const string = (name: string, option: string) => String(uci.get('hd-idle', name, option) ?? '');
	function seconds(name: string) {
		const n = string(name, 'idle_time_interval') || '10',
			unit = string(name, 'idle_time_unit') || 'minutes';
		return t('hdidle.duration', {
			value: n,
			unit: ['seconds', 'minutes', 'hours', 'days'].includes(unit)
				? t(`hdidle.unit.${unit}`)
				: unit,
		});
	}
	async function refresh() {
		try {
			st = await api.status();
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('hd-idle').catch((e: unknown) => (error = String(e)));
		return poll(refresh, 2000);
	});
	async function run(action: Action) {
		busy = true;
		error = '';
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function move(name: string, delta: number) {
		const all = uci.sections('hd-idle').map((s) => s['.name']),
			index = rows.findIndex((s) => s['.name'] === name),
			target = rows[index + delta]?.['.name'];
		if (!target) return;
		const a = all.indexOf(name),
			b = all.indexOf(target);
		[all[a], all[b]] = [all[b]!, all[a]!];
		uci.order('hd-idle', all);
	}
	const number = (value: string) => new Intl.NumberFormat(host.locale).format(BigInt(value));
</script>

<Section title={t('hdidle.nav')} description={t('hdidle.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('hdidle.read_only')}</p>{/if}
	{#if st}<p data-testid="hdidle-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="hdidle-running"
				>{t(st.running ? 'hdidle.running' : 'hdidle.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="hdidle-boot"
				>{t(st.boot ? 'hdidle.boot_on' : 'hdidle.boot_off')}</span
			>
		</p>
		<div class="flex gap-2 flex-wrap my-3">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					type="button"
					class="btn btn-sm"
					disabled={working || !host.hasAccess('nuci-app-hd-idle', 'write')}
					data-testid={`hdidle-${action}`}
					onclick={() => run(action as Action)}>{t(`hdidle.${action}`)}</button
				>{/each}
		</div>
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('hdidle.job_failed', { code: st.job.rc })}
			</p>{/if}
		{#each st.errors as issue, i (i)}<p role="alert" class="text-error">
				{issue.id}: {t(`hdidle.issue.${issue.code}`)}
			</p>{/each}
	{/if}
	<p>{t('hdidle.compatibility')}</p>
	<p>{t('hdidle.no_probe')}</p>
</Section>
{#if uci.isLoaded('hd-idle')}
	<Section title={t('hdidle.profiles')} description={t('hdidle.order_help')}>
		<SectionList
			config="hd-idle"
			type="hd-idle"
			columns={[
				{ option: 'disk', label: t('hdidle.disk') },
				{
					option: 'enabled',
					label: t('hdidle.enabled'),
					format: (v) => t(v === '1' ? 'hdidle.yes' : 'hdidle.no'),
				},
				{
					option: 'idle_time_interval',
					label: t('hdidle.delay'),
					format: (_, name) => seconds(name),
				},
			]}
			defaults={{
				enabled: '0',
				disk: candidates[0]?.name ?? '',
				idle_time_interval: '10',
				idle_time_unit: 'minutes',
			}}
			testid="hdidle-profiles"
		>
			{#snippet rowActions(name)}<button
					type="button"
					class="btn btn-ghost btn-xs"
					disabled={!writable || working}
					onclick={() =>
						uci.set(
							'hd-idle',
							name,
							'enabled',
							string(name, 'enabled') === '1' ? '0' : '1',
						)}
					>{t(
						string(name, 'enabled') === '1'
							? 'hdidle.disable_profile'
							: 'hdidle.enable_profile',
					)}</button
				><button
					type="button"
					class="btn btn-ghost btn-xs"
					aria-label={t('hdidle.move_up', { disk: string(name, 'disk') })}
					disabled={!writable || working || rows[0]?.['.name'] === name}
					onclick={() => move(name, -1)}><ArrowUp size={14} /></button
				><button
					type="button"
					class="btn btn-ghost btn-xs"
					aria-label={t('hdidle.move_down', { disk: string(name, 'disk') })}
					disabled={!writable || working || rows.at(-1)?.['.name'] === name}
					onclick={() => move(name, 1)}><ArrowDown size={14} /></button
				>{/snippet}
			{#snippet editor(name)}
				<Toggle
					label={t('hdidle.enabled')}
					uci={`hd-idle.${name}.enabled`}
					testid="hdidle-enabled"
				/>
				<Select
					label={t('hdidle.disk')}
					uci={`hd-idle.${name}.disk`}
					options={[
						...candidates.map((d) => ({
							value: d.name,
							label: `/dev/${d.name} — ${d.vendor} ${d.model}`,
						})),
						...(!candidates.some((d) => d.name === string(name, 'disk')) &&
						string(name, 'disk')
							? [
									{
										value: string(name, 'disk'),
										label: t('hdidle.configured_missing', {
											disk: string(name, 'disk'),
										}),
									},
								]
							: []),
					]}
					readonly={!writable}
					testid="hdidle-disk"
				/>
				{#if !candidates.length}<p>{t('hdidle.no_disks')}</p>{/if}
				<TextField
					label={t('hdidle.delay')}
					uci={`hd-idle.${name}.idle_time_interval`}
					validate={(v) => interval(v, string(name, 'idle_time_unit') || 'minutes')}
					placeholder="10"
					testid="hdidle-interval"
				/>
				<Select
					label={t('hdidle.units')}
					uci={`hd-idle.${name}.idle_time_unit`}
					options={['seconds', 'minutes', 'hours', 'days'].map((value) => ({
						value,
						label: t(`hdidle.unit.${value}`),
					}))}
					testid="hdidle-unit"
				/>
				<p>{t('hdidle.zero_help')}</p>
				{#if disk(string(name, 'disk'))}<p role="alert" class="text-warning">
						{t('hdidle.invalid_disk')}
					</p>{/if}
			{/snippet}
		</SectionList>
	</Section>
{/if}
<Section title={t('hdidle.devices')}>
	{#if st}
		<!-- Scrollable table: focusable so keyboard users can scroll it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div role="region" aria-label={t('ui.table.region')} tabindex="0" class="overflow-x-auto">
			<table class="table" data-testid="hdidle-devices">
				<caption class="sr-only">{t('hdidle.devices')}</caption><thead
					><tr
						>{#each ['name', 'transport', 'model', 'size', 'rotational', 'io'] as column (column)}<th
								scope="col">{t(`hdidle.column.${column}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each st.disks as device (device.name)}<tr
							data-testid={`hdidle-device-${device.name}`}
							><th scope="row">/dev/{device.name}</th><td>{device.transport}</td><td
								>{device.vendor}
								{device.model}{#if !device.supported}<p>
										{t('hdidle.unsupported')}
									</p>{/if}</td
							><td>{formatBytes(Number(BigInt(device.sectors) * 512n))}</td><td
								>{t(device.rotational ? 'hdidle.yes' : 'hdidle.no')}</td
							><td
								>{t('hdidle.sectors', {
									read: number(device.read_sectors),
									written: number(device.write_sectors),
								})}</td
							></tr
						>{/each}</tbody
				>
			</table>
		</div>
		{#if st.truncated}<p>{t('hdidle.truncated')}</p>{/if}
		{#each st.profiles.filter((p) => p.enabled) as profile (profile.id)}<p>
				{profile.disk}: {t(
					!profile.present
						? 'hdidle.missing'
						: profile.effective
							? 'hdidle.effective'
							: 'hdidle.overridden',
				)}
			</p>{/each}
	{/if}
</Section>
