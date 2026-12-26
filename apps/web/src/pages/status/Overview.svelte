<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Status → Overview: system, memory, storage, interfaces, wireless, DHCP leases. -->
<script lang="ts">
	import { CircleAlert, CircleCheck } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import type {
		BoardInfo,
		DhcpLease,
		InterfaceStatus,
		RealtimeStats,
		SystemInfo,
		WirelessRadio,
	} from '@nuci/rpc';
	import {
		Alert,
		Badge,
		DataTable,
		errorText,
		formatBytes,
		formatDateTime,
		formatDuration,
		formatPercent,
		formatRate,
		Loading,
		Meter,
		Page,
		poll,
		Section,
		Stat,
		StatTile,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { addresses } from '../../lib/interfaces';
	import { fixed } from '../../lib/number';
	import { rpc } from '../../lib/services';
	import { proto } from '../network/proto-registry';

	type Key = 'board' | 'info' | 'interfaces' | 'wireless' | 'leases';

	let board = $state<BoardInfo | null>(null);
	let info = $state<SystemInfo | null>(null);
	let infoAt = 0;
	let stats = $state<RealtimeStats | null>(null);
	let cpu = $state<number | null>(null);
	let rates = $state<Record<string, { rx: number; tx: number }>>({});
	let ifaces = $state<InterfaceStatus[]>([]);
	let radios = $state<Record<string, WirelessRadio>>({});
	let leases = $state<DhcpLease[]>([]);
	let errors = $state<Partial<Record<Key, string>>>({});
	let loading = $state(true);
	let now = $state(Date.now());
	let prev: { s: RealtimeStats; at: number } | null = null;

	async function refresh() {
		const jobs: [Key, Promise<unknown>][] = [
			['board', rpc.system.board()],
			['info', rpc.system.info()],
			['interfaces', rpc.network.interfaces()],
			['wireless', rpc.network.wireless()],
			['leases', rpc.nuci.dhcp.leases()],
		];
		const results = await Promise.allSettled(jobs.map(([, p]) => p));
		const errs: Partial<Record<Key, string>> = {};
		results.forEach((r, i) => {
			const key = jobs[i]![0];
			if (r.status === 'rejected') {
				errs[key] = errorText(r.reason);
				return;
			}
			const v = r.value;
			if (key === 'board') board = v as BoardInfo;
			if (key === 'info') {
				info = v as SystemInfo;
				infoAt = Date.now();
			}
			if (key === 'interfaces')
				ifaces = (v as InterfaceStatus[]).filter((i) => i.interface !== 'loopback');
			if (key === 'wireless') radios = v as Record<string, WirelessRadio>;
			if (key === 'leases') leases = v as DhcpLease[];
		});
		errors = errs;
		loading = false;
	}

	function onStats(s: RealtimeStats) {
		const at = Date.now();
		if (prev) {
			const dt = (at - prev.at) / 1000;
			const c0 = prev.s.cpu;
			const c1 = s.cpu;
			if (c0 && c1) {
				const total = (o: typeof c1) =>
					o.user + o.nice + o.system + o.idle + o.iowait + o.irq + o.softirq + o.steal;
				const dTotal = total(c1) - total(c0);
				const dIdle = c1.idle + c1.iowait - (c0.idle + c0.iowait);
				cpu = dTotal > 0 ? Math.max(0, Math.min(1, 1 - dIdle / dTotal)) : cpu;
			}
			if (dt > 0) {
				const r: Record<string, { rx: number; tx: number }> = {};
				for (const [dev, c] of Object.entries(s.interfaces)) {
					const p = prev.s.interfaces[dev];
					if (p)
						r[dev] = {
							rx: Math.max(0, (c.rx_bytes - p.rx_bytes) / dt),
							tx: Math.max(0, (c.tx_bytes - p.tx_bytes) / dt),
						};
				}
				rates = r;
			}
		}
		prev = { s, at };
		stats = s;
		now = at;
	}

	onMount(() => {
		const stop = poll(refresh, 15_000);
		const off = rpc.events.subscribe('stats', onStats);
		return () => {
			stop();
			off();
		};
	});

	const memory = $derived.by(() => {
		if (stats) {
			const m = stats.memory;
			return { total: m.total, available: m.available, buffers: m.buffers, cached: m.cached };
		}
		if (info) {
			const m = info.memory;
			return {
				total: m.total,
				available: m.available ?? m.free,
				buffers: m.buffered,
				cached: m.cached ?? 0,
			};
		}
		return null;
	});
	const load = $derived(stats?.load ?? (info ? info.load.map((l) => l / 65536) : null));
	const uptime = $derived(stats?.uptime ?? info?.uptime ?? null);
	const localtime = $derived(info ? info.localtime + Math.round((now - infoAt) / 1000) : null);

	const protoName = (id = '') => t(proto(id)?.label ?? id);
	const ifaceRows = $derived(
		ifaces.map((i) => ({
			name: i.interface,
			proto: protoName(i.proto),
			up: i.up,
			device: i.l3_device ?? i.device ?? '',
			addrs: addresses(i),
			uptime: i.up ? (i.uptime ?? 0) : 0,
			rx: rates[i.l3_device ?? '']?.rx ?? null,
			tx: rates[i.l3_device ?? '']?.tx ?? null,
		})),
	);

	const leaseRows = $derived(
		leases.map((l) => ({
			hostname: l.hostname ?? '',
			address: l.address,
			id: l.macaddr ?? l.duid ?? '',
			expires: l.expires,
			family: l.family,
		})),
	);

	const wifi = $derived(
		Object.entries(radios).flatMap(([radio, r]) =>
			(r.interfaces ?? []).map((i) => ({
				radio,
				up: r.up,
				ifname: i.ifname ?? '',
				ssid: String(i.config?.ssid ?? ''),
				mode: String(i.config?.mode ?? ''),
			})),
		),
	);
	// Radios without an active network still exist; say so instead of "no devices".
	const idle = $derived(
		Object.entries(radios)
			.filter(([, r]) => !r.interfaces?.length)
			.map(([radio, r]) => ({
				radio,
				band: String(r.config?.band ?? ''),
				disabled: r.disabled,
			})),
	);

	// The internet connection: the "wan" interface (or the first with a default route).
	const wan = $derived(
		ifaces.find((i) => i.interface === 'wan') ??
			ifaces.find((i) => i.route?.some((r) => r.target === '0.0.0.0')),
	);
	const wanRate = $derived(wan ? rates[wan.l3_device ?? ''] : undefined);
	const wanAddr = $derived(
		wan?.['ipv4-address']?.[0]?.address ?? wan?.['ipv6-address']?.[0]?.address,
	);

	const connection = $derived({
		name: wan?.interface.toUpperCase() ?? '',
		proto: protoName(wan?.proto),
	});
	// A device with an IPv4 and an IPv6 lease is one device.
	const devices = $derived(
		new Set(leases.map((l) => l.hostname || l.macaddr || l.duid || l.address)).size,
	);

	const pct = (used: number, total: number) => (total > 0 ? used / total : 0);
</script>

{#snippet rate(label: string, value?: number)}
	<div>
		<dt class="text-base-content/70 text-xs tracking-wide uppercase">{label}</dt>
		<dd class="text-lg font-medium tabular-nums sm:text-2xl">{formatRate(value)}</dd>
	</div>
{/snippet}

<Page title={t('overview.title')}>
	{#if loading}
		<Loading />
	{:else}
		{#if wan}
			<Section testid="overview-internet">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-4 sm:gap-x-6">
					<span
						class="flex size-10 flex-none items-center justify-center rounded-full sm:size-14 {wan.up
							? 'bg-success/15 text-success'
							: 'bg-error/15 text-error'}"
					>
						{#if wan.up}<CircleCheck size={28} aria-hidden="true" />{:else}<CircleAlert
								size={28}
								aria-hidden="true"
							/>{/if}
					</span>
					<div class="min-w-0 flex-1 wrap-anywhere sm:min-w-56">
						<h2 class="text-lg font-medium sm:text-2xl">
							{wan.up ? t('overview.internet_up') : t('overview.internet_down')}
						</h2>
						<p class="text-base-content/70 text-sm">
							{wan.up
								? [
										t('overview.internet_via', connection),
										wanAddr ? `${t('overview.internet_addr')} ${wanAddr}` : '',
										wan.uptime
											? t('overview.internet_online', {
													duration: formatDuration(wan.uptime),
												})
											: '',
									]
										.filter(Boolean)
										.join(' · ')
								: t('overview.internet_off', connection)}
						</p>
					</div>
					{#if wan.up}
						<dl class="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto sm:gap-8">
							{@render rate(t('overview.download'), wanRate?.rx)}
							{@render rate(t('overview.upload'), wanRate?.tx)}
						</dl>
					{/if}
				</div>
			</Section>
		{/if}

		<div class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
			<StatTile
				label={t('overview.devices')}
				value={String(devices)}
				caption={t('overview.devices_caption')}
			/>
			<StatTile
				label={t('overview.cpu')}
				value={cpu === null ? '—' : formatPercent(cpu)}
				bar={cpu}
				testid="overview-cpu"
			/>
			{#if memory}
				<StatTile
					label={t('overview.memory')}
					value={formatPercent(pct(memory.total - memory.available, memory.total))}
					bar={pct(memory.total - memory.available, memory.total)}
					caption="{formatBytes(memory.total - memory.available)} / {formatBytes(
						memory.total,
					)}"
					testid="overview-memory"
				/>
			{/if}
			<StatTile
				label={t('overview.uptime')}
				value={formatDuration(uptime)}
				caption={board?.release.description}
			/>
		</div>

		<div class="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
			<Section title={t('overview.system')} testid="overview-system">
				{#if errors.board}<Alert kind="error">{errors.board}</Alert>{/if}
				<dl>
					<Stat
						label={t('overview.hostname')}
						value={board?.hostname}
						testid="overview-hostname"
					/>
					<Stat
						label={t('overview.model')}
						value={board?.model}
						testid="overview-model"
					/>
					<Stat
						label={t('overview.firmware')}
						value={board?.release.description}
						testid="overview-firmware"
					/>
					<Stat label={t('overview.kernel')} value={board?.kernel} />
					<Stat
						label={t('overview.localtime')}
						value={formatDateTime(localtime)}
						testid="overview-localtime"
					/>
					<Stat
						label={t('overview.uptime')}
						value={formatDuration(uptime)}
						testid="overview-uptime"
					/>
					<Stat
						label={t('overview.load')}
						value={load ? load.map((l) => fixed(l, 2)).join(' · ') : null}
						testid="overview-load"
					/>
				</dl>
			</Section>

			<Section title={t('overview.resources')} testid="overview-resources">
				<dl>
					{#if info?.root}
						<Meter
							label={t('overview.storage_root')}
							value={pct(info.root.used, info.root.total)}
							text="{formatBytes(info.root.used * 1024)} / {formatBytes(
								info.root.total * 1024,
							)}"
							tone="accent"
						/>
					{/if}
					{#if info?.tmp}
						<Meter
							label={t('overview.storage_tmp')}
							value={pct(info.tmp.used, info.tmp.total)}
							text="{formatBytes(info.tmp.used * 1024)} / {formatBytes(
								info.tmp.total * 1024,
							)}"
							tone="neutral"
						/>
					{/if}
					{#if memory}
						<Stat
							label={t('overview.memory_cached')}
							value="{formatBytes(memory.cached)} · {formatBytes(memory.buffers)}"
						/>
					{/if}
					{#if stats}
						<Stat
							label={t('overview.connections')}
							value="{stats.conntrack.count} / {stats.conntrack.max}"
							testid="overview-conntrack"
						/>
					{/if}
				</dl>
			</Section>

			<Section title={t('overview.wireless')} testid="overview-wireless">
				{#if errors.wireless}
					<Alert kind="error">{errors.wireless}</Alert>
				{:else if !wifi.length && !idle.length}
					<p class="text-base-content/70 text-sm">{t('overview.no_wireless')}</p>
				{:else}
					<ul class="flex flex-col gap-2 text-sm">
						{#each wifi as w (w.radio + w.ifname)}
							<li class="flex items-start justify-between gap-2">
								<span class="min-w-0 pt-1 wrap-anywhere">{w.ssid || w.ifname}</span>
								<span class="shrink-0"
									><Badge kind={w.up ? 'success' : 'neutral'}
										>{w.radio} · {t(`wireless.modes.${w.mode || 'ap'}`)}</Badge
									></span
								>
							</li>
						{/each}
						{#each idle as r (r.radio)}
							<li
								class="flex items-start justify-between gap-2"
								data-testid="overview-radio-idle"
							>
								<a class="link min-w-0 pt-1" href="#/network/wireless"
									>{r.band
										? `${r.radio} · ${t(`wireless.bands.${r.band}`)}`
										: r.radio}</a
								>
								<Badge
									>{t(
										r.disabled
											? 'overview.radio_disabled'
											: 'overview.radio_no_networks',
									)}</Badge
								>
							</li>
						{/each}
					</ul>
				{/if}
			</Section>
		</div>

		<Section title={t('overview.interfaces')}>
			{#if errors.interfaces}<Alert kind="error">{errors.interfaces}</Alert>{/if}
			<DataTable
				testid="overview-interfaces"
				caption={t('overview.interfaces')}
				rows={ifaceRows}
				rowKey={(r) => r.name}
				columns={[
					{ key: 'name', label: t('overview.col.interface'), sortable: true },
					{ key: 'proto', label: t('overview.col.protocol') },
					{ key: 'up', label: t('overview.col.status') },
					{ key: 'addrs', label: t('overview.col.addresses') },
					{ key: 'rx', label: t('overview.col.rx'), align: 'right' },
					{ key: 'tx', label: t('overview.col.tx'), align: 'right' },
					{ key: 'uptime', label: t('overview.col.uptime'), align: 'right' },
				]}
			>
				{#snippet cell(row, col)}
					{#if col.key === 'up'}
						<Badge kind={row.up ? 'success' : 'error'}
							>{row.up ? t('overview.up') : t('overview.down')}</Badge
						>
					{:else if col.key === 'rx' || col.key === 'tx'}
						{formatRate(row[col.key])}
					{:else if col.key === 'uptime'}
						{row.up ? formatDuration(row.uptime) : '—'}
					{:else if col.key === 'addrs'}
						<div class="font-mono text-xs">
							{#each row.addrs as address (address)}<div>
									{address}
								</div>{:else}—{/each}
						</div>
					{:else if col.key === 'name'}
						<div>{row.name}</div>
						<div class="text-xs text-base-content/70">{row.device}</div>
					{:else}
						{row[col.key as 'proto']}
					{/if}
				{/snippet}
			</DataTable>
		</Section>

		<Section title={t('overview.leases')}>
			{#if errors.leases}<Alert kind="error">{errors.leases}</Alert>{/if}
			<DataTable
				testid="overview-leases"
				caption={t('overview.leases')}
				rows={leaseRows}
				rowKey={(r) => r.address}
				empty={t('overview.no_leases')}
				filter={leaseRows.length > 10}
				columns={[
					{ key: 'hostname', label: t('overview.col.hostname'), sortable: true },
					{ key: 'address', label: t('overview.col.address'), sortable: true },
					{ key: 'id', label: t('overview.col.mac') },
					{
						key: 'expires',
						label: t('overview.col.expires'),
						align: 'right',
						sortable: true,
					},
				]}
			>
				{#snippet cell(row, col)}
					{#if col.key === 'expires'}
						{row.expires < 0 ? t('overview.infinite') : formatDuration(row.expires)}
					{:else if col.key === 'address' || col.key === 'id'}
						<span class="font-mono text-xs">{row[col.key]}</span>
					{:else}
						{row.hostname || '—'}
					{/if}
				{/snippet}
			</DataTable>
		</Section>
	{/if}
</Page>
