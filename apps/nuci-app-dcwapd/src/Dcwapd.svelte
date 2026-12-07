<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, TextField, Select, Toggle, poll } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { dcwapdApi, type Action, type Status, type Radio } from './api';
	import { fields, groups, protocols, validate, words } from './validate';
	import { prepareBridge } from './prepare';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(dcwapdApi(host)),
		canRun = $derived(host.hasAccess('nuci-app-dcwapd', 'write'));
	let st = $state<Status | null>(null),
		radios = $state<Record<string, Radio>>({}),
		error = $state(''),
		loadError = $state(''),
		busy = $state(false);
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const sections = $derived(uci.sections('dcwapd'));
	async function refresh() {
		try {
			st = await api.status();
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('dcwapd').catch((e: unknown) => (loadError = String(e)));
		if (host.uci.canWrite('network')) {
			void host.uci.load('network').catch((e: unknown) => (loadError = String(e)));
			void api
				.wifi()
				.then(async (r) => {
					radios = r;
					if (
						host.uci.canWrite('wireless') &&
						Object.values(r).some((v) => v.interfaces?.length)
					)
						await host.uci.load('wireless');
				})
				.catch(() => {});
		}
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
	async function prepare(name: string) {
		error = '';
		try {
			const bridge = uci.get('dcwapd', name, 'bridge'),
				ports = words(uci.get('dcwapd', name, 'interfaces'));
			if (typeof bridge !== 'string') throw new Error(t('dcwapd.invalid'));
			const e = prepareBridge(uci, bridge, ports, radios, (c) => host.uci.canWrite(c));
			if (e) error = t(e);
			else host.notify('success', t('dcwapd.prepared'));
		} catch (e) {
			error = String(e);
		}
	}
	function add(group: string) {
		let name =
			group === 'general'
				? 'general'
				: group === 'filter-set' && !uci.getSection('dcwapd', 'TFP_Default')
					? 'TFP_Default'
					: '';
		if (!name) {
			let i = 1;
			do {
				name = `${group.replace('-', '_')}_${i++}`;
			} while (uci.getSection('dcwapd', name));
		}
		const filter = sections.find((s) => s['.type'] === 'filter')?.['.name'] ?? '',
			channel = sections.find((s) => s['.type'] === 'datachannel')?.['.name'] ?? '';
		const values: Record<string, string> =
			group === 'general'
				? { enabled: '0', tmpdir: '/tmp/nuci-dcwapd' }
				: group === 'channel-set'
					? {
							enabled: '0',
							ssid: 'NuCI Primary',
							bridge: 'br-lan',
							data_channels: channel,
						}
					: group === 'datachannel'
						? { ssid: 'NuCI Data', bridge: 'br-dcw', interfaces: '' }
						: group === 'filter'
							? {
									packet_size: '*',
									source_ip: '*',
									source_port: '*',
									protocol: 'tcp',
									dest_port: '80',
								}
							: { mac: '*', filters: filter };
		uci.add('dcwapd', group, name, values);
	}
	const number = (v: number) => new Intl.NumberFormat(host.locale).format(v);
</script>

<Section title={t('dcwapd.nav')} description={t('dcwapd.help')}>
	{#if error || loadError}<p role="alert" class="text-error">{error || loadError}</p>{/if}
	{#if !host.uci.canWrite('dcwapd')}<p>{t('dcwapd.read_only')}</p>{/if}
	{#if st}
		<div class="flex flex-wrap gap-2">
			<span class="badge" data-testid="dcw-running"
				>{t(st.running ? 'dcwapd.running' : 'dcwapd.stopped')}</span
			><span class="badge" data-testid="dcw-boot"
				>{t(st.boot ? 'dcwapd.boot_on' : 'dcwapd.boot_off')}</span
			>
		</div>
		{#if !st.config_valid}<p role="status">{t('dcwapd.invalid_config')}</p>{/if}
		{#if st.missing_bridges.length}<p role="status">
				{t('dcwapd.missing', { names: st.missing_bridges.join(', ') })}
			</p>{/if}
		{#if st.unexpected_files.length}<p role="status">
				{t('dcwapd.unexpected', { names: st.unexpected_files.join(', ') })}
			</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					data-testid="dcw-{a}"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}>{t(`dcwapd.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert">{t('dcwapd.failed', { code: st.job.rc })}</p>{/if}
	{:else if !error}<span
			role="status"
			aria-label={t('dcwapd.loading')}
			class="loading loading-spinner"
		></span>{/if}
</Section>
{#if st}
	<Section title={t('dcwapd.kernel')}>
		{#if !st.kernel_available}<p>{t('dcwapd.kernel_missing')}</p>{/if}
		<p data-testid="dcw-filter-count">
			{t('dcwapd.profiles', { count: number(st.kernel.filters) })}
		</p>
		<p data-testid="dcw-remap-count">
			{t('dcwapd.remaps', { count: number(st.kernel.remaps) })}
		</p>
		<details>
			<summary>{t('dcwapd.details')}</summary>
			<pre class="overflow-x-auto whitespace-pre-wrap" data-testid="dcw-kernel">{st.kernel
					.output}</pre>
		</details>
		{#if st.kernel.truncated}<p role="status">{t('dcwapd.truncated')}</p>{/if}
	</Section>
{/if}
{#if uci.isLoaded('dcwapd')}
	{#each groups as group (group)}
		<Section
			title={t(`dcwapd.${group}`)}
			description={group === 'filter' ? t('dcwapd.ip_help') : undefined}
		>
			{#each sections.filter((s) => s['.type'] === group) as s (s['.name'])}
				{@const name = s['.name']}
				<fieldset class="fieldset border-base-300 rounded-box border p-4">
					<legend class="fieldset-legend">{name}</legend>
					{#each fields.filter((f) => f.group === group) as f (f.key)}
						{#if f.kind === 'bool'}<Toggle
								label={t(`dcwapd.field_${group}_${f.key}`)}
								uci={`dcwapd.${name}.${f.key}`}
							/>
						{:else if f.kind === 'protocol'}<Select
								label={t(`dcwapd.field_${group}_${f.key}`)}
								uci={`dcwapd.${name}.${f.key}`}
								options={protocols.map((value) => ({ value, label: value }))}
							/>
						{:else}<TextField
								label={t(`dcwapd.field_${group}_${f.key}`)}
								uci={`dcwapd.${name}.${f.key}`}
								validate={(v) => validate(f.key, v)}
								testid={`dcw-${name}-${f.key}`}
							/>{/if}
					{/each}
					<div class="flex flex-wrap gap-2">
						{#if group === 'datachannel'}<button
								type="button"
								class="btn btn-sm"
								data-testid="dcw-{name}-prepare"
								disabled={!host.uci.canWrite('network') ||
									!uci.isLoaded('network') ||
									working}
								onclick={() => prepare(name)}>{t('dcwapd.prepare')}</button
							>{/if}
						{#if group !== 'general' && name !== 'TFP_Default'}<button
								type="button"
								class="btn btn-sm btn-error"
								disabled={!host.uci.canWrite('dcwapd') || working}
								onclick={() => uci.remove('dcwapd', name)}
								>{t('dcwapd.remove')}</button
							>{/if}
					</div>
				</fieldset>
			{/each}
			{#if group !== 'general' || !sections.some((s) => s['.name'] === 'general')}<button
					type="button"
					class="btn btn-sm"
					data-testid="dcw-add-{group}"
					disabled={!host.uci.canWrite('dcwapd') || working}
					onclick={() => add(group)}
					>{t('dcwapd.add', { type: t(`dcwapd.${group}`) })}</button
				>{/if}
		</Section>
	{/each}
{/if}
