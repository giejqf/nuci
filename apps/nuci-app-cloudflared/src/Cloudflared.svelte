<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Cloudflared: the Cloudflare Tunnel client (uci cloudflared) and its service. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		poll,
		Section,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { cloudflaredApi, type Action, type Status } from './api';
	import { choices, defaults, fields, validate, type Field } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(cloudflaredApi(host));
	const ready = $derived(
		uci.isLoaded('cloudflared') && !!uci.getSection('cloudflared', 'config'),
	);

	let status = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');
	let loadError = $state('');

	const message = (e: unknown) => String((e as Error)?.message ?? e);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('cloudflared').catch((e: unknown) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action as Action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	function choice(kind: string, value: string): string {
		if (value === '') return t('cloudflared.default');
		if (value === 'auto') return t('cloudflared.automatic');
		if (kind === 'version') return `IPv${value}`;
		return { quic: 'QUIC', http2: 'HTTP/2', us: t('cloudflared.region_us') }[value] ?? value;
	}
</script>

{#if !host.uci.canWrite('cloudflared')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('cloudflared.help')}>
	{#if status}
		<ServiceControls
			testid="cf"
			running={status.running}
			enabled={status.boot}
			canControl={host.hasAccess('nuci-app-cloudflared', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.config_valid || !status.enabled}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if !status.config_valid}
			<Alert kind="warning" testid="cf-invalid">{t('cloudflared.invalid_config')}</Alert>
		{:else if !status.enabled}
			<Alert testid="cf-off">{t('cloudflared.not_enabled')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if ready}
	{#each ['tunnel', 'connection', 'diagnostics'] as group (group)}
		<Section
			title={t(`cloudflared.group_${group}`)}
			description={t(`cloudflared.group_${group}_help`)}
		>
			<Fields>
				{#each fields.filter((f) => f.group === group) as f (f.key)}{@render field(
						f,
					)}{/each}
			</Fields>
		</Section>
	{/each}
{/if}

{#snippet field(f: Field)}
	{@const label = t(`cloudflared.field_${f.key}`)}
	{@const at = `cloudflared.config.${f.key}`}
	{@const description = f.help ? t(`cloudflared.help_${f.key}`) : undefined}
	{#if f.kind === 'bool'}
		<Toggle {label} {description} uci={at} testid="cf-{f.key}" />
	{:else if f.kind === 'interfaces'}
		<DynamicList
			{label}
			{description}
			uci={at}
			placeholder="wan"
			validate={(v) => validate(f, v)}
			testid="cf-{f.key}"
		/>
	{:else if choices[f.kind]}
		<Select
			{label}
			{description}
			uci={at}
			options={choices[f.kind]!.map((value) => ({ value, label: choice(f.kind, value) }))}
			default={defaults[f.kind]}
			testid="cf-{f.key}"
		/>
	{:else}
		<TextField
			{label}
			{description}
			uci={at}
			type={f.kind === 'secret' ? 'password' : 'text'}
			autocomplete={f.kind === 'secret' ? 'new-password' : undefined}
			placeholder={f.placeholder}
			validate={(v) => validate(f, v)}
			testid="cf-{f.key}"
		/>
	{/if}
{/snippet}
