<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What the daemons know about the mesh right now (jsoninfo plugin). -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, Badge, DataTable, formatAddress, Loading, Section } from '@nuci/ui';
	import type { Info, Snapshot } from './api';
	import { decimals, etxKind, formatEtx, usable } from './validate';

	let { info }: { info: Info | null } = $props();

	const live = $derived(!!info && (info.v4 !== null || info.v6 !== null));

	/** The rows of one table from both daemons, each with its IP version. */
	function rows<Row extends object>(pick: (s: Snapshot) => Row[]): (Row & { ip: string })[] {
		return [
			...(info?.v4 ? pick(info.v4).map((r) => ({ ...r, ip: 'IPv4' })) : []),
			...(info?.v6 ? pick(info.v6).map((r) => ({ ...r, ip: 'IPv6' })) : []),
		];
	}

	/** A single host's address without its /32 or /128. */
	const hostOf = (destination: string) => destination.replace(/\/(32|128)$/, '');
	const network = (destination: string) => {
		const [address = '', prefix] = hostOf(destination).split('/');
		return formatAddress(address) + (prefix ? `/${prefix}` : '');
	};
	const name = (address: string) => info?.hosts[address] ?? '';
	const search = (address: string) => `${formatAddress(address)} ${name(address)}`;
	const quality = (r: { lq: number | null; nlq: number | null }) =>
		`${decimals(r.lq)} / ${decimals(r.nlq)}`;
	/** Unusable links sort last. */
	const cost = (etx: number | null) => (usable(etx) ? etx : Infinity);

	const ip = $derived({ key: 'ip', label: t('olsr.col_ip'), sortable: true });
	const lq = $derived({ key: 'lq', label: t('olsr.col_lq'), align: 'right' as const });
</script>

{#snippet node(address: string)}
	{@render two(formatAddress(address) || '—', name(address))}
{/snippet}

{#snippet two(main: string, below: string)}
	<div>
		<span class="font-mono">{main}</span>
		{#if below}<span class="text-base-content/70 block text-xs">{below}</span>{/if}
	</div>
{/snippet}

{#if !info}
	<Loading />
{:else if !live}
	<Alert testid="olsr-no-data">{t('olsr.no_data')}</Alert>
{:else}
	{#if info.v4?.truncated || info.v6?.truncated}
		<Alert kind="warning">{t('olsr.truncated')}</Alert>
	{/if}
	<Section title={t('olsr.neighbours')} description={t('olsr.neighbours_help')}>
		<DataTable
			testid="olsr-live-links"
			rows={rows((s) => s.links)}
			rowKey={(r) => `${r.local} ${r.remote}`}
			columns={[
				ip,
				{
					key: 'remote',
					label: t('olsr.col_neighbour'),
					sortable: true,
					value: (r) => search(r.remote),
				},
				{ key: 'local', label: t('olsr.col_local'), value: (r) => search(r.local) },
				lq,
				{
					key: 'etx',
					label: t('olsr.col_etx'),
					align: 'right',
					sortable: true,
					value: (r) => cost(r.etx),
				},
			]}
			empty={t('olsr.no_neighbours')}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'remote'}{@render node(r.remote)}
				{:else if c.key === 'local'}{@render node(r.local)}
				{:else if c.key === 'lq'}{quality(r)}
				{:else if c.key === 'etx'}<Badge kind={etxKind(r.etx)}>{formatEtx(r.etx)}</Badge>
				{:else}{r.ip}{/if}
			{/snippet}
		</DataTable>
	</Section>
	<Section title={t('olsr.active_interfaces')}>
		<DataTable
			testid="olsr-live-ifaces"
			rows={rows((s) => s.interfaces)}
			rowKey={(r) => `${r.ip} ${r.name}`}
			columns={[
				ip,
				{ key: 'name', label: t('olsr.col_interface'), sortable: true, mono: true },
				{ key: 'up', label: t('olsr.col_state') },
				{ key: 'address', label: t('olsr.col_address') },
				{ key: 'mode', label: t('olsr.col_mode') },
				{ key: 'mtu', label: t('olsr.col_mtu'), align: 'right' },
			]}
			empty={t('olsr.no_interfaces')}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'name'}{r.name}
				{:else if c.key === 'up'}
					<Badge kind={r.up ? 'success' : 'neutral'}
						>{t(r.up ? 'olsr.up' : 'olsr.down')}</Badge
					>
				{:else if c.key === 'address'}{@render two(
						formatAddress(r.address) || '—',
						r.ip === 'IPv4' ? r.netmask : '',
					)}
				{:else if c.key === 'mode'}{r.mode || '—'}
				{:else if c.key === 'mtu'}{r.mtu ?? '—'}
				{:else}{r.ip}{/if}
			{/snippet}
		</DataTable>
	</Section>
	<Section title={t('olsr.routes')}>
		<DataTable
			testid="olsr-live-routes"
			filter
			rows={rows((s) => s.routes)}
			rowKey={(r) => `${r.ip} ${r.destination} ${r.gateway} ${r.interface}`}
			columns={[
				ip,
				{
					key: 'destination',
					label: t('olsr.col_destination'),
					sortable: true,
					value: (r) => search(hostOf(r.destination)),
				},
				{
					key: 'gateway',
					label: t('olsr.col_gateway'),
					sortable: true,
					value: (r) => search(r.gateway),
				},
				{ key: 'interface', label: t('olsr.col_interface'), sortable: true, mono: true },
				{
					key: 'hops',
					label: t('olsr.col_hops'),
					align: 'right',
					sortable: true,
					value: (r) => r.hops ?? '',
				},
				{
					key: 'etx',
					label: t('olsr.col_etx'),
					align: 'right',
					sortable: true,
					value: (r) => cost(r.etx),
				},
			]}
			empty={t('olsr.no_routes')}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'destination'}{@render two(
						network(r.destination),
						name(hostOf(r.destination)),
					)}
				{:else if c.key === 'gateway'}{@render node(r.gateway)}
				{:else if c.key === 'interface'}{r.interface}
				{:else if c.key === 'hops'}{r.hops ?? '—'}
				{:else if c.key === 'etx'}{formatEtx(r.etx)}
				{:else}{r.ip}{/if}
			{/snippet}
		</DataTable>
	</Section>
	<Section title={t('olsr.hna')} description={t('olsr.hna_live_help')}>
		<DataTable
			testid="olsr-live-hna"
			rows={rows((s) => s.hna)}
			rowKey={(r) => `${r.ip} ${r.destination} ${r.gateway}`}
			columns={[
				ip,
				{ key: 'destination', label: t('olsr.col_network'), sortable: true, mono: true },
				{
					key: 'gateway',
					label: t('olsr.col_announced_by'),
					sortable: true,
					value: (r) => search(r.gateway),
				},
			]}
			empty={t('olsr.no_hna')}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'destination'}{network(r.destination)}
				{:else if c.key === 'gateway'}{@render node(r.gateway)}
				{:else}{r.ip}{/if}
			{/snippet}
		</DataTable>
	</Section>
	<Section title={t('olsr.topology')} description={t('olsr.topology_help')}>
		<DataTable
			testid="olsr-live-topology"
			filter
			rows={rows((s) => s.topology)}
			rowKey={(r) => `${r.last_hop} ${r.destination}`}
			columns={[
				ip,
				{
					key: 'last_hop',
					label: t('olsr.col_from'),
					sortable: true,
					value: (r) => search(r.last_hop),
				},
				{
					key: 'destination',
					label: t('olsr.col_to'),
					sortable: true,
					value: (r) => search(r.destination),
				},
				lq,
				{
					key: 'etx',
					label: t('olsr.col_etx'),
					align: 'right',
					sortable: true,
					value: (r) => cost(r.etx),
				},
			]}
			empty={t('olsr.no_topology')}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'last_hop'}{@render node(r.last_hop)}
				{:else if c.key === 'destination'}{@render node(r.destination)}
				{:else if c.key === 'lq'}{quality(r)}
				{:else if c.key === 'etx'}<Badge kind={etxKind(r.etx)}>{formatEtx(r.etx)}</Badge>
				{:else}{r.ip}{/if}
			{/snippet}
		</DataTable>
	</Section>
	<Section title={t('olsr.mid')} description={t('olsr.mid_help')}>
		<DataTable
			testid="olsr-live-mid"
			rows={rows((s) => s.mid)}
			rowKey={(r) => r.address}
			columns={[
				ip,
				{
					key: 'address',
					label: t('olsr.col_main_address'),
					sortable: true,
					value: (r) => search(r.address),
				},
				{
					key: 'aliases',
					label: t('olsr.col_aliases'),
					value: (r) => r.aliases.map(formatAddress).join(' '),
				},
			]}
			empty={t('olsr.no_mid')}
		>
			{#snippet cell(r, c)}
				{#if c.key === 'address'}{@render node(r.address)}
				{:else if c.key === 'aliases'}
					<div class="font-mono">
						{#each r.aliases as alias (alias)}<div>
								{formatAddress(alias)}
							</div>{:else}—{/each}
					</div>
				{:else}{r.ip}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}
