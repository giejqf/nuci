<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → BCP38: refuses addresses that cannot belong on an upstream link (uci bcp38). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		Button,
		DataTable,
		DynamicList,
		Fields,
		formatBytes,
		getNuciContext,
		Loading,
		Output,
		poll,
		Section,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { bcp38Api, type Action, type Status } from './api';
	import { entry, tooMany, withoutCovered } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(bcp38Api(host));

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);

	const LISTS = ['match', 'nomatch'] as const;
	const COUNTERS = ['outgoing', 'incoming', 'dhcp'] as const;

	const writable = $derived(host.uci.canWrite('bcp38'));
	const canControl = $derived(host.hasAccess('nuci-app-bcp38', 'write'));
	/** bcp38 reads its first section only. */
	const id = $derived(uci.sections('bcp38', 'bcp38')[0]?.['.name']);
	const values = (list: string) => asList(id ? uci.get('bcp38', id, list) : undefined);
	const overlapping = $derived(
		LISTS.filter((list) => withoutCovered(values(list)).length < values(list).length),
	);
	const devices = $derived(
		(status?.devices_available ?? [])
			.filter((d) => d !== 'lo')
			.map((d) => ({ value: d, label: d })),
	);
	const active = $derived(
		status
			? [
					...status.match.map((network) => ({ network, blocked: true })),
					...status.nomatch.map((network) => ({ network, blocked: false })),
				]
			: [],
	);

	const message = (e: unknown) => String((e as Error).message ?? e);
	const number = (v: number) => new Intl.NumberFormat(host.locale).format(v);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('bcp38').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	/** There is no daemon: starting means building the rules again. */
	const control = (action: ServiceAction) => run(action === 'stop' ? 'stop' : 'reload');

	function removeCovered() {
		if (id)
			for (const list of overlapping)
				uci.set('bcp38', id, list, withoutCovered(values(list)));
	}

	const create = () =>
		uci.add('bcp38', 'bcp38', undefined, { enabled: '0', detect_upstream: '1' });
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('bcp38.filter')} description={t('bcp38.help')}>
	{#if status}
		<ServiceControls
			testid="bc"
			running={status.active}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			blocked={!status.configured || !status.config_valid}
			rc={status.job.rc}
			onaction={control}
		>
			{#snippet badges()}
				{#each status?.devices ?? [] as device (device)}<Badge mono>{device}</Badge>{/each}
			{/snippet}
		</ServiceControls>
		{#if !status.config_valid}
			<Alert kind="warning" testid="bc-invalid">{t('bcp38.invalid_config')}</Alert>
		{:else if !status.configured}
			<Alert testid="bc-off">{t('bcp38.not_configured')}</Alert>
		{/if}
		{#if !status.boot}
			<Alert kind="warning" testid="bc-no-trigger">
				{t('bcp38.no_trigger')}
				{#snippet actions()}
					{#if canControl}
						<Button
							size="xs"
							disabled={busy || uci.busy || status?.job.running}
							onclick={() => run('enable')}
							testid="bc-enable">{t('bcp38.follow')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{/if}
		{#if status.sections > 1}<Alert testid="bc-sections">{t('bcp38.first_only')}</Alert>{/if}
		{#if status.job.log && !status.job.running}
			<Output text={status.job.log} label={t('bcp38.output')} testid="bc-job-log" />
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('bcp38')}
	<Section title={t('bcp38.settings')} testid="bc-config">
		{#if id}
			{#if overlapping.length}
				<Alert kind="warning" testid="bc-overlap">
					{t('bcp38.overlap')}
					{#snippet actions()}
						{#if writable}
							<Button size="xs" onclick={removeCovered} testid="bc-merge"
								>{t('bcp38.merge')}</Button
							>
						{/if}
					{/snippet}
				</Alert>
			{/if}
			{#if LISTS.some((list) => tooMany(values(list)))}
				<Alert kind="error" testid="bc-too-many">{t('bcp38.too_many')}</Alert>
			{/if}
			<Fields>
				<Toggle
					label={t('bcp38.enabled')}
					uci="bcp38.{id}.enabled"
					description={t('bcp38.enabled_help')}
					testid="bc-enabled"
				/>
				<Toggle
					label={t('bcp38.detect_upstream')}
					uci="bcp38.{id}.detect_upstream"
					description={t('bcp38.detect_help')}
					testid="bc-detect"
				/>
				<Select
					label={t('bcp38.device')}
					uci="bcp38.{id}.interface"
					options={devices}
					placeholder={t('bcp38.choose_device')}
					description={t('bcp38.device_help')}
					testid="bc-device"
				/>
				<TextField
					label={t('bcp38.priority')}
					uci="bcp38.{id}.priority"
					placeholder="2"
					description={t('bcp38.priority_help')}
					validate={validators.integer(-2147483648, 2147483647)}
					testid="bc-priority"
				/>
				<DynamicList
					label={t('bcp38.match')}
					uci="bcp38.{id}.match"
					placeholder="192.0.2.0/24"
					description={t('bcp38.match_help')}
					validate={entry}
					testid="bc-match"
				/>
				<DynamicList
					label={t('bcp38.nomatch')}
					uci="bcp38.{id}.nomatch"
					placeholder="192.168.100.0/24"
					description={t('bcp38.nomatch_help')}
					validate={entry}
					testid="bc-nomatch"
				/>
			</Fields>
		{:else}
			<Alert kind="warning">
				{t('bcp38.no_section')}
				{#snippet actions()}
					{#if writable}
						<Button size="xs" onclick={create} testid="bc-create"
							>{t('bcp38.create')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{/if}
	</Section>
{/if}

{#if status?.active}
	{@const counters = status.counters}
	<Section title={t('bcp38.counters')} description={t('bcp38.counter_help')}>
		<DataTable
			testid="bc-counters"
			rows={COUNTERS.map((rule) => ({ rule, ...counters[rule] }))}
			rowKey={(r) => r.rule}
			rowTestid={(r) => `bc-counter-${r.rule}`}
			columns={[
				{ key: 'rule', label: t('bcp38.rule'), value: (r) => t(`bcp38.${r.rule}`) },
				{
					key: 'packets',
					label: t('bcp38.packets'),
					align: 'right',
					value: (r) => number(r.packets),
				},
				{
					key: 'bytes',
					label: t('bcp38.bytes'),
					align: 'right',
					value: (r) => formatBytes(r.bytes),
				},
			]}
		/>
	</Section>

	<Section title={t('bcp38.runtime')} description={t('bcp38.runtime_help')}>
		{#if status.truncated}<Alert>{t('bcp38.truncated')}</Alert>{/if}
		<DataTable
			testid="bc-runtime"
			rows={active}
			rowKey={(r) => `${r.blocked} ${r.network}`}
			rowTestid={(r) => `bc-runtime-${r.blocked ? 'match' : 'nomatch'}`}
			columns={[
				{ key: 'network', label: t('bcp38.network'), mono: true },
				{ key: 'blocked', label: t('bcp38.effect') },
			]}
		>
			{#snippet cell(row, column)}
				{#if column.key === 'blocked'}
					<Badge kind={row.blocked ? 'error' : 'success'}
						>{t(row.blocked ? 'bcp38.blocked' : 'bcp38.allowed')}</Badge
					>
				{:else}{row.network}{/if}
			{/snippet}
		</DataTable>
	</Section>
{/if}
