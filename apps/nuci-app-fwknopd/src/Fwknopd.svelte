<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Section,
		SectionList,
		TextField,
		Select,
		Toggle,
		getNuciContext,
		poll,
		validators,
	} from '@nuci/ui';
	import Access from './Access.svelte';
	import { fwknopdApi, type Status, type Action, type Custom, type Stanza } from './api';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(fwknopdApi(host));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		custom = $state<Custom | null>(null),
		qrImages = $state<Record<number, string>>({});
	const global = $derived(uci.sections('fwknopd', 'global')[0]?.['.name']),
		network = $derived(uci.sections('fwknopd', 'network')[0]?.['.name']),
		config = $derived(uci.sections('fwknopd', 'config')[0]?.['.name']),
		working = $derived(busy || uci.busy || !!st?.job.running),
		managed = $derived(global && uci.get('fwknopd', global, 'uci_enabled') === '1'),
		writable = $derived(host.uci.canWrite('fwknopd'));
	const networks = $derived([
		{ value: '', label: t('fwknopd.physical_only') },
		...uci
			.sections('network', 'interface')
			.map((s) => ({ value: s['.name'], label: s['.name'] })),
	]);
	async function refresh() {
		try {
			st = await api.status();
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('fwknopd', 'network').catch((e: unknown) => (error = String(e)));
		return poll(refresh, 3000);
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
	function initialize() {
		if (!global) uci.add('fwknopd', 'global', undefined, { uci_enabled: '0' });
		if (!network) uci.add('fwknopd', 'network');
		if (!config) uci.add('fwknopd', 'config');
		const rows = uci.sections('fwknopd');
		uci.order(
			'fwknopd',
			[
				...rows.filter((s) => s['.type'] === 'global'),
				...rows.filter((s) => s['.type'] !== 'global'),
			].map((s) => s['.name']),
		);
	}
	async function readCustom() {
		busy = true;
		error = '';
		qrImages = {};
		try {
			custom = await api.custom();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function customQr(s: Stanza, index: number) {
		busy = true;
		error = '';
		try {
			const key = s.KEY_BASE64 ? 'KEY_BASE64' : 'KEY',
				hmac = s.HMAC_KEY_BASE64 ? 'HMAC_KEY_BASE64' : 'HMAC_KEY';
			qrImages[index] = (await api.qr(key, s[key] ?? '', hmac, s[hmac] ?? '')).svg;
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('fwknopd.nav')} description={t('fwknopd.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p data-testid="fwknopd-readonly">{t('fwknopd.read_only')}</p>{/if}
	{#if st}<p data-testid="fwknopd-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="fwknopd-running"
				>{t(st.running ? 'fwknopd.running' : 'fwknopd.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="fwknopd-boot"
				>{t(st.boot ? 'fwknopd.boot_on' : 'fwknopd.boot_off')}</span
			>
		</p>
		<div class="flex gap-2 flex-wrap my-3">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					type="button"
					class="btn btn-sm"
					disabled={working || !host.hasAccess('nuci-app-fwknopd', 'write')}
					data-testid={`fwknopd-${action}`}
					onclick={() => run(action as Action)}>{t(`fwknopd.${action}`)}</button
				>{/each}
		</div>
		{#if st.job.rc != null && st.job.rc !== 0}<p role="alert" class="text-error">
				{t('fwknopd.job_failed', { code: st.job.rc })}
			</p>{/if}
		{#if st.issues.length}<p role="alert" class="text-error">{t('fwknopd.validation')}</p>
			<ul class="list-disc pl-5">
				{#each st.issues as issue, i (i)}<li>
						{issue.section} / {issue.field}: {t(`fwknopd.issue.${issue.code}`)}
					</li>{/each}
			</ul>{/if}
	{/if}
	<p>{t('fwknopd.firewall_help')}</p>
</Section>
{#if uci.isLoaded('fwknopd')}
	<Section title={t('fwknopd.configuration')}>
		{#if global}<Toggle
				label={t('fwknopd.managed')}
				uci={`fwknopd.${global}.uci_enabled`}
				description={t('fwknopd.managed_help')}
				testid="fwknopd-managed"
			/>{/if}
		<button
			type="button"
			class="btn btn-sm"
			disabled={!writable || working}
			onclick={initialize}
			data-testid="fwknopd-initialize">{t('fwknopd.initialize')}</button
		>
		{#if network}<Select
				label={t('fwknopd.network')}
				uci={`fwknopd.${network}.network`}
				options={networks}
				description={t('fwknopd.network_help')}
				testid="fwknopd-network"
			/>{/if}
		{#if config}
			<TextField
				label={t('fwknopd.interface')}
				uci={`fwknopd.${config}.PCAP_INTF`}
				validate={(v) =>
					!v || /^[A-Za-z0-9_.:-]{1,15}$/.test(v) ? null : 'fwknopd.invalid_interface'}
				testid="fwknopd-interface"
			/>
			<TextField
				label={t('fwknopd.max_age')}
				uci={`fwknopd.${config}.MAX_SPA_PACKET_AGE`}
				validate={validators.integer(1, 86400)}
				placeholder="120"
			/>
			<Toggle
				label={t('fwknopd.forwarding')}
				uci={`fwknopd.${config}.ENABLE_IPT_FORWARDING`}
				on="Y"
				off="N"
			/>
			<Toggle
				label={t('fwknopd.nat_dns')}
				uci={`fwknopd.${config}.ENABLE_NAT_DNS`}
				on="Y"
				off="N"
			/>
		{/if}
		{#if !managed}<p>{t('fwknopd.raw_mode')}</p>{/if}
	</Section>
	<Section title={t('fwknopd.access')}
		><SectionList
			config="fwknopd"
			type="access"
			columns={[
				{ option: 'SOURCE', label: t('fwknopd.source') },
				{ option: 'OPEN_PORTS', label: t('fwknopd.open_ports') },
				{ option: 'FW_ACCESS_TIMEOUT', label: t('fwknopd.timeout') },
			]}
			defaults={{ SOURCE: 'ANY', REQUIRE_SOURCE_ADDRESS: 'Y' }}
			testid="fwknopd-stanzas"
			>{#snippet editor(section)}<Access {host} {section} />{/snippet}</SectionList
		></Section
	>
{/if}
<Section title={t('fwknopd.custom')} description={t('fwknopd.custom_help')}>
	<button
		type="button"
		class="btn btn-sm"
		disabled={working}
		onclick={readCustom}
		data-testid="fwknopd-custom">{t('fwknopd.read_custom')}</button
	>
	{#if custom}<p>{t('fwknopd.custom_warnings', { count: custom.warnings })}</p>
		{#if custom.truncated}<p role="status">{t('fwknopd.truncated')}</p>{/if}
		{#each custom.stanzas as s, i (i)}<div class="border border-base-300 rounded-box p-3 my-3">
				<p>{s.SOURCE} {s.DESTINATION ?? ''}</p>
				<button
					type="button"
					class="btn btn-sm"
					disabled={working}
					onclick={() => customQr(s, i)}>{t('fwknopd.qr')}</button
				>{#if qrImages[i]}<p>{t('fwknopd.qr_secret')}</p>
					<img
						src={`data:image/svg+xml;base64,${qrImages[i]}`}
						alt={t('fwknopd.qr_alt')}
						width="320"
						height="320"
					/>{/if}
			</div>{/each}{#if !custom.stanzas.length}<p>{t('fwknopd.no_stanzas')}</p>{/if}
	{/if}
</Section>
