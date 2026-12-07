<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		getNuciContext,
		poll,
		Section,
		Select,
		Tabs,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { openwispApi, type Action, type Status } from './api';
	import { pathOk, tagOk, uintOk, urlOk } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(openwispApi(host));
	const writable = $derived(host.uci.canWrite('openwisp'));
	const canRun = $derived(host.hasAccess('nuci-app-openwisp', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state('general');

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('openwisp'));
	const cfgId = $derived(uci.sections('openwisp', 'controller')[0]?.['.name'] ?? 'http');
	const uuidVal = $derived(String(uci.get('openwisp', cfgId, 'uuid') ?? ''));
	const keyVal = $derived(String(uci.get('openwisp', cfgId, 'key') ?? ''));
	const macVal = $derived(String(uci.get('openwisp', cfgId, 'mac_interface') ?? ''));
	const mgmtVal = $derived(String(uci.get('openwisp', cfgId, 'management_interface') ?? ''));

	const deviceOptions = $derived.by(() => {
		const list: string[] = [];
		for (const d of st?.devices ?? ['eth0', 'br-lan']) {
			if (!list.includes(d)) list.push(d);
		}
		if (macVal && !list.includes(macVal)) list.push(macVal);
		return [
			{ value: '', label: t('openwisp.mode_default') },
			...list.map((d) => ({ value: d, label: d })),
		];
	});

	const networkOptions = $derived.by(() => {
		const list: string[] = [];
		for (const n of st?.networks ?? ['lan', 'wan']) {
			if (!list.includes(n)) list.push(n);
		}
		if (mgmtVal && !list.includes(mgmtVal)) list.push(mgmtVal);
		return [
			{ value: '', label: t('openwisp.none') },
			...list.map((n) => ({ value: n, label: n })),
		];
	});

	const urlValidator = (v: string) => (urlOk(v) ? null : t('openwisp.err_url'));
	const uintValidator = (v: string) => (uintOk(v) ? null : t('openwisp.err_uint'));
	const pathValidator = (v: string) => (pathOk(v) ? null : t('openwisp.err_path'));
	const tagValidator = (v: string) => (tagOk(v) ? null : t('openwisp.err_tag'));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		void host.uci.load('openwisp').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('openwisp.nav')} description={t('openwisp.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('openwisp.read_only')}</p>{/if}
	{#if st && !st.installed}
		<p role="alert" class="text-warning">{t('openwisp.not_installed')}</p>
	{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="openwisp-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="openwisp-running"
				>{st.running ? t('openwisp.running') : t('openwisp.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="openwisp-boot"
				>{st.enabled ? t('openwisp.boot_on') : t('openwisp.boot_off')}</span
			>
			{#if !st.running && st.exit_code != null}
				<span class="badge badge-outline"
					>{t('openwisp.exit_code', { code: st.exit_code })}</span
				>
			{/if}
		</div>
		{#if canRun}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="openwisp-{action}">{t(`openwisp.${action}`)}</button
					>
				{/each}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={refresh}
					data-testid="openwisp-refresh">{t('openwisp.refresh')}</button
				>
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('openwisp.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

{#if loaded}
	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'general', label: t('openwisp.tab_general') },
			{ id: 'advanced', label: t('openwisp.tab_advanced') },
		]}
	>
		{#if tab === 'general'}
			<Section title={t('openwisp.tab_general')}>
				<div class="mb-4 grid gap-4 md:grid-cols-2">
					<div>
						<span class="block text-sm font-medium">{t('openwisp.uuid')}</span>
						<p class="mt-1 font-mono text-sm" data-testid="openwisp-uuid">
							{uuidVal || t('openwisp.not_registered')}
						</p>
					</div>
					<div>
						<span class="block text-sm font-medium">{t('openwisp.key')}</span>
						<p class="mt-1 font-mono text-sm" data-testid="openwisp-key">
							{keyVal ? '••••••••' : t('openwisp.not_registered')}
						</p>
					</div>
				</div>
				<div class="grid gap-4 md:grid-cols-2">
					<Select
						uci="openwisp.{cfgId}.enabled"
						label={t('openwisp.enabled_mode')}
						options={[
							{ value: '', label: t('openwisp.mode_default') },
							{ value: 'monitoring', label: t('openwisp.mode_monitoring') },
							{ value: 'disabled', label: t('openwisp.mode_disabled') },
						]}
						testid="openwisp-enabled-mode"
					/>
					<TextField
						uci="openwisp.{cfgId}.url"
						label={t('openwisp.url')}
						placeholder="https://openwisp2.mynetwork.com"
						validate={urlValidator}
						testid="openwisp-url"
					/>
					<TextField
						uci="openwisp.{cfgId}.shared_secret"
						label={t('openwisp.shared_secret')}
						type="password"
						testid="openwisp-secret"
					/>
					<TextField
						uci="openwisp.{cfgId}.interval"
						label={t('openwisp.interval')}
						placeholder="120"
						validate={uintValidator}
						testid="openwisp-interval"
					/>
					<TextField
						uci="openwisp.{cfgId}.management_interval"
						label={t('openwisp.management_interval')}
						placeholder="10"
						validate={uintValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.registration_interval"
						label={t('openwisp.registration_interval')}
						placeholder="30"
						validate={uintValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.default_hostname"
						label={t('openwisp.default_hostname')}
						placeholder="OpenWrt"
					/>
				</div>
			</Section>
		{:else if tab === 'advanced'}
			<Section title={t('openwisp.tab_advanced')}>
				<div class="grid gap-4 md:grid-cols-2">
					<Toggle
						uci="openwisp.{cfgId}.verify_ssl"
						label={t('openwisp.verify_ssl')}
						default={true}
						testid="openwisp-verify-ssl"
					/>
					<Toggle
						uci="openwisp.{cfgId}.consistent_key"
						label={t('openwisp.consistent_key')}
						default={true}
					/>
					<Toggle
						uci="openwisp.{cfgId}.merge_config"
						label={t('openwisp.merge_config')}
						default={true}
					/>
					<Toggle
						uci="openwisp.{cfgId}.test_config"
						label={t('openwisp.test_config')}
						default={true}
					/>
					<Toggle
						uci="openwisp.{cfgId}.hardware_id_key"
						label={t('openwisp.hardware_id_key')}
						default={false}
					/>
					<Select
						uci="openwisp.{cfgId}.mac_interface"
						label={t('openwisp.mac_interface')}
						options={deviceOptions}
					/>
					<Select
						uci="openwisp.{cfgId}.management_interface"
						label={t('openwisp.management_interface')}
						options={networkOptions}
					/>
					<TextField
						uci="openwisp.{cfgId}.bootup_delay"
						label={t('openwisp.bootup_delay')}
						placeholder="10"
						validate={uintValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.connect_timeout"
						label={t('openwisp.connect_timeout')}
						placeholder="15"
						validate={uintValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.max_time"
						label={t('openwisp.max_time')}
						placeholder="30"
						validate={uintValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.checksum_max_retries"
						label={t('openwisp.checksum_max_retries')}
						placeholder="5"
						validate={uintValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.checksum_retry_delay"
						label={t('openwisp.checksum_retry_delay')}
						placeholder="6"
						validate={uintValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.capath"
						label={t('openwisp.capath')}
						placeholder="/etc/ssl/certs"
						validate={pathValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.cacert"
						label={t('openwisp.cacert')}
						placeholder="/etc/ssl/certs/ca-certificates.crt"
						validate={pathValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.test_script"
						label={t('openwisp.test_script')}
						placeholder="/usr/sbin/mytest"
						validate={pathValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.hardware_id_script"
						label={t('openwisp.hardware_id_script')}
						placeholder="/usr/sbin/read_hw_id"
						validate={pathValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.pre_reload_hook"
						label={t('openwisp.pre_reload_hook')}
						placeholder="/usr/sbin/my_pre_reload_hook"
						validate={pathValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.post_reload_hook"
						label={t('openwisp.post_reload_hook')}
						placeholder="/usr/sbin/my_post_reload_hook"
						validate={pathValidator}
					/>
					<TextField
						uci="openwisp.{cfgId}.unmanaged"
						label={t('openwisp.unmanaged')}
						placeholder="system.@led network.loopback"
					/>
				</div>
				<div class="mt-4">
					<DynamicList
						uci="openwisp.{cfgId}.tags"
						label={t('openwisp.tags')}
						validate={tagValidator}
						placeholder="branch-office"
						testid="openwisp-tags"
					/>
				</div>
			</Section>
		{/if}
	</Tabs>
{/if}
