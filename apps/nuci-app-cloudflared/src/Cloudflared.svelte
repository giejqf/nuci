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
	import { cloudflaredApi, type Action, type Status } from './api';
	import { fields, choices, validate } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(cloudflaredApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-cloudflared', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('cloudflared').catch((e: unknown) => (loadError = String(e)));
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
</script>

<Section title={t('cloudflared.nav')} description={t('cloudflared.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{error || loadError}</p>{/if}
	{#if !host.uci.canWrite('cloudflared')}<p>{t('cloudflared.read_only')}</p>{/if}
	{#if st}
		<div class="flex flex-wrap gap-2">
			<span class="badge" data-testid="cf-running"
				>{t(st.running ? 'cloudflared.running' : 'cloudflared.stopped')}</span
			><span class="badge" data-testid="cf-boot"
				>{t(st.boot ? 'cloudflared.boot_on' : 'cloudflared.boot_off')}</span
			>
		</div>
		{#if !st.config_valid}<p role="status">{t('cloudflared.invalid_config')}</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					data-testid="cf-{a}"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}>{t(`cloudflared.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert">{t('cloudflared.failed', { code: st.job.rc })}</p>{/if}
	{:else if !error}<span
			role="status"
			aria-label={t('cloudflared.loading')}
			class="loading loading-spinner"
		></span>{/if}
</Section>
{#if uci.isLoaded('cloudflared') && uci.getSection('cloudflared', 'config')}
	<Section title={t('cloudflared.settings')} description={t('cloudflared.log_help')}>
		{#each fields as f (f.key)}
			{#if f.kind === 'bool'}<Toggle
					label={t(`cloudflared.field_${f.key}`)}
					uci={`cloudflared.config.${f.key}`}
				/>
			{:else if f.kind === 'interfaces'}
				<DynamicList
					label={t(`cloudflared.field_${f.key}`)}
					uci={`cloudflared.config.${f.key}`}
					validate={(v) => validate('interfaces', v)}
					testid="cf-interfaces"
				/>
			{:else if choices[f.kind]}<Select
					label={t(`cloudflared.field_${f.key}`)}
					uci={`cloudflared.config.${f.key}`}
					options={choices[f.kind]!.map((value) => ({ value, label: value || '—' }))}
				/>
			{:else}<TextField
					label={t(`cloudflared.field_${f.key}`)}
					uci={`cloudflared.config.${f.key}`}
					type={f.kind === 'secret' ? 'password' : 'text'}
					autocomplete={f.kind === 'secret' ? 'new-password' : undefined}
					validate={(v) => validate(f.kind, v)}
					testid={`cf-${f.key}`}
				/>{/if}
		{/each}
	</Section>{/if}
