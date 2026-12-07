<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, TextField, Toggle, poll } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { csshnpdApi, type Action, type Status } from './api';
	import { fields, validate } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(csshnpdApi(host)),
		canRun = $derived(host.hasAccess('nuci-app-csshnpd', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false);
	const working = $derived(busy || uci.busy || !!st?.job.running || !!st?.enrollment.running);
	const sections = $derived(uci.sections('sshnpd', 'sshnpd'));
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('sshnpd').catch((e: unknown) => (loadError = String(e)));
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
	async function enroll(section: string) {
		busy = true;
		try {
			await api.enroll(section);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function pending(section: string) {
		return fields.some(
			(f) =>
				JSON.stringify(uci.get('sshnpd', section, f.key)) !==
				JSON.stringify(uci.getBase('sshnpd', section, f.key)),
		);
	}
</script>

<Section title={t('csshnpd.nav')} description={t('csshnpd.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{error || loadError}</p>{/if}
	{#if !host.uci.canWrite('sshnpd')}<p>{t('csshnpd.read_only')}</p>{/if}
	{#if st}
		<span class="badge" data-testid="cssh-boot"
			>{t(st.boot ? 'csshnpd.boot_on' : 'csshnpd.boot_off')}</span
		>
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					data-testid="cssh-{a}"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}>{t(`csshnpd.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert">{t('csshnpd.failed', { code: st.job.rc })}</p>{/if}
		{#if st.enrollment.rc != null && !st.enrollment.running}<p
				role="status"
				data-testid="cssh-enrollment-result"
			>
				{t(st.enrollment.rc === 0 ? 'csshnpd.enroll_done' : 'csshnpd.enroll_failed', {
					code: st.enrollment.rc,
				})}
			</p>{/if}
	{:else if !error}<span
			role="status"
			aria-label={t('csshnpd.loading')}
			class="loading loading-spinner"
		></span>{/if}
</Section>
{#if uci.isLoaded('sshnpd')}
	{#each sections as s, i (s['.name'])}
		{@const name = s['.name']}
		{@const instance = st?.instances.find((v) => v.name === name)}
		<Section title={t('csshnpd.instance', { name })}>
			<div class="flex flex-wrap gap-2">
				<span class="badge" data-testid="cssh-{i}-running"
					>{t(instance?.running ? 'csshnpd.running' : 'csshnpd.stopped')}</span
				><span class="badge" data-testid="cssh-{i}-keys"
					>{t(instance?.has_keys ? 'csshnpd.keys_present' : 'csshnpd.keys_missing')}</span
				>
			</div>
			{#each fields as f (f.key)}
				{#if f.kind === 'bool'}<Toggle
						label={t(`csshnpd.field_${f.key}`)}
						uci={`sshnpd.${name}.${f.key}`}
					/>
				{:else}<TextField
						label={t(`csshnpd.field_${f.key}`)}
						uci={`sshnpd.${name}.${f.key}`}
						type={f.kind === 'otp' ? 'password' : 'text'}
						autocomplete={f.kind === 'otp' ? 'new-password' : undefined}
						validate={(v) => validate(f.kind, v)}
						testid={`cssh-${i}-${f.key}`}
					/>{/if}
			{/each}
			<h3 class="text-lg font-semibold">{t('csshnpd.enrollment')}</h3>
			<p>{t('csshnpd.enroll_help')}</p>
			{#if instance?.enroll_ready && !pending(name)}<pre class="overflow-x-auto"><code
						>at_activate approve -a {instance.atsign} --arx noports --drx {instance.device}</code
					></pre>{:else if !instance?.has_keys}<p>{t('csshnpd.not_ready')}</p>{/if}
			<div class="flex flex-wrap gap-2">
				<button
					type="button"
					class="btn btn-sm"
					data-testid="cssh-{i}-enroll"
					disabled={!canRun || working || !instance?.enroll_ready || pending(name)}
					onclick={() => enroll(name)}>{t('csshnpd.enroll')}</button
				><button
					type="button"
					class="btn btn-sm btn-error"
					disabled={!host.uci.canWrite('sshnpd') || working}
					onclick={() => uci.remove('sshnpd', name)}>{t('csshnpd.remove')}</button
				>
			</div>
		</Section>
	{/each}
	<button
		type="button"
		class="btn btn-sm"
		disabled={!host.uci.canWrite('sshnpd') || working}
		onclick={() => uci.add('sshnpd', 'sshnpd', undefined, { enabled: '0' })}
		>{t('csshnpd.add')}</button
	>
{/if}
