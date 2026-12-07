<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, poll, Section, Select, Tabs, TextField, toasts } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { olsrApi, type Action, type InfoResult, type Status, type Target } from './api';
	import {
		etxBadge,
		formatEtx,
		ipv4Ok,
		ipv6Ok,
		pathOk,
		portOk,
		prefixOk,
		speedPairOk,
		ufloatOk,
		uintRangeOk,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(olsrApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-olsr', 'write'));

	let st = $state<Status | null>(null);
	let snap = $state<InfoResult | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state('status');
	let activeCfg = $state<Target>('olsrd');
	let showV4 = $state(true);
	let showV6 = $state(true);

	// New section drafts
	let newIfaceNet = $state('lan');
	let newIfaceMode = $state('mesh');
	let newIfaceWeight = $state('');
	let newIfaceErr = $state('');

	let newHna4Net = $state('');
	let newHna4Mask = $state('255.255.255.0');
	let newHna4Err = $state('');

	let newHna6Net = $state('');
	let newHna6Prefix = $state('64');
	let newHna6Err = $state('');

	let newPlugLib = $state('olsrd_jsoninfo.so.1.1');
	let newPlugPort = $state('');
	let newPlugAccept = $state('127.0.0.1');
	let newPlugErr = $state('');

	const writable = $derived(host.uci.canWrite(activeCfg));
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded(activeCfg));
	const mainSection = $derived(uci.sections(activeCfg, 'olsrd')[0]);
	const mainId = $derived(mainSection?.['.name'] ?? '');
	const ifaceSections = $derived(uci.sections(activeCfg, 'Interface'));
	const hna4Sections = $derived(uci.sections(activeCfg, 'Hna4'));
	const hna6Sections = $derived(uci.sections(activeCfg, 'Hna6'));
	const pluginSections = $derived(uci.sections(activeCfg, 'LoadPlugin'));

	const networkOptions = $derived.by(() => {
		const list: string[] = [];
		for (const n of st?.networks ?? ['lan', 'wan']) {
			if (!list.includes(n)) list.push(n);
		}
		return list;
	});

	const pluginOptions = $derived.by(() => {
		const list: string[] = [];
		for (const p of st?.plugins ?? [
			'olsrd_jsoninfo.so.1.1',
			'olsrd_txtinfo.so.1.1',
			'olsrd_nameservice.so.0.4',
			'olsrd_sgwdynspeed.so.1.0.0',
		]) {
			if (!list.includes(p)) list.push(p);
		}
		return list;
	});

	const liveIfaces = $derived.by(() => {
		const out: Array<{
			proto: string;
			name: string;
			up: boolean;
			ip: string;
			mask: string;
			mtu: number;
			mode: string;
		}> = [];
		if (showV4 && snap?.v4?.interfaces) {
			for (const i of snap.v4.interfaces) {
				out.push({
					proto: 'IPv4',
					name: i.name ?? '',
					up: !!i.olsrInterface?.up,
					ip: i.olsrInterface?.ipAddress ?? '',
					mask: i.olsrInterface?.ipv4Netmask ?? '',
					mtu: i.olsrInterface?.mtu ?? 0,
					mode: i.olsrInterface?.mode ?? '',
				});
			}
		}
		if (showV6 && snap?.v6?.interfaces) {
			for (const i of snap.v6.interfaces) {
				out.push({
					proto: 'IPv6',
					name: i.name ?? '',
					up: !!i.olsrInterface?.up,
					ip: i.olsrInterface?.ipAddress ?? '',
					mask: i.olsrInterface?.ipv4Netmask ?? '',
					mtu: i.olsrInterface?.mtu ?? 0,
					mode: i.olsrInterface?.mode ?? '',
				});
			}
		}
		return out;
	});

	const liveLinks = $derived.by(() => {
		const out: Array<{
			proto: string;
			local: string;
			remote: string;
			lq: string;
			cost?: number;
		}> = [];
		if (showV4 && snap?.v4?.links) {
			for (const l of snap.v4.links) {
				out.push({
					proto: 'IPv4',
					local: l.localIP ?? '',
					remote: l.remoteIP ?? '',
					lq: `${(l.linkQuality ?? 0).toFixed(2)} / ${(l.neighborLinkQuality ?? 0).toFixed(2)}`,
					cost: l.linkCost,
				});
			}
		}
		if (showV6 && snap?.v6?.links) {
			for (const l of snap.v6.links) {
				out.push({
					proto: 'IPv6',
					local: l.localIP ?? '',
					remote: l.remoteIP ?? '',
					lq: `${(l.linkQuality ?? 0).toFixed(2)} / ${(l.neighborLinkQuality ?? 0).toFixed(2)}`,
					cost: l.linkCost,
				});
			}
		}
		return out;
	});

	const liveRoutes = $derived.by(() => {
		const out: Array<{
			proto: string;
			dest: string;
			gw: string;
			metric: number;
			cost?: number;
			iface: string;
		}> = [];
		if (showV4 && snap?.v4?.routes) {
			for (const r of snap.v4.routes) {
				out.push({
					proto: 'IPv4',
					dest: `${r.destination ?? ''}/${r.genmask ?? 0}`,
					gw: r.gateway ?? '',
					metric: r.metric ?? 0,
					cost: r.rtpMetricCost,
					iface: r.networkInterface ?? '',
				});
			}
		}
		if (showV6 && snap?.v6?.routes) {
			for (const r of snap.v6.routes) {
				out.push({
					proto: 'IPv6',
					dest: `${r.destination ?? ''}/${r.genmask ?? 0}`,
					gw: r.gateway ?? '',
					metric: r.metric ?? 0,
					cost: r.rtpMetricCost,
					iface: r.networkInterface ?? '',
				});
			}
		}
		return out;
	});

	const liveHna = $derived.by(() => {
		const out: Array<{ proto: string; dest: string; gw: string }> = [];
		if (showV4 && snap?.v4?.hna) {
			for (const h of snap.v4.hna) {
				out.push({
					proto: 'IPv4',
					dest: `${h.destination ?? ''}/${h.genmask ?? 0}`,
					gw: h.gateway ?? '',
				});
			}
		}
		if (showV6 && snap?.v6?.hna) {
			for (const h of snap.v6.hna) {
				out.push({
					proto: 'IPv6',
					dest: `${h.destination ?? ''}/${h.genmask ?? 0}`,
					gw: h.gateway ?? '',
				});
			}
		}
		return out;
	});

	const liveMid = $derived.by(() => {
		const out: Array<{ proto: string; ip: string; aliases: string }> = [];
		if (showV4 && snap?.v4?.mid) {
			for (const m of snap.v4.mid) {
				out.push({
					proto: 'IPv4',
					ip: m.ipAddress ?? '',
					aliases: (m.aliases ?? [])
						.map((a) => a.ipAddress ?? '')
						.filter(Boolean)
						.join(', '),
				});
			}
		}
		if (showV6 && snap?.v6?.mid) {
			for (const m of snap.v6.mid) {
				out.push({
					proto: 'IPv6',
					ip: m.ipAddress ?? '',
					aliases: (m.aliases ?? [])
						.map((a) => a.ipAddress ?? '')
						.filter(Boolean)
						.join(', '),
				});
			}
		}
		return out;
	});

	const liveTopo = $derived.by(() => {
		const out: Array<{
			proto: string;
			dest: string;
			lasthop: string;
			lq: string;
			cost?: number;
		}> = [];
		if (showV4 && snap?.v4?.topology) {
			for (const tp of snap.v4.topology) {
				out.push({
					proto: 'IPv4',
					dest: tp.destinationIP ?? '',
					lasthop: tp.lastHopIP ?? '',
					lq: `${(tp.linkQuality ?? 0).toFixed(2)} / ${(tp.neighborLinkQuality ?? 0).toFixed(2)}`,
					cost: tp.tcEdgeCost,
				});
			}
		}
		if (showV6 && snap?.v6?.topology) {
			for (const tp of snap.v6.topology) {
				out.push({
					proto: 'IPv6',
					dest: tp.destinationIP ?? '',
					lasthop: tp.lastHopIP ?? '',
					lq: `${(tp.linkQuality ?? 0).toFixed(2)} / ${(tp.neighborLinkQuality ?? 0).toFixed(2)}`,
					cost: tp.tcEdgeCost,
				});
			}
		}
		return out;
	});

	function fmtHost(ip: string): string {
		const h = snap?.hosts?.[ip];
		return h ? `${ip} (${h})` : ip;
	}

	const willValidator = (v: string) => (uintRangeOk(v, 0, 7) ? null : t('olsr.err_range'));
	const debugValidator = (v: string) => (uintRangeOk(v, 0, 9) ? null : t('olsr.err_range'));
	const floatValidator = (v: string) => (ufloatOk(v) ? null : t('olsr.err_float'));
	const speedValidator = (v: string) => (speedPairOk(v) ? null : t('olsr.err_speed'));
	const pathValidator = (v: string) => (pathOk(v) ? null : t('olsr.err_path'));
	const mprValidator = (v: string) => (uintRangeOk(v, 1, 255) ? null : t('olsr.err_range'));

	async function refresh() {
		try {
			st = await api.status();
			snap = await api.info('all');
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		void Promise.all([host.uci.load('olsrd'), host.uci.load('olsrd6')]).catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 4000);
	});

	async function run(target: Target, action: Action) {
		busy = true;
		try {
			await api.service(target, action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	function isIgnored(v: unknown): boolean {
		return v === '1' || v === 'yes' || v === 'true';
	}

	function toggleIgnore(sid: string, current: unknown) {
		uci.set(activeCfg, sid, 'ignore', isIgnored(current) ? '0' : '1');
	}

	function addInterface() {
		const net = newIfaceNet.trim();
		const weight = newIfaceWeight.trim();
		if (!net) {
			newIfaceErr = t('olsr.err_required');
			return;
		}
		if (weight && !uintRangeOk(weight, 0, 65535)) {
			newIfaceErr = t('olsr.err_range');
			return;
		}
		newIfaceErr = '';
		const values: Record<string, string | string[]> = {
			interface: [net],
			Mode: newIfaceMode,
		};
		if (weight) values.Weight = weight;
		uci.add(activeCfg, 'Interface', undefined, values);
		newIfaceWeight = '';
	}

	function addHna4() {
		const netaddr = newHna4Net.trim();
		const netmask = newHna4Mask.trim();
		if (!ipv4Ok(netaddr, false) || !ipv4Ok(netmask, false)) {
			newHna4Err = t('olsr.err_ipv4');
			return;
		}
		newHna4Err = '';
		uci.add(activeCfg, 'Hna4', undefined, { netaddr, netmask });
		newHna4Net = '';
	}

	function addHna6() {
		const netaddr = newHna6Net.trim();
		const prefix = newHna6Prefix.trim();
		if (!ipv6Ok(netaddr, false)) {
			newHna6Err = t('olsr.err_ipv6');
			return;
		}
		if (!prefixOk(prefix)) {
			newHna6Err = t('olsr.err_prefix');
			return;
		}
		newHna6Err = '';
		uci.add(activeCfg, 'Hna6', undefined, { netaddr, prefix });
		newHna6Net = '';
	}

	function addPlugin() {
		const library = newPlugLib.trim();
		const port = newPlugPort.trim();
		const accept = newPlugAccept.trim();
		if (!library) {
			newPlugErr = t('olsr.err_required');
			return;
		}
		if (!portOk(port, true)) {
			newPlugErr = t('olsr.err_port');
			return;
		}
		newPlugErr = '';
		const values: Record<string, string> = { library };
		if (port) values.port = port;
		if (accept) values.accept = accept;
		uci.add(activeCfg, 'LoadPlugin', undefined, values);
		newPlugPort = '';
	}
</script>

<Section title={t('olsr.nav')} description={t('olsr.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('olsr.read_only')}</p>{/if}
	{#if st}
		<div class="grid gap-3 md:grid-cols-2" data-testid="olsr-ready">
			{#each [{ id: 'olsrd' as Target, label: t('olsr.v4_label'), d: st.v4 }, { id: 'olsrd6' as Target, label: t('olsr.v6_label'), d: st.v6 }] as row (row.id)}
				<div class="border-base-300 rounded-box border p-3">
					<div class="flex flex-wrap items-center gap-2">
						<span class="font-semibold">{row.label}</span>
						<span
							class="badge {row.d.running ? 'badge-success' : 'badge-ghost'}"
							data-testid="olsr-{row.id}-running"
							>{row.d.running ? t('olsr.running') : t('olsr.stopped')}</span
						>
						<span class="badge badge-ghost" data-testid="olsr-{row.id}-boot"
							>{row.d.enabled ? t('olsr.boot_on') : t('olsr.boot_off')}</span
						>
					</div>
					{#if canRun}
						<div class="mt-2 flex flex-wrap gap-1.5">
							{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as action (action)}
								<button
									type="button"
									class="btn btn-xs"
									disabled={working}
									onclick={() => run(row.id, action as Action)}
									data-testid="olsr-{row.id}-{action}"
									>{t(`olsr.${action}`)}</button
								>
							{/each}
						</div>
					{/if}
				</div>
			{/each}
		</div>
		<div class="mt-3 flex flex-wrap items-center gap-3">
			<span class="text-sm font-medium">{t('olsr.editing_config')}:</span>
			<div class="join">
				<button
					type="button"
					class="btn btn-xs join-item {activeCfg === 'olsrd' ? 'btn-primary' : ''}"
					onclick={() => (activeCfg = 'olsrd')}
					data-testid="olsr-cfg-v4">{t('olsr.v4_label')}</button
				>
				<button
					type="button"
					class="btn btn-xs join-item {activeCfg === 'olsrd6' ? 'btn-primary' : ''}"
					onclick={() => (activeCfg = 'olsrd6')}
					data-testid="olsr-cfg-v6">{t('olsr.v6_label')}</button
				>
			</div>
			<button
				type="button"
				class="btn btn-xs btn-ghost"
				disabled={working}
				onclick={refresh}
				data-testid="olsr-refresh">{t('olsr.refresh')}</button
			>
		</div>
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('olsr.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={[
		{ id: 'status', label: t('olsr.tab_status') },
		{ id: 'general', label: t('olsr.tab_general') },
		{ id: 'interfaces', label: t('olsr.tab_interfaces') },
		{ id: 'hna', label: t('olsr.tab_hna') },
		{ id: 'plugins', label: t('olsr.tab_plugins') },
	]}
>
	{#if tab === 'status'}
		<Section title={t('olsr.tab_status')}>
			<div class="mb-3 flex flex-wrap gap-4">
				<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
					<input type="checkbox" class="checkbox checkbox-sm" bind:checked={showV4} />
					<span>{t('olsr.show_v4')}</span>
				</label>
				<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
					<input type="checkbox" class="checkbox checkbox-sm" bind:checked={showV6} />
					<span>{t('olsr.show_v6')}</span>
				</label>
			</div>
			{#if !snap?.v4 && !snap?.v6}
				<p class="text-sm" data-testid="olsr-no-data">{t('olsr.status_no_data')}</p>
			{:else}
				<h3 class="mb-2 font-semibold">{t('olsr.sec_interfaces')}</h3>
				{#if liveIfaces.length === 0}
					<p class="mb-4 text-sm">{t('olsr.empty_table')}</p>
				{:else}
					<div class="mb-4 overflow-x-auto">
						<table class="table table-sm" data-testid="olsr-live-ifaces">
							<thead>
								<tr>
									<th>{t('olsr.col_proto')}</th>
									<th>{t('olsr.col_iface')}</th>
									<th>{t('olsr.col_state')}</th>
									<th>{t('olsr.col_ip')}</th>
									<th>{t('olsr.col_netmask')}</th>
									<th>{t('olsr.col_mtu')}</th>
									<th>{t('olsr.col_mode')}</th>
								</tr>
							</thead>
							<tbody>
								{#each liveIfaces as row, idx (idx)}
									<tr>
										<td>{row.proto}</td>
										<td class="font-mono">{row.name}</td>
										<td>
											<span
												class="badge badge-xs {row.up
													? 'badge-success'
													: 'badge-ghost'}"
												>{row.up ? t('olsr.up') : t('olsr.down')}</span
											>
										</td>
										<td class="font-mono">{row.ip}</td>
										<td class="font-mono">{row.mask}</td>
										<td class="font-mono">{row.mtu}</td>
										<td>{row.mode}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				<h3 class="mb-2 font-semibold">{t('olsr.sec_links')}</h3>
				{#if liveLinks.length === 0}
					<p class="mb-4 text-sm">{t('olsr.empty_table')}</p>
				{:else}
					<div class="mb-4 overflow-x-auto">
						<table class="table table-sm" data-testid="olsr-live-links">
							<thead>
								<tr>
									<th>{t('olsr.col_proto')}</th>
									<th>{t('olsr.col_local')}</th>
									<th>{t('olsr.col_remote')}</th>
									<th>{t('olsr.col_lq')}</th>
									<th>{t('olsr.col_etx')}</th>
								</tr>
							</thead>
							<tbody>
								{#each liveLinks as row, idx (idx)}
									<tr>
										<td>{row.proto}</td>
										<td class="font-mono">{fmtHost(row.local)}</td>
										<td class="font-mono">{fmtHost(row.remote)}</td>
										<td class="font-mono">{row.lq}</td>
										<td>
											<span class="badge badge-xs {etxBadge(row.cost)}"
												>{formatEtx(row.cost)}</span
											>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				<h3 class="mb-2 font-semibold">{t('olsr.sec_routes')}</h3>
				{#if liveRoutes.length === 0}
					<p class="mb-4 text-sm">{t('olsr.empty_table')}</p>
				{:else}
					<div class="mb-4 overflow-x-auto">
						<table class="table table-sm">
							<thead>
								<tr>
									<th>{t('olsr.col_proto')}</th>
									<th>{t('olsr.col_dest')}</th>
									<th>{t('olsr.col_gw')}</th>
									<th>{t('olsr.col_metric')}</th>
									<th>{t('olsr.col_etx')}</th>
									<th>{t('olsr.col_iface')}</th>
								</tr>
							</thead>
							<tbody>
								{#each liveRoutes as row, idx (idx)}
									<tr>
										<td>{row.proto}</td>
										<td class="font-mono">{row.dest}</td>
										<td class="font-mono">{fmtHost(row.gw)}</td>
										<td class="font-mono">{row.metric}</td>
										<td>
											<span class="badge badge-xs {etxBadge(row.cost)}"
												>{formatEtx(row.cost)}</span
											>
										</td>
										<td class="font-mono">{row.iface}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				<h3 class="mb-2 font-semibold">{t('olsr.sec_hna')}</h3>
				{#if liveHna.length === 0}
					<p class="mb-4 text-sm">{t('olsr.empty_table')}</p>
				{:else}
					<div class="mb-4 overflow-x-auto">
						<table class="table table-sm">
							<thead>
								<tr>
									<th>{t('olsr.col_proto')}</th>
									<th>{t('olsr.col_dest')}</th>
									<th>{t('olsr.col_gw')}</th>
								</tr>
							</thead>
							<tbody>
								{#each liveHna as row, idx (idx)}
									<tr>
										<td>{row.proto}</td>
										<td class="font-mono">{row.dest}</td>
										<td class="font-mono">{fmtHost(row.gw)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				<h3 class="mb-2 font-semibold">{t('olsr.sec_mid')}</h3>
				{#if liveMid.length === 0}
					<p class="mb-4 text-sm">{t('olsr.empty_table')}</p>
				{:else}
					<div class="mb-4 overflow-x-auto">
						<table class="table table-sm">
							<thead>
								<tr>
									<th>{t('olsr.col_proto')}</th>
									<th>{t('olsr.col_ip')}</th>
									<th>{t('olsr.col_aliases')}</th>
								</tr>
							</thead>
							<tbody>
								{#each liveMid as row, idx (idx)}
									<tr>
										<td>{row.proto}</td>
										<td class="font-mono">{fmtHost(row.ip)}</td>
										<td class="font-mono">{row.aliases}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}

				<h3 class="mb-2 font-semibold">{t('olsr.sec_topology')}</h3>
				{#if liveTopo.length === 0}
					<p class="text-sm">{t('olsr.empty_table')}</p>
				{:else}
					<div class="overflow-x-auto">
						<table class="table table-sm">
							<thead>
								<tr>
									<th>{t('olsr.col_proto')}</th>
									<th>{t('olsr.col_dest')}</th>
									<th>{t('olsr.col_lasthop')}</th>
									<th>{t('olsr.col_lq')}</th>
									<th>{t('olsr.col_etx')}</th>
								</tr>
							</thead>
							<tbody>
								{#each liveTopo as row, idx (idx)}
									<tr>
										<td>{row.proto}</td>
										<td class="font-mono">{fmtHost(row.dest)}</td>
										<td class="font-mono">{fmtHost(row.lasthop)}</td>
										<td class="font-mono">{row.lq}</td>
										<td>
											<span class="badge badge-xs {etxBadge(row.cost)}"
												>{formatEtx(row.cost)}</span
											>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			{/if}
		</Section>
	{:else if tab === 'general' && loaded && mainId}
		<Section title={t('olsr.general_title')}>
			<div class="grid gap-4 md:grid-cols-2">
				<Select
					uci="{activeCfg}.{mainId}.IpVersion"
					label={t('olsr.ip_version')}
					options={[
						{ value: '', label: 'Default' },
						{ value: '4', label: 'IPv4' },
						{ value: '6', label: 'IPv6' },
						{ value: '6and4', label: '6and4' },
					]}
					testid="olsr-ip-version"
				/>
				<Select
					uci="{activeCfg}.{mainId}.AllowNoInt"
					label={t('olsr.allow_no_int')}
					options={[
						{ value: '', label: 'Default (yes)' },
						{ value: 'yes', label: t('olsr.yes') },
						{ value: 'no', label: t('olsr.no') },
					]}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.Willingness"
					label={t('olsr.willingness')}
					placeholder="3"
					validate={willValidator}
					testid="olsr-willingness"
				/>
				<Select
					uci="{activeCfg}.{mainId}.FibMetric"
					label={t('olsr.fib_metric')}
					options={[
						{ value: '', label: 'Default (flat)' },
						{ value: 'flat', label: 'flat' },
						{ value: 'correct', label: 'correct' },
						{ value: 'approx', label: 'approx' },
					]}
				/>
				<Select
					uci="{activeCfg}.{mainId}.LinkQualityLevel"
					label={t('olsr.lq_level')}
					options={[
						{ value: '', label: 'Default (2)' },
						{ value: '0', label: '0 (Disabled)' },
						{ value: '2', label: '2 (ETX)' },
					]}
				/>
				<Select
					uci="{activeCfg}.{mainId}.LinkQualityAlgorithm"
					label={t('olsr.lq_algo')}
					options={[
						{ value: '', label: 'Default' },
						{ value: 'etx_ff', label: 'etx_ff' },
						{ value: 'etx_ffeth', label: 'etx_ffeth' },
						{ value: 'etx_float', label: 'etx_float' },
						{ value: 'etx_fpm', label: 'etx_fpm' },
					]}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.LinkQualityAging"
					label={t('olsr.lq_aging')}
					placeholder="0.05"
					validate={floatValidator}
				/>
				<Select
					uci="{activeCfg}.{mainId}.LinkQualityFishEye"
					label={t('olsr.lq_fisheye')}
					options={[
						{ value: '', label: 'Default (1)' },
						{ value: '1', label: t('olsr.yes') },
						{ value: '0', label: t('olsr.no') },
					]}
				/>
				<Select
					uci="{activeCfg}.{mainId}.TcRedundancy"
					label={t('olsr.tc_redundancy')}
					options={[
						{ value: '', label: 'Default (2)' },
						{ value: '0', label: '0 (MPR selectors)' },
						{ value: '1', label: '1 (MPR selectors and MPRs)' },
						{ value: '2', label: '2 (All neighbors)' },
					]}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.MprCoverage"
					label={t('olsr.mpr_coverage')}
					placeholder="7"
					validate={mprValidator}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.Pollrate"
					label={t('olsr.pollrate')}
					placeholder="0.05"
					validate={floatValidator}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.NicChgsPollInt"
					label={t('olsr.nic_poll')}
					placeholder="2.5"
					validate={floatValidator}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.DebugLevel"
					label={t('olsr.debug_level')}
					placeholder="0"
					validate={debugValidator}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.MainIp"
					label={t('olsr.main_ip')}
					placeholder="192.168.1.1"
				/>
				<TextField
					uci="{activeCfg}.{mainId}.config_file"
					label={t('olsr.config_file')}
					placeholder="/etc/olsrd.conf"
					validate={pathValidator}
				/>
			</div>
		</Section>

		<Section title={t('olsr.smartgw_title')}>
			{#if st && !st.has_ipip}
				<p class="text-warning mb-3 text-sm">{t('olsr.no_ipip')}</p>
			{/if}
			<div class="grid gap-4 md:grid-cols-2">
				<Select
					uci="{activeCfg}.{mainId}.SmartGateway"
					label={t('olsr.sgw_enable')}
					options={[
						{ value: '', label: 'Default (no)' },
						{ value: 'no', label: t('olsr.no') },
						{ value: 'yes', label: t('olsr.yes') },
					]}
					testid="olsr-smartgw"
				/>
				<Select
					uci="{activeCfg}.{mainId}.SmartGatewayAllowNAT"
					label={t('olsr.sgw_allow_nat')}
					options={[
						{ value: '', label: 'Default (yes)' },
						{ value: 'yes', label: t('olsr.yes') },
						{ value: 'no', label: t('olsr.no') },
					]}
				/>
				<Select
					uci="{activeCfg}.{mainId}.SmartGatewayUplink"
					label={t('olsr.sgw_uplink')}
					options={[
						{ value: '', label: 'Default (both)' },
						{ value: 'none', label: 'none' },
						{ value: 'ipv4', label: 'ipv4' },
						{ value: 'ipv6', label: 'ipv6' },
						{ value: 'both', label: 'both' },
					]}
				/>
				<Select
					uci="{activeCfg}.{mainId}.SmartGatewayUplinkNAT"
					label={t('olsr.sgw_uplink_nat')}
					options={[
						{ value: '', label: 'Default (yes)' },
						{ value: 'yes', label: t('olsr.yes') },
						{ value: 'no', label: t('olsr.no') },
					]}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.SmartGatewaySpeed"
					label={t('olsr.sgw_speed')}
					placeholder="128 1024"
					validate={speedValidator}
				/>
				<TextField
					uci="{activeCfg}.{mainId}.SmartGatewayPrefix"
					label={t('olsr.sgw_prefix')}
					placeholder="::/0"
				/>
			</div>
		</Section>
	{:else if tab === 'interfaces' && loaded}
		<Section title={t('olsr.ifaces_title')}>
			{#if ifaceSections.length === 0}
				<p class="text-sm">{t('olsr.empty_table')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="olsr-ifaces-table">
						<thead>
							<tr>
								<th>{t('olsr.iface_network')}</th>
								<th>{t('olsr.col_mode')}</th>
								<th>{t('olsr.iface_weight')}</th>
								<th>{t('olsr.iface_enabled')}</th>
								{#if writable}<th>{t('olsr.col_actions')}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each ifaceSections as sec (sec['.name'])}
								<tr>
									<td class="font-mono">
										{Array.isArray(sec.interface)
											? sec.interface.join(', ')
											: (sec.interface ?? '')}
									</td>
									<td>{sec.Mode ?? 'mesh'}</td>
									<td class="font-mono">{sec.Weight ?? '0'}</td>
									<td>{isIgnored(sec.ignore) ? t('olsr.no') : t('olsr.yes')}</td>
									{#if writable}
										<td class="flex gap-1.5">
											<button
												type="button"
												class="btn btn-xs"
												onclick={() =>
													toggleIgnore(sec['.name'], sec.ignore)}
												>{t('olsr.toggle_enable')}</button
											>
											<button
												type="button"
												class="btn btn-xs btn-error btn-outline"
												onclick={() => uci.remove(activeCfg, sec['.name'])}
												>{t('olsr.remove')}</button
											>
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
			{#if writable}
				<div class="mt-3 flex flex-wrap items-end gap-2">
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-new-net"
							>{t('olsr.iface_network')}</label
						>
						<select
							id="olsr-new-net"
							class="select select-bordered select-sm"
							bind:value={newIfaceNet}
							data-testid="olsr-iface-net"
						>
							{#each networkOptions as net (net)}
								<option value={net}>{net}</option>
							{/each}
						</select>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-new-mode"
							>{t('olsr.col_mode')}</label
						>
						<select
							id="olsr-new-mode"
							class="select select-bordered select-sm"
							bind:value={newIfaceMode}
							data-testid="olsr-iface-mode"
						>
							<option value="mesh">mesh</option>
							<option value="ether">ether</option>
						</select>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-new-weight"
							>{t('olsr.iface_weight')}</label
						>
						<input
							id="olsr-new-weight"
							class="input input-bordered input-sm w-24 font-mono"
							bind:value={newIfaceWeight}
							placeholder="0"
						/>
					</div>
					<button
						type="button"
						class="btn btn-sm btn-primary"
						onclick={addInterface}
						data-testid="olsr-iface-add">{t('olsr.iface_add')}</button
					>
				</div>
				{#if newIfaceErr}<p role="alert" class="text-error mt-1 text-sm">
						{newIfaceErr}
					</p>{/if}
			{/if}
		</Section>
	{:else if tab === 'hna' && loaded}
		<Section title={t('olsr.hna4_title')}>
			{#if hna4Sections.length === 0}
				<p class="text-sm">{t('olsr.empty_table')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="olsr-hna4-table">
						<thead>
							<tr>
								<th>{t('olsr.hna_netaddr')}</th>
								<th>{t('olsr.hna_netmask')}</th>
								{#if writable}<th class="w-24">{t('olsr.col_actions')}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each hna4Sections as sec (sec['.name'])}
								<tr>
									<td class="font-mono">{sec.netaddr ?? ''}</td>
									<td class="font-mono">{sec.netmask ?? ''}</td>
									{#if writable}
										<td>
											<button
												type="button"
												class="btn btn-xs btn-error btn-outline"
												onclick={() => uci.remove(activeCfg, sec['.name'])}
												>{t('olsr.remove')}</button
											>
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
			{#if writable}
				<div class="mt-3 flex flex-wrap items-end gap-2">
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-hna4-net"
							>{t('olsr.hna_netaddr')}</label
						>
						<input
							id="olsr-hna4-net"
							class="input input-bordered input-sm font-mono"
							bind:value={newHna4Net}
							placeholder="10.20.0.0"
							data-testid="olsr-hna4-net"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-hna4-mask"
							>{t('olsr.hna_netmask')}</label
						>
						<input
							id="olsr-hna4-mask"
							class="input input-bordered input-sm font-mono"
							bind:value={newHna4Mask}
							placeholder="255.255.255.0"
							data-testid="olsr-hna4-mask"
						/>
					</div>
					<button
						type="button"
						class="btn btn-sm btn-primary"
						onclick={addHna4}
						data-testid="olsr-hna4-add">{t('olsr.hna_add')}</button
					>
				</div>
				{#if newHna4Err}<p role="alert" class="text-error mt-1 text-sm">
						{newHna4Err}
					</p>{/if}
			{/if}
		</Section>

		<Section title={t('olsr.hna6_title')}>
			{#if hna6Sections.length === 0}
				<p class="text-sm">{t('olsr.empty_table')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="olsr-hna6-table">
						<thead>
							<tr>
								<th>{t('olsr.hna_netaddr')}</th>
								<th>{t('olsr.hna_prefix')}</th>
								{#if writable}<th class="w-24">{t('olsr.col_actions')}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each hna6Sections as sec (sec['.name'])}
								<tr>
									<td class="font-mono">{sec.netaddr ?? ''}</td>
									<td class="font-mono">{sec.prefix ?? ''}</td>
									{#if writable}
										<td>
											<button
												type="button"
												class="btn btn-xs btn-error btn-outline"
												onclick={() => uci.remove(activeCfg, sec['.name'])}
												>{t('olsr.remove')}</button
											>
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
			{#if writable}
				<div class="mt-3 flex flex-wrap items-end gap-2">
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-hna6-net"
							>{t('olsr.hna_netaddr')}</label
						>
						<input
							id="olsr-hna6-net"
							class="input input-bordered input-sm font-mono"
							bind:value={newHna6Net}
							placeholder="fd00:20::"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-hna6-pre"
							>{t('olsr.hna_prefix')}</label
						>
						<input
							id="olsr-hna6-pre"
							class="input input-bordered input-sm w-24 font-mono"
							bind:value={newHna6Prefix}
							placeholder="64"
						/>
					</div>
					<button type="button" class="btn btn-sm btn-primary" onclick={addHna6}
						>{t('olsr.hna_add')}</button
					>
				</div>
				{#if newHna6Err}<p role="alert" class="text-error mt-1 text-sm">
						{newHna6Err}
					</p>{/if}
			{/if}
		</Section>
	{:else if tab === 'plugins' && loaded}
		<Section title={t('olsr.plugins_title')}>
			{#if pluginSections.length === 0}
				<p class="text-sm">{t('olsr.empty_table')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="olsr-plugins-table">
						<thead>
							<tr>
								<th>{t('olsr.plugin_lib')}</th>
								<th>{t('olsr.plugin_port')}</th>
								<th>{t('olsr.plugin_accept')}</th>
								<th>{t('olsr.iface_enabled')}</th>
								{#if writable}<th>{t('olsr.col_actions')}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each pluginSections as sec (sec['.name'])}
								<tr>
									<td class="font-mono">{sec.library ?? ''}</td>
									<td class="font-mono">{sec.port ?? ''}</td>
									<td class="font-mono">{sec.accept ?? ''}</td>
									<td>{isIgnored(sec.ignore) ? t('olsr.no') : t('olsr.yes')}</td>
									{#if writable}
										<td class="flex gap-1.5">
											<button
												type="button"
												class="btn btn-xs"
												onclick={() =>
													toggleIgnore(sec['.name'], sec.ignore)}
												>{t('olsr.toggle_enable')}</button
											>
											<button
												type="button"
												class="btn btn-xs btn-error btn-outline"
												onclick={() => uci.remove(activeCfg, sec['.name'])}
												>{t('olsr.remove')}</button
											>
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
			{#if writable}
				<div class="mt-3 flex flex-wrap items-end gap-2">
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-plug-lib"
							>{t('olsr.plugin_lib')}</label
						>
						<select
							id="olsr-plug-lib"
							class="select select-bordered select-sm font-mono"
							bind:value={newPlugLib}
							data-testid="olsr-plug-lib"
						>
							{#each pluginOptions as lib (lib)}
								<option value={lib}>{lib}</option>
							{/each}
						</select>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-plug-port"
							>{t('olsr.plugin_port')}</label
						>
						<input
							id="olsr-plug-port"
							class="input input-bordered input-sm w-24 font-mono"
							bind:value={newPlugPort}
							placeholder="9090"
							data-testid="olsr-plug-port"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="olsr-plug-accept"
							>{t('olsr.plugin_accept')}</label
						>
						<input
							id="olsr-plug-accept"
							class="input input-bordered input-sm w-32 font-mono"
							bind:value={newPlugAccept}
							placeholder="127.0.0.1"
							data-testid="olsr-plug-accept"
						/>
					</div>
					<button
						type="button"
						class="btn btn-sm btn-primary"
						onclick={addPlugin}
						data-testid="olsr-plug-add">{t('olsr.plugin_add')}</button
					>
				</div>
				{#if newPlugErr}<p role="alert" class="text-error mt-1 text-sm">
						{newPlugErr}
					</p>{/if}
			{/if}
		</Section>
	{/if}
</Tabs>
