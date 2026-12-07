<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, TextField, Toggle, poll } from '@nuci/ui';
	import { eoipApi, type Action, type Status } from './api';
	import { fields, validate, conflicts } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(eoipApi(host)),
		canRun = $derived(host.hasAccess('nuci-app-eoip', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		log = $state(''),
		showLog = $state(false),
		truncated = $state(false);
	const sections = $derived(uci.sections('eoip', 'eoip')),
		working = $derived(busy || uci.busy || !!st?.job.running);
	const rows = $derived(
		sections.map((s) => ({
			section: s['.name'],
			enabled: s.enabled === '1',
			name: String(s.name ?? ''),
			id: String(s.idtun ?? ''),
			vlans: values(s['.name']),
		})),
	);
	const invalid = $derived(conflicts(rows));
	function values(name: string): string[] {
		const v = uci.get('eoip', name, 'vlan');
		return Array.isArray(v) ? v : typeof v === 'string' && v ? [v] : [];
	}
	async function refresh() {
		try {
			st = await api.status();
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('eoip').catch((e: unknown) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			error = '';
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function report() {
		busy = true;
		try {
			const r = await api.report();
			log = r.text;
			truncated = r.truncated;
			showLog = true;
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function add() {
		let i = 1;
		while (sections.some((s) => s['.name'] === 'tunnel' + i || s.name === String(i))) i++;
		uci.add('eoip', 'eoip', 'tunnel' + i, {
			enabled: '0',
			name: String(i),
			idtun: String(i),
			dst: '192.0.2.1',
			dynamic: '0',
		});
	}
	const number = (v: number | null) =>
		v === null ? '—' : new Intl.NumberFormat(host.locale).format(v);
</script>

<Section title={t('eoip.nav')} description={t('eoip.help')}>
	<p>{t('eoip.security')}</p>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !host.uci.canWrite('eoip')}<p>{t('eoip.read_only')}</p>{/if}
	{#if st}<p data-testid="eoip-running">{t(st.running ? 'eoip.running' : 'eoip.stopped')}</p>
		<p data-testid="eoip-boot">{t(st.boot ? 'eoip.boot_on' : 'eoip.boot_off')}</p>
		{#if !st.tun_available}<p role="status">{t('eoip.no_tun')}</p>{/if}
		{#if !st.config_valid}<p role="status">{t('eoip.invalid_config')}</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					class="btn btn-sm"
					data-testid="eoip-{action}"
					disabled={!canRun ||
						working ||
						(invalid && ['start', 'restart'].includes(action))}
					onclick={() => run(action as Action)}>{t(`eoip.${action}`)}</button
				>{/each}<button class="btn btn-sm" disabled={working} onclick={report}
				>{t('eoip.log')}</button
			>
		</div>
		{#if st.job.rc}<p role="alert">{t('eoip.failed', { code: st.job.rc })}</p>{/if}
	{:else}<span role="status" aria-label={t('eoip.loading')} class="loading loading-spinner"
		></span>{/if}
</Section>
{#each st?.tunnels ?? [] as tunnel (tunnel.name)}
	<Section title={tunnel.device?.name ?? tunnel.name}>
		<p data-testid="eoip-{tunnel.name}-state">
			{t(tunnel.device?.present ? 'eoip.present' : 'eoip.absent')} · {tunnel.device?.state ??
				''}
		</p>
		{#if tunnel.device}<dl
				class="grid grid-cols-2 gap-2"
				data-testid="eoip-{tunnel.name}-counters"
			>
				<dt>{t('eoip.rx')}</dt>
				<dd>{number(tunnel.device.rx)}</dd>
				<dt>{t('eoip.tx')}</dt>
				<dd>{number(tunnel.device.tx)}</dd>
				<dt>{t('eoip.rx_bytes')}</dt>
				<dd>{number(tunnel.device.rx_bytes)}</dd>
				<dt>{t('eoip.tx_bytes')}</dt>
				<dd>{number(tunnel.device.tx_bytes)}</dd>
			</dl>{/if}
		{#each tunnel.vlans as vlan (vlan.name)}<p>
				{vlan.name}: {t(vlan.present ? 'eoip.present' : 'eoip.absent')} · {t('eoip.rx')}
				{number(vlan.rx)} · {t('eoip.tx')}
				{number(vlan.tx)}
			</p>{/each}
	</Section>
{/each}
<Section title={t('eoip.settings')} description={t('eoip.settings_help')}>
	{#if invalid}<p role="alert">{t('eoip.conflicts')}</p>{/if}
	<button
		class="btn btn-sm"
		disabled={!host.uci.canWrite('eoip') || working || sections.length >= 16}
		onclick={add}>{t('eoip.add')}</button
	>
	{#each sections as section (section['.name'])}
		{@const name = section['.name']}
		<fieldset class="fieldset border border-base-300 rounded-box p-3 my-3">
			<legend>{name}</legend>
			<Toggle label={t('eoip.field.enabled')} uci={`eoip.${name}.enabled`} />
			{#each fields as key (key)}<TextField
					label={t(`eoip.field.${key}`)}
					uci={`eoip.${name}.${key}`}
					validate={(v) =>
						uci.get('eoip', name, 'enabled') === '1' ? validate(key, v) : null}
					testid={`eoip-${name}-${key}`}
				/>{/each}
			<Toggle label={t('eoip.field.dynamic')} uci={`eoip.${name}.dynamic`} />
			<p>{t('eoip.dynamic_help')}</p>
			<label class="block my-3"
				><span class="label">{t('eoip.field.vlan')}</span><textarea
					class="textarea w-full"
					data-testid={`eoip-${name}-vlan`}
					disabled={!host.uci.canWrite('eoip') || working}
					value={values(name).join('\n')}
					oninput={(e) => {
						const v = e.currentTarget.value
							.split('\n')
							.map((v) => v.trim())
							.filter(Boolean);
						uci.set('eoip', name, 'vlan', v.length ? v : null);
					}}></textarea></label
			>
			<button
				class="btn btn-sm"
				disabled={!host.uci.canWrite('eoip') || working}
				onclick={() => uci.remove('eoip', name)}>{t('eoip.remove')}</button
			>
		</fieldset>
	{/each}
</Section>
{#if showLog}<Section title={t('eoip.log')}>
		<!-- Scrollable log: focusable so keyboard users can scroll it. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<pre
			role="log"
			aria-live="off"
			tabindex="0"
			class="overflow-auto max-h-96"
			data-testid="eoip-log">{log || t('eoip.empty_log')}</pre>
		{#if truncated}<p>{t('eoip.truncated')}</p>{/if}
	</Section>{/if}
