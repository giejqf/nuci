<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Network → SQM QoS: sqm-scripts queues (uci sqm) against bufferbloat, with
	the active shapers per interface. Changes are staged in the host.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		DataTable,
		Fields,
		formatBytes,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { sqmApi, type Qdisc, type SqmStatus } from './api';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	const SCRIPTS = [
		'piece_of_cake.qos',
		'layer_cake.qos',
		'simple.qos',
		'simplest.qos',
		'simplest_tbf.qos',
	];
	/** Root qdiscs the scripts install; anything else is the kernel's default queue. */
	const SHAPERS = ['cake', 'cake_mq', 'htb', 'tbf'];

	const api = $derived(sqmApi(host));
	const writable = $derived(host.uci.canWrite('sqm'));
	let status = $state<SqmStatus | null>(null);
	let devices = $state<string[]>([]);
	let error = $state('');

	const shapers = $derived(
		Object.entries(status ?? {}).map(([name, s]) => ({
			name,
			egress: shaper(s.egress),
			ingress: shaper(s.ingress),
		})),
	);
	/** Name of the device behind the wan interface, for a new queue. */
	const wan = $derived.by(() => {
		if (!uci.isLoaded('network')) return '';
		const device = String(uci.get('network', 'wan', 'device') ?? '');
		return uci.get('network', 'wan', 'proto') === 'pppoe' ? 'pppoe-wan' : device;
	});

	const shaper = (list: Qdisc[]) => list.find((q) => SHAPERS.includes(q.kind));

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error)?.message ?? e);
		}
	}

	/** tc prints "85Mbit". */
	const rate = (v?: string) => v?.replace(/^([0-9.]+)([KMGT]?)bit$/, '$1 $2bit/s') ?? '';

	onMount(() => {
		host.uci.load('sqm', 'network').catch((e) => (error = String((e as Error)?.message ?? e)));
		host.call<Record<string, unknown>>('network.device', 'status')
			.then(
				(d) =>
					(devices = Object.keys(d)
						.filter((n) => n !== 'lo' && !n.startsWith('ifb'))
						.sort()),
			)
			.catch((e) => (error = String((e as Error)?.message ?? e)));
		return poll(refresh, 5000);
	});
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('sqm.queues')} description={t('sqm.help')}>
	{#if uci.isLoaded('sqm')}
		<SectionList
			config="sqm"
			type="queue"
			testid="sqm-queues"
			addLabel={t('sqm.add')}
			editTitle={t('sqm.queue')}
			empty={t('sqm.no_queues')}
			defaults={{
				enabled: '1',
				interface: wan || (devices[0] ?? 'eth1'),
				download: '85000',
				upload: '10000',
				qdisc: 'cake',
				script: 'piece_of_cake.qos',
				linklayer: 'none',
			}}
			columns={[
				{ option: 'interface', label: t('sqm.interface'), mono: true },
				{
					option: 'enabled',
					label: t('sqm.shaping'),
					format: (v) => t(v === '1' ? 'sqm.on' : 'sqm.off'),
				},
				{ option: 'download', label: t('sqm.download') },
				{ option: 'upload', label: t('sqm.upload') },
				{ option: 'script', label: t('sqm.script'), mono: true },
			]}
		>
			{#snippet editor(s)}
				<Fields>
					<Toggle
						label={t('sqm.enabled')}
						uci="sqm.{s}.enabled"
						default={false}
						testid="sqm-enabled"
					/>
					<Select
						label={t('sqm.interface')}
						uci="sqm.{s}.interface"
						options={devices.map((d) => ({ value: d, label: d }))}
						description={t('sqm.interface_help')}
						testid="sqm-interface"
					/>
					<TextField
						label={t('sqm.download')}
						uci="sqm.{s}.download"
						validate={validators.integer(0, 100_000_000)}
						description={t('sqm.speed_help')}
						testid="sqm-download"
					/>
					<TextField
						label={t('sqm.upload')}
						uci="sqm.{s}.upload"
						validate={validators.integer(0, 100_000_000)}
						testid="sqm-upload"
					/>
					<Select
						label={t('sqm.script')}
						uci="sqm.{s}.script"
						options={SCRIPTS.map((x) => ({ value: x, label: x }))}
						description={t('sqm.script_help')}
						testid="sqm-script"
					/>
					<Select
						label={t('sqm.qdisc')}
						uci="sqm.{s}.qdisc"
						default="fq_codel"
						options={['cake', 'fq_codel'].map((x) => ({ value: x, label: x }))}
						description={t('sqm.qdisc_help')}
					/>
					<Select
						label={t('sqm.linklayer')}
						uci="sqm.{s}.linklayer"
						default="none"
						options={[
							{ value: 'none', label: t('sqm.linklayer_none') },
							{ value: 'ethernet', label: 'Ethernet / VDSL' },
							{ value: 'atm', label: 'ATM (ADSL)' },
						]}
					/>
					<TextField
						label={t('sqm.overhead')}
						uci="sqm.{s}.overhead"
						validate={validators.integer(-64, 256)}
						placeholder="0"
					/>
					<Toggle
						label={t('sqm.use_mq')}
						uci="sqm.{s}.use_mq"
						default={false}
						description={t('sqm.use_mq_help')}
						testid="sqm-use-mq"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if status}
	<Section title={t('sqm.status')} description={t('sqm.status_help')}>
		<DataTable
			testid="sqm-status"
			rows={shapers}
			rowKey={(r) => r.name}
			rowTestid={(r) => `sqm-status-${r.name}`}
			empty={t('sqm.no_queues')}
			columns={[
				{ key: 'name', label: t('sqm.interface'), mono: true },
				{ key: 'ingress', label: t('sqm.ingress') },
				{ key: 'egress', label: t('sqm.egress') },
			]}
		>
			{#snippet cell(row, column)}
				{#if column.key === 'name'}{row.name}
				{:else}
					{@const q = row[column.key as 'ingress' | 'egress']}
					{#if q}
						<div>{q.kind} {rate(q.bandwidth)}</div>
						<div class="text-base-content/70 text-xs">
							{t('sqm.counters', {
								sent: formatBytes(q.sent_bytes ?? 0),
								dropped: (q.dropped ?? 0).toLocaleString(host.locale),
							})}
						</div>
					{:else}<span class="text-base-content/70">{t('sqm.inactive')}</span>{/if}
				{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}
