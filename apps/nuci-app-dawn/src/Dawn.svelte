<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		getNuciContext,
		Section,
		TextField,
		Select,
		Toggle,
		DynamicList,
		poll,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { dawnApi, type Action, type Status } from './api';
	import { fields, groups, choices, validate } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(dawnApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-dawn', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const sections = $derived(
		groups.map((g) => ({
			...g,
			section: uci
				.sections('dawn', g.type)
				.find((s) => g.type !== 'metric' || s['.name'] === g.id)?.['.name'],
		})),
	);
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('dawn').catch((e: unknown) => (loadError = String(e)));
		return poll(refresh, 3000);
	});
	async function run(a: Action) {
		busy = true;
		try {
			await api.service(a);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	const num = (v: number | null | undefined) =>
		v == null ? '—' : new Intl.NumberFormat(host.locale).format(v);
</script>

<Section title={t('dawn.nav')} description={t('dawn.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{error || loadError}</p>{/if}
	{#if !host.uci.canWrite('dawn')}<p>{t('dawn.read_only')}</p>{/if}
	{#if st}
		<div class="flex flex-wrap gap-2">
			<span class="badge" data-testid="dawn-running"
				>{t(st.running ? 'dawn.running' : 'dawn.stopped')}</span
			><span class="badge" data-testid="dawn-boot"
				>{t(st.boot ? 'dawn.boot_on' : 'dawn.boot_off')}</span
			>
		</div>
		{#if !st.config_valid}<p role="status">{t('dawn.invalid_config')}</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					data-testid="dawn-{a}"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}>{t(`dawn.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert">{t('dawn.failed', { code: st.job.rc })}</p>{/if}
	{:else if !error}<span
			role="status"
			aria-label={t('dawn.loading')}
			class="loading loading-spinner"
		></span>{/if}
</Section>
{#if st}
	<Section title={t('dawn.network')}>
		{#if st.aps.length}<div class="overflow-x-auto">
				<table class="table table-sm" data-testid="dawn-network">
					<thead
						><tr
							>{#each ['ssid', 'bssid', 'hostname', 'iface', 'channel', 'freq', 'util', 'stations'] as k (k)}<th
									>{t(`dawn.${k}`)}</th
								>{/each}</tr
						></thead
					><tbody
						>{#each st.aps as ap (ap.bssid)}<tr
								><td>{ap.ssid}</td><td>{ap.bssid}</td><td>{ap.hostname}</td><td
									>{ap.iface}</td
								><td>{num(ap.channel)}</td><td>{num(ap.freq)}</td><td
									>{num(ap.utilization)}</td
								><td>{num(ap.stations)}</td></tr
							>{/each}</tbody
					>
				</table>
			</div>{:else}<p data-testid="dawn-empty">{t('dawn.empty')}</p>{/if}
	</Section>
	<Section title={t('dawn.clients')}
		><div class="overflow-x-auto">
			<table class="table table-sm" data-testid="dawn-clients">
				<thead
					><tr
						>{#each ['ssid', 'bssid', 'mac', 'signal', 'rrm'] as k (k)}<th
								>{t(`dawn.${k}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each st.clients as c (`${c.bssid}/${c.address}`)}<tr
							><td>{c.ssid}</td><td>{c.bssid}</td><td>{c.address}</td><td
								>{num(c.signal)}</td
							><td>{c.rrm}</td></tr
						>{/each}</tbody
				>
			</table>
		</div></Section
	>
	<Section title={t('dawn.hearing')}
		><div class="overflow-x-auto">
			<table class="table table-sm" data-testid="dawn-hearing">
				<thead
					><tr
						>{#each ['ssid', 'mac', 'bssid', 'freq', 'signal', 'score', 'rrm'] as k (k)}<th
								>{t(`dawn.${k}`)}</th
							>{/each}</tr
					></thead
				><tbody
					>{#each st.probes as p (`${p.ssid}/${p.address}/${p.bssid}`)}<tr
							><td>{p.ssid}</td><td>{p.address}</td><td>{p.bssid}</td><td
								>{num(p.freq)}</td
							><td>{num(p.signal)}</td><td>{num(p.score)}</td><td>{p.rrm}</td></tr
						>{/each}</tbody
				>
			</table>
		</div></Section
	>
	{#if st.truncated}<p role="status">{t('dawn.truncated')}</p>{/if}
{/if}
{#if uci.isLoaded('dawn')}
	{#each sections as g (g.id)}
		<Section title={t(`dawn.${g.title}`)}>
			{#if g.section}
				{#each fields.filter((f) => f.group === (g.id.startsWith('802_') ? 'band' : g.id)) as f (f.key)}
					{@const ref = `dawn.${g.section}.${f.key}`}
					{#if f.kind === 'bool'}<Toggle label={t(`dawn.field_${f.key}`)} uci={ref} />
					{:else if f.kind === 'ssid'}<DynamicList
							label={t(`dawn.field_${f.key}`)}
							uci={ref}
							validate={(v) => validate(f, v)}
							testid={`dawn-${g.id}-${f.key}`}
						/>
					{:else if choices[f.kind]}<Select
							label={t(`dawn.field_${f.key}`)}
							uci={ref}
							options={[
								{ value: '', label: t('dawn.default') },
								...choices[f.kind]!.map((v, i) => ({
									value: String(i),
									label: f.kind === 'log' ? v : t(`dawn.${v}`),
								})),
							]}
						/>
					{:else}<TextField
							label={t(`dawn.field_${f.key}`)}
							uci={ref}
							type={f.kind === 'secret' ? 'password' : 'text'}
							autocomplete={f.kind === 'secret' ? 'new-password' : undefined}
							validate={(v) => validate(f, v)}
							testid={`dawn-${g.id}-${f.key}`}
						/>{/if}
					{#if f.key === 'duration' && uci.get('dawn', g.section, f.key) === '0'}<p
							role="status"
						>
							{t('dawn.zero_duration')}
						</p>{/if}
				{/each}
			{:else}<button
					class="btn btn-sm"
					disabled={!host.uci.canWrite('dawn') || working}
					onclick={() => uci.add('dawn', g.type, g.type === 'metric' ? g.id : undefined)}
					>{t('dawn.add')}</button
				>{/if}
		</Section>
	{/each}
{/if}
