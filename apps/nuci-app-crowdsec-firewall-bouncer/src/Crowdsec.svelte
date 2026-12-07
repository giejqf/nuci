<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, TextField, Select, DynamicList, poll } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { bouncerApi, type Status, type Action } from './api';
	import { fields, choices, validate } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(bouncerApi(host)),
		canRun = $derived(host.hasAccess('nuci-app-crowdsec-firewall-bouncer', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false);
	const section = $derived(uci.sections('crowdsec', 'bouncer')[0]?.['.name']),
		working = $derived(busy || uci.busy || !!st?.job.running);
	const number = (v: string) => new Intl.NumberFormat(host.locale).format(BigInt(v));
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('crowdsec').catch((e: unknown) => (loadError = String(e)));
		return poll(refresh, 5000);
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
</script>

<Section
	title={t('crowdsec-firewall-bouncer.nav')}
	description={t('crowdsec-firewall-bouncer.help')}
>
	{#if error || loadError}<p role="alert" class="text-error">{error || loadError}</p>{/if}
	{#if !host.uci.canWrite('crowdsec')}<p>{t('crowdsec-firewall-bouncer.read_only')}</p>{/if}
	<p>{t('crowdsec-firewall-bouncer.range_limit')}</p>
	<p>{t('crowdsec-firewall-bouncer.connections')}</p>
	{#if st}<div class="flex flex-wrap gap-2">
			<span class="badge" data-testid="cs-running"
				>{t(
					st.running
						? 'crowdsec-firewall-bouncer.running'
						: 'crowdsec-firewall-bouncer.stopped',
				)}</span
			><span class="badge" data-testid="cs-boot"
				>{t(
					st.boot
						? 'crowdsec-firewall-bouncer.boot_on'
						: 'crowdsec-firewall-bouncer.boot_off',
				)}</span
			>
		</div>
		{#if !st.config_valid}<p role="status">
				{t('crowdsec-firewall-bouncer.invalid_config')}
			</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}
					data-testid={`cs-${a}`}>{t(`crowdsec-firewall-bouncer.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert">
				{t('crowdsec-firewall-bouncer.failed', { code: st.job.rc })}
			</p>{/if}{/if}
</Section>
{#if section}<Section title={t('crowdsec-firewall-bouncer.settings')}>
		<div data-testid="cs-config">
			{#each fields as f (f.key)}
				{#if f.kind === 'devices'}<DynamicList
						label={t(`crowdsec-firewall-bouncer.field_${f.key}`)}
						uci={`crowdsec.${section}.${f.key}`}
						validate={(v) => validate('device', v)}
						testid="cs-interface"
					/>
				{:else if choices[f.kind]}<Select
						label={t(`crowdsec-firewall-bouncer.field_${f.key}`)}
						uci={`crowdsec.${section}.${f.key}`}
						options={choices[f.kind]!.map((value) => ({
							value,
							label:
								f.kind === 'bool'
									? t(
											value === ''
												? 'crowdsec-firewall-bouncer.default'
												: value === '1'
													? 'crowdsec-firewall-bouncer.on'
													: 'crowdsec-firewall-bouncer.off',
										)
									: value || t('crowdsec-firewall-bouncer.default'),
						}))}
						testid={`cs-field-${f.key}`}
					/>
				{:else}<TextField
						label={t(`crowdsec-firewall-bouncer.field_${f.key}`)}
						uci={`crowdsec.${section}.${f.key}`}
						type={f.kind === 'secret' ? 'password' : 'text'}
						autocomplete={f.kind === 'secret' ? 'new-password' : undefined}
						validate={(v) => validate(f.kind, v)}
						testid={`cs-field-${f.key}`}
					/>{/if}
			{/each}
		</div>
	</Section>{/if}
<Section title={t('crowdsec-firewall-bouncer.counters')}>
	<div class="overflow-x-auto">
		<table class="table">
			<thead
				><tr
					><th>{t('crowdsec-firewall-bouncer.family')}</th><th
						>{t('crowdsec-firewall-bouncer.name')}</th
					><th>{t('crowdsec-firewall-bouncer.packets')}</th><th
						>{t('crowdsec-firewall-bouncer.bytes')}</th
					></tr
				></thead
			><tbody>
				{#each st?.counters ?? [] as c (`${c.family}.${c.name}`)}<tr
						><td>{c.family}</td><td>{c.name}</td><td>{number(c.packets)}</td><td
							>{number(c.bytes)}</td
						></tr
					>{:else}<tr><td colspan="4">{t('crowdsec-firewall-bouncer.empty')}</td></tr
					>{/each}
			</tbody>
		</table>
	</div>
	{#if st?.truncated}<p>{t('crowdsec-firewall-bouncer.truncated')}</p>{/if}
</Section>
<Section title={t('crowdsec-firewall-bouncer.sets')}
	><ul data-testid="cs-sets">
		{#each st?.sets ?? [] as s (`${s.family}.${s.name}`)}<li>{s.family}: {s.name}</li>{:else}<li
			>
				{t('crowdsec-firewall-bouncer.empty')}
			</li>{/each}
	</ul></Section
>
