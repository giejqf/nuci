<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { onMount } from 'svelte';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, TextField, Select, Toggle, poll } from '@nuci/ui';
	import { dump1090Api, type Status, type Action } from './api';
	import { fields, groups, legacy, validate } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(dump1090Api(host)),
		canRun = $derived(host.hasAccess('nuci-app-dump1090', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		log = $state(''),
		truncated = $state(false);
	const sections = $derived(uci.sections('dump1090', 'dump1090')),
		working = $derived(busy || uci.busy || !!st?.job.running);
	async function refresh() {
		try {
			st = await api.status();
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void uci.load('dump1090').catch((e) => (error = String(e)));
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
	async function report() {
		try {
			const r = await api.report();
			log = r.text;
			truncated = r.truncated;
		} catch (e) {
			error = String(e);
		}
	}
	function add() {
		let n = 1;
		while (uci.getSection('dump1090', `receiver${n}`)) n++;
		const name = `receiver${n}`;
		uci.add('dump1090', 'dump1090', name, {
			disabled: '1',
			respawn: '1',
			net: '1',
			net_only: '1',
			net_bind_address: '127.0.0.1',
			net_ri_port: '0',
			net_ro_port: '0',
			net_sbs_port: '0',
			net_bi_port: '0',
			net_bo_port: '0',
			write_json: `/var/run/dump1090-${name}`,
			write_json_every: '1',
		});
	}
	function clearLegacy(name: string) {
		for (const key of legacy) uci.set('dump1090', name, key, null);
	}
	const number = (value: number | null | undefined) =>
		value == null
			? '—'
			: new Intl.NumberFormat(host.locale, { maximumFractionDigits: 3 }).format(value);
</script>

<Section title={t('dump1090.nav')} description={t('dump1090.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !host.uci.canWrite('dump1090')}<p>{t('dump1090.read_only')}</p>{/if}
	{#if st}
		<p data-testid="d1090-running">
			{t(st.running ? 'dump1090.running' : 'dump1090.stopped')} · {t(
				st.boot ? 'dump1090.boot_on' : 'dump1090.boot_off',
			)}
		</p>
		{#if !st.config_valid}<p role="status">{t('dump1090.invalid_config')}</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					class="btn btn-sm"
					disabled={!canRun || working}
					data-testid="d1090-{action}"
					onclick={() => run(action as Action)}>{t(`dump1090.${action}`)}</button
				>{/each}<button class="btn btn-sm" onclick={report}>{t('dump1090.log')}</button>
		</div>
		{#if st.job.rc}<p role="alert">{t('dump1090.failed', { code: st.job.rc })}</p>{/if}
	{:else}<span role="status" aria-label={t('dump1090.loading')} class="loading loading-spinner"
		></span>{/if}
	{#if log}
		<!-- Scrollable log: focusable so keyboard users can read every line. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<pre
			tabindex="0"
			role="log"
			aria-live="off"
			aria-label={t('dump1090.log')}
			class="overflow-auto whitespace-pre-wrap max-h-72"
			data-testid="d1090-log">{log}</pre>{/if}
	{#if truncated}<p>{t('dump1090.truncated')}</p>{/if}
</Section>
{#each st?.instances ?? [] as instance (instance.name)}
	<Section title={t('dump1090.aircraft_title', { name: instance.name })}>
		{#if !instance.available}<p>{t('dump1090.unavailable')}</p>{:else}
			<p data-testid="d1090-{instance.name}-messages">
				{t('dump1090.messages', { count: number(instance.messages) })}
			</p>
			{#if instance.stale}<p role="status">{t('dump1090.stale')}</p>{/if}
			{#if instance.receiver}<p>
					{instance.receiver.version} · {t('dump1090.station', {
						lat: number(instance.receiver.lat),
						lon: number(instance.receiver.lon),
					})}
				</p>{/if}
			<!-- Scrollable region: focusable so keyboard users can scroll it. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				class="overflow-x-auto"
				tabindex="0"
				role="region"
				aria-label={t('ui.table.region')}
			>
				<table class="table table-sm" data-testid="d1090-{instance.name}-aircraft">
					<thead
						><tr
							>{#each ['hex', 'flight', 'squawk', 'altitude', 'speed', 'track', 'position', 'messages', 'seen', 'rssi'] as column (column)}<th
									>{t(`dump1090.column.${column}`)}</th
								>{/each}</tr
						></thead
					><tbody>
						{#each instance.aircraft as a (a.hex)}<tr
								><td>{a.hex}</td><td>{a.flight || '—'}</td><td>{a.squawk || '—'}</td
								><td>{a.ground ? t('dump1090.ground') : number(a.altitude)}</td><td
									>{number(a.speed)}</td
								><td>{number(a.track)}</td><td>{number(a.lat)}, {number(a.lon)}</td
								><td>{number(a.messages)}</td><td>{number(a.seen)}</td><td
									>{number(a.rssi)}</td
								></tr
							>{:else}<tr><td colspan="10">{t('dump1090.no_aircraft')}</td></tr
							>{/each}
					</tbody>
				</table>
			</div>
		{/if}
		{#if instance.truncated}<p role="status">{t('dump1090.truncated')}</p>{/if}
		{#if instance.stats}<details>
				<summary>{t('dump1090.statistics')}</summary>
				<dl class="grid grid-cols-2 gap-2">
					{#each ['messages', 'tracks_all', 'tracks_single', 'remote_bad', 'cpr_global_ok', 'cpr_local_ok'] as key (key)}<dt
						>
							{t(`dump1090.stat.${key}`)}
						</dt>
						<dd>
							{number(
								typeof instance.stats[key] === 'number'
									? (instance.stats[key] as number)
									: null,
							)}
						</dd>{/each}
				</dl>
			</details>{/if}
	</Section>
{/each}
<Section title={t('dump1090.settings')} description={t('dump1090.settings_help')}>
	<button class="btn btn-sm" disabled={!host.uci.canWrite('dump1090') || working} onclick={add}
		>{t('dump1090.add')}</button
	>
	{#each sections as section (section['.name'])}
		<fieldset class="fieldset border border-base-300 rounded-box p-3 my-3">
			<legend>{section['.name']}</legend>
			{#each groups as group (group)}<details open={group === 'receiver'}>
					<summary>{t(`dump1090.group.${group}`)}</summary>
					{#each fields.filter((f) => f.group === group) as field (field.key)}
						{#if field.kind === 'bool'}<Toggle
								label={t(`dump1090.field.${field.key}`)}
								uci={`dump1090.${section['.name']}.${field.key}`}
							/>
						{:else if field.kind === 'enum'}<Select
								label={t(`dump1090.field.${field.key}`)}
								uci={`dump1090.${section['.name']}.${field.key}`}
								options={['', ...(field.choices ?? [])].map((value) => ({
									value,
									label: value || '—',
								}))}
							/>
						{:else}<TextField
								label={t(`dump1090.field.${field.key}`)}
								uci={`dump1090.${section['.name']}.${field.key}`}
								validate={(v) => validate(field, v)}
								testid={`d1090-${section['.name']}-${field.key}`}
							/>{/if}
					{/each}
				</details>{/each}
			{#if legacy.some((key) => uci.get('dump1090', section['.name'], key) !== undefined)}<details
				>
					<summary>{t('dump1090.legacy')}</summary>
					<p>{t('dump1090.legacy_help')}</p>
					<dl class="grid grid-cols-2 gap-2">
						{#each legacy as key (key)}{#if uci.get('dump1090', section['.name'], key) !== undefined}<dt
								>
									{t(`dump1090.field.${key}`)}
								</dt>
								<dd>
									{String(uci.get('dump1090', section['.name'], key))}
								</dd>{/if}{/each}
					</dl>
					<button
						class="btn btn-sm"
						disabled={!host.uci.canWrite('dump1090') || working}
						onclick={() => clearLegacy(section['.name'])}
						>{t('dump1090.clear_legacy')}</button
					>
				</details>{/if}
			<button
				class="btn btn-sm"
				disabled={!host.uci.canWrite('dump1090') || working}
				onclick={() => uci.remove('dump1090', section['.name'])}
				>{t('dump1090.remove')}</button
			>
		</fieldset>
	{/each}
</Section>
