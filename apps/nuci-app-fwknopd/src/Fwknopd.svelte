<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Single packet authorization: fwknopd opens firewall ports for a
	short time after an encrypted, signed packet. Its settings come from uci
	fwknopd or, with uci_enabled off, from the files in /etc/fwknop.
-->
<script lang="ts">
	import { FileText, QrCode, Wrench } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		Fields,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import Access from './Access.svelte';
	import { fwknopdApi, type Custom, type Stanza, type Status } from './api';
	import { device } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(fwknopdApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-fwknopd', 'write'));

	let status = $state<Status | null>(null);
	let custom = $state<Custom | null>(null);
	let error = $state('');
	let busy = $state(false);
	let qr = $state('');
	let qrOpen = $state(false);

	const loaded = $derived(uci.isLoaded('fwknopd'));
	const only = (type: string) => uci.sections('fwknopd', type)[0]?.['.name'];
	const global = $derived(only('global'));
	const network = $derived(only('network'));
	const config = $derived(only('config'));
	const managed = $derived(!!global && uci.get('fwknopd', global, 'uci_enabled') === '1');
	/** The init script needs all three sections and `global` in front. */
	const incomplete = $derived(
		!global || !network || !config || uci.sections('fwknopd')[0]?.['.name'] !== global,
	);
	const networks = $derived([
		{ value: '', label: t('fwknopd.no_network') },
		...uci
			.sections('network', 'interface')
			.map((s) => ({ value: s['.name'], label: s['.name'] })),
	]);
	/** Comma-separated values with room to wrap in a table cell. */
	const spaced = (v: unknown) => String(v ?? '').replace(/,\s*/g, ', ');
	const rows = $derived((custom?.stanzas ?? []).map((stanza, id) => ({ id, stanza })));

	const message = (e: unknown) => String((e as Error).message ?? e);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('fwknopd', 'network').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function guard(work: () => Promise<unknown>) {
		busy = true;
		try {
			await work();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	const run = (action: ServiceAction) =>
		guard(async () => {
			await api.service(action);
			await refresh();
		});

	const readFiles = () => guard(async () => (custom = await api.custom()));

	const showQr = (s: Stanza) =>
		guard(async () => {
			const key = s.KEY_BASE64 ? 'KEY_BASE64' : 'KEY';
			const hmac = s.HMAC_KEY_BASE64 ? 'HMAC_KEY_BASE64' : 'HMAC_KEY';
			qr = (await api.qr(key, s[key] ?? '', hmac, s[hmac] ?? '')).svg;
			qrOpen = true;
		});

	function repair() {
		if (!global) uci.add('fwknopd', 'global', undefined, { uci_enabled: '0' });
		if (!network) uci.add('fwknopd', 'network');
		if (!config) uci.add('fwknopd', 'config');
		const all = uci.sections('fwknopd');
		const first = all.filter((s) => s['.type'] === 'global');
		const rest = all.filter((s) => s['.type'] !== 'global');
		uci.order(
			'fwknopd',
			[...first, ...rest].map((s) => s['.name']),
		);
	}
</script>

{#if !canControl}<Alert testid="fwknopd-readonly">{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('fwknopd.help')}>
	{#if status}
		<ServiceControls
			testid="fwknopd"
			running={status.running}
			enabled={status.boot}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			blocked={status.issues.length > 0}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if status.issues.length}
			<Alert kind="warning" testid="fwknopd-issues">
				<p>{t('fwknopd.validation')}</p>
				<ul class="list-disc ps-5">
					{#each status.issues as issue, i (i)}
						<li>
							<span class="font-mono text-xs wrap-anywhere"
								>{[issue.section, issue.field].filter(Boolean).join('.')}</span
							>: {t(`fwknopd.issue.${issue.code}`)}
						</li>
					{/each}
				</ul>
			</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded}
	<Section title={t('fwknopd.configuration')} description={t('fwknopd.firewall_help')}>
		{#if incomplete}
			<Alert kind="warning">
				{t('fwknopd.incomplete')}
				{#snippet actions()}
					{#if canControl}
						<Button
							size="xs"
							icon={Wrench}
							disabled={uci.busy}
							onclick={repair}
							testid="fwknopd-initialize">{t('fwknopd.initialize')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{/if}
		{#if global}
			<Toggle
				label={t('fwknopd.managed')}
				description={t('fwknopd.managed_help')}
				uci="fwknopd.{global}.uci_enabled"
				testid="fwknopd-managed"
			/>
		{/if}
		<Fields>
			{#if network}
				<Select
					label={t('fwknopd.network')}
					description={t('fwknopd.network_help')}
					uci="fwknopd.{network}.network"
					options={networks}
					testid="fwknopd-network"
				/>
			{/if}
			{#if config}
				<TextField
					label={t('fwknopd.interface')}
					description={t('fwknopd.interface_help')}
					uci="fwknopd.{config}.PCAP_INTF"
					validate={device}
					placeholder="eth1"
					testid="fwknopd-interface"
				/>
				<TextField
					label={t('fwknopd.max_age')}
					description={t('fwknopd.max_age_help')}
					uci="fwknopd.{config}.MAX_SPA_PACKET_AGE"
					validate={validators.integer(1, 86400)}
					placeholder="120"
				/>
				<Toggle
					label={t('fwknopd.forwarding')}
					uci="fwknopd.{config}.ENABLE_IPT_FORWARDING"
					on="Y"
					off="N"
				/>
				<Toggle
					label={t('fwknopd.nat_dns')}
					uci="fwknopd.{config}.ENABLE_NAT_DNS"
					on="Y"
					off="N"
				/>
			{/if}
		</Fields>
	</Section>

	<Section title={t('fwknopd.access')} description={t('fwknopd.access_help')}>
		{#if !managed}<Alert>{t('fwknopd.raw_mode')}</Alert>{/if}
		<SectionList
			config="fwknopd"
			type="access"
			testid="fwknopd-stanzas"
			movable
			columns={[
				{ option: 'SOURCE', label: t('fwknopd.source'), mono: true, format: spaced },
				{
					option: 'OPEN_PORTS',
					label: t('fwknopd.open_ports'),
					format: (v) => spaced(v) || t('fwknopd.requested'),
				},
				{
					option: 'FW_ACCESS_TIMEOUT',
					label: t('fwknopd.timeout'),
					format: (v) => t('fwknopd.seconds', { count: String(v || 30) }),
				},
			]}
			defaults={{ SOURCE: 'ANY', REQUIRE_SOURCE_ADDRESS: 'Y' }}
			addLabel={t('fwknopd.add')}
			editTitle={t('fwknopd.entry')}
			empty={t('fwknopd.no_access')}
		>
			{#snippet editor(section)}<Access {host} {section} />{/snippet}
		</SectionList>
	</Section>
{/if}

{#if canControl}
	<Section title={t('fwknopd.custom')} description={t('fwknopd.custom_help')}>
		{#if custom}
			{#if custom.truncated}<Alert kind="warning">{t('fwknopd.truncated')}</Alert>{/if}
			{#if custom.warnings}
				<Alert kind="warning">{t('fwknopd.skipped', { count: custom.warnings })}</Alert>
			{/if}
			<DataTable
				testid="fwknopd-files"
				columns={[
					{ key: 'source', label: t('fwknopd.source'), mono: true },
					{ key: 'ports', label: t('fwknopd.open_ports') },
					{ key: 'actions', label: '', align: 'right' },
				]}
				{rows}
				rowKey={(r) => String(r.id)}
				empty={t('fwknopd.no_stanzas')}
			>
				{#snippet cell(row, column)}
					{#if column.key === 'source'}
						{spaced(row.stanza.SOURCE)}
					{:else if column.key === 'ports'}
						{spaced(row.stanza.OPEN_PORTS) || t('fwknopd.requested')}
					{:else}
						<Button
							kind="ghost"
							size="xs"
							icon={QrCode}
							label={t('fwknopd.qr_for', { source: row.stanza.SOURCE })}
							disabled={busy}
							onclick={() => showQr(row.stanza)}
						/>
					{/if}
				{/snippet}
			</DataTable>
		{/if}
		<div>
			<Button icon={FileText} {busy} onclick={readFiles} testid="fwknopd-custom"
				>{t('fwknopd.read_custom')}</Button
			>
		</div>
	</Section>
{/if}

<Modal bind:open={qrOpen} title={t('fwknopd.qr_title')} onclose={() => (qr = '')}>
	<Alert kind="warning">{t('fwknopd.qr_secret')}</Alert>
	{#if qr}
		<!-- eslint-disable-next-line nuci/no-component-classes -- scanners need the light background in both themes -->
		<div class="mx-auto w-full max-w-80 bg-white">
			<img class="w-full" src="data:image/svg+xml;base64,{qr}" alt={t('fwknopd.qr_alt')} />
		</div>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (qrOpen = false)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
