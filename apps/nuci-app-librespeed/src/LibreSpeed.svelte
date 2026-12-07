<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Section,
		TextField,
		Select,
		Toggle,
		Modal,
		Tabs,
		DataTable,
		LineChart,
		getNuciContext,
		poll,
	} from '@nuci/ui';
	import {
		librespeedApi,
		metrics,
		type Status,
		type Entry,
		type Config,
		type History,
		type Metric,
	} from './api';
	import {
		fields,
		fieldId,
		validate,
		statistics,
		comparison,
		entryTime,
		filterHistory,
		safeShare,
	} from './model';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(librespeedApi(host)),
		writable = $derived(host.uci.canWrite('librespeed')),
		canRun = $derived(host.hasAccess('nuci-app-librespeed', 'write'));
	let st = $state<Status | null>(null),
		result = $state<Entry>({}),
		config = $state<Config | null>(null),
		history = $state<History>({ resolution: 'raw', entries: [] }),
		previous = $state<History>({ resolution: 'raw', entries: [] }),
		error = $state(''),
		busy = $state(false),
		fetching = $state(false),
		active = $state('test'),
		range = $state('86400'),
		server = $state(''),
		iface = $state(''),
		page = $state(0),
		open = $state(false),
		values = $state<Record<string, string>>({}),
		dialogError = $state(''),
		interfaces = $state<string[]>([]),
		visible = $state<Metric[]>([...metrics]);
	const n = (value: number, digits = 1) =>
			new Intl.NumberFormat(host.locale, { maximumFractionDigits: digits }).format(value),
		date = (epoch: number) =>
			new Intl.DateTimeFormat(host.locale, {
				dateStyle: 'medium',
				timeStyle: 'short',
			}).format(new Date(epoch * 1000)),
		unit = (metric: Metric) => (metric.endsWith('_mbps') ? 'Mbps' : 'ms');
	const rows = $derived(filterHistory(history.entries, server, iface)),
		prior = $derived(filterHistory(previous.entries, server, iface)),
		pages = $derived(Math.max(1, Math.ceil(rows.length / 50))),
		currentPage = $derived(Math.min(page, pages - 1)),
		tableRows = $derived(
			rows
				.map((r, i) => ({ ...r, id: i }))
				.reverse()
				.slice(currentPage * 50, currentPage * 50 + 50),
		),
		working = $derived(busy || uci.busy),
		servers = $derived(
			[
				...new Set(history.entries.flatMap((r) => (r.server?.name ? [r.server.name] : []))),
			].sort(),
		),
		ifaces = $derived(
			[...new Set(history.entries.flatMap((r) => (r.interface ? [r.interface] : [])))].sort(),
		),
		windowMs = $derived(
			rows.length > 1
				? Math.max(1000, (entryTime(rows.at(-1)!) - entryTime(rows[0]!)) * 1000)
				: 86400000,
		);
	const columns = $derived([
		{
			key: 'epoch',
			label: t('lspeed.time'),
			sortable: true,
			value: (r: Entry) => entryTime(r),
		},
		{
			key: 'server',
			label: t('lspeed.server'),
			sortable: true,
			value: (r: Entry) => r.server?.name ?? '',
		},
		{ key: 'interface', label: t('lspeed.interface'), sortable: true },
		...metrics.map((metric) => ({
			key: metric,
			label: t(`lspeed.${metric}`) + ' [' + unit(metric) + ']',
			sortable: true,
			align: 'right' as const,
		})),
	]);
	function series(group: Metric[]) {
		return group
			.filter((m) => visible.includes(m))
			.map((m) => ({
				id: m,
				label: t(`lspeed.${m}`),
				slot: (metrics.indexOf(m) + 1) as 1 | 2 | 3 | 4,
				values: rows.map((r) =>
					typeof r[m] === 'number' && Number.isFinite(r[m]) ? r[m]! : null,
				),
			}));
	}
	let historyRequest = 0;
	async function loadHistory() {
		const request = ++historyRequest;
		fetching = true;
		try {
			const seconds = Number(range),
				now = Math.floor(Date.now() / 1000);
			const pair = await Promise.all([
				api.history(seconds ? now - seconds : 0),
				seconds
					? api.history(now - 2 * seconds, now - seconds)
					: Promise.resolve({ resolution: 'raw' as const, entries: [] }),
			]);
			if (request !== historyRequest) return;
			[history, previous] = pair;
			page = 0;
		} catch (e) {
			if (request === historyRequest) error = String(e);
		} finally {
			if (request === historyRequest) fetching = false;
		}
	}
	async function refresh() {
		try {
			const latest = await api.status();
			if (!config || (!latest.running && latest.last_finished !== st?.last_finished)) {
				[config, result] = await Promise.all([api.config(), api.result()]);
				await loadHistory();
			}
			st = latest;
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('librespeed').catch((e) => (error = String(e)));
		void api
			.interfaces()
			.then((v) => (interfaces = v.interface.map((i) => i.interface)))
			.catch(() => {});
		return poll(refresh, 2000);
	});
	async function run(action: 'start' | 'stop') {
		busy = true;
		error = '';
		try {
			const reply = await api[action]();
			if (reply.error) throw new Error(reply.error);
			await refresh();
		} catch (e) {
			error = t('lspeed.action_failed', { message: String(e) });
		} finally {
			busy = false;
		}
	}
	function edit() {
		values = Object.fromEntries(
			fields.map((f) => [
				fieldId(f),
				String(uci.get('librespeed', f.section, f.key) ?? f.fallback),
			]),
		);
		dialogError = '';
		open = true;
	}
	function done() {
		if (!writable) return;
		const invalid = validate(values);
		if (invalid) {
			dialogError = t('lspeed.invalid', { field: t(`lspeed.field_${invalid}`) });
			return;
		}
		for (const section of ['main', 'schedule', 'history'])
			if (!uci.getSection('librespeed', section))
				uci.add('librespeed', 'librespeed', section, {});
		for (const field of fields) {
			const value = values[fieldId(field)] || null;
			if (uci.get('librespeed', field.section, field.key) !== value)
				uci.set('librespeed', field.section, field.key, value);
		}
		open = false;
	}
	function pick(metric: Metric, checked: boolean) {
		visible = checked ? [...visible, metric] : visible.filter((m) => m !== metric);
	}
</script>

<Section title={t('lspeed.nav')} description={t('lspeed.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('lspeed.read_only')}</p>{/if}
	{#if st}<p data-testid="lspeed-ready">
			{t(st.running ? 'lspeed.running' : 'lspeed.idle')}
		</p>{/if}
</Section>
<Tabs
	bind:active
	tabs={['test', 'history', 'settings'].map((id) => ({ id, label: t(`lspeed.tab_${id}`) }))}
>
	{#snippet children(tab)}
		{#if tab === 'test'}
			<Section title={t('lspeed.measurement')} description={t('lspeed.saturates')}>
				<div class="flex flex-wrap gap-2 my-3">
					<button
						type="button"
						class="btn btn-primary"
						disabled={!canRun || working || !!st?.running || !st}
						onclick={() => run('start')}
						data-testid="lspeed-start">{t('lspeed.start')}</button
					><button
						type="button"
						class="btn"
						disabled={!canRun || working || !st?.running || !st?.pid}
						onclick={() => run('stop')}
						data-testid="lspeed-stop">{t('lspeed.stop')}</button
					>
				</div>
				{#if st?.running}<p role="status" aria-live="polite" data-testid="lspeed-progress">
						{t(
							['download', 'upload', 'ping'].includes(st.phase ?? '')
								? 'lspeed.phase_' + st.phase
								: 'lspeed.preparing',
						)} · {t('lspeed.elapsed', { seconds: n(st.elapsed ?? 0, 0) })}{st.mbps !=
						null
							? ` · ${n(st.mbps)} Mbps`
							: ''}
					</p>
					{#if st.progress != null}<progress
							class="progress progress-primary"
							aria-label={t('lspeed.progress')}
							value={st.progress}
							max="100"
						></progress>{/if}
					<p class="text-sm">{t('lspeed.live_hint')}</p>{/if}
				{#if st?.last_error}<p
						role="alert"
						class="text-error"
						data-testid="lspeed-native-error"
					>
						{st.last_error}
					</p>{/if}
				{#if result.finished}<p>{t('lspeed.completed', { date: date(result.finished) })}</p>
					<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 my-3">
						{#each metrics as metric (metric)}<div class="stat bg-base-200 rounded-box">
								<div class="stat-title">{t(`lspeed.${metric}`)}</div>
								<div
									class="stat-value text-xl"
									data-testid={`lspeed-result-${metric}`}
								>
									{result[metric] != null ? n(result[metric]!) : '—'}
									<span class="text-sm">{unit(metric)}</span>
								</div>
							</div>{/each}
					</div>
					<p>
						{t('lspeed.result_details', {
							server: result.server?.name || t('lspeed.unknown'),
							interface: result.interface || t('lspeed.unknown'),
							protocol: result.proto ?? t('lspeed.unknown'),
							family: result.family ?? t('lspeed.unknown'),
						})}
					</p>
					{#if result.client?.ip}<p>
							{t('lspeed.client', {
								address: result.client.ip,
								organization: result.client.org ?? '',
							})}
						</p>{/if}
					{#if safeShare(result.share)}<a
							class="link"
							href={safeShare(result.share)}
							target="_blank"
							rel="noreferrer">{t('lspeed.view_result')}</a
						>{/if}
				{:else}<p>{t('lspeed.no_result')}</p>{/if}
			</Section>
			{#if config}<Section title={t('lspeed.configuration')}
					><p>
						{t('lspeed.configuration_summary', {
							interface: config.interface,
							server: config.server,
							scheme: config.scheme,
						})}
					</p>
					<p>{t(config.history.enabled ? 'lspeed.history_on' : 'lspeed.history_off')}</p>
					<p data-testid="lspeed-schedule-status">
						{t(config.schedule.enabled ? 'lspeed.schedule_on' : 'lspeed.schedule_off')}
					</p>
					{#if config.schedule.enabled}<p>{config.schedule.cron}</p>
						{#each config.schedule.next_runs as epoch (epoch)}<p>
								{date(epoch)}
							</p>{/each}{/if}</Section
				>{/if}
		{:else if tab === 'history'}
			<Section title={t('lspeed.tab_history')} description={t('lspeed.history_help')}>
				<div class="grid sm:grid-cols-3 gap-3">
					<Select
						label={t('lspeed.range')}
						bind:value={range}
						options={[
							'3600',
							'86400',
							'604800',
							'2592000',
							'7776000',
							'31536000',
							'0',
						].map((value) => ({ value, label: t(`lspeed.range_${value}`) }))}
						onchange={() => {
							server = '';
							iface = '';
							void loadHistory();
						}}
						testid="lspeed-range"
					/><Select
						label={t('lspeed.server')}
						bind:value={server}
						options={[
							{ value: '', label: t('lspeed.all') },
							...servers.map((value) => ({ value, label: value })),
						]}
						onchange={() => (page = 0)}
						testid="lspeed-server-filter"
					/><Select
						label={t('lspeed.interface')}
						bind:value={iface}
						options={[
							{ value: '', label: t('lspeed.all') },
							...ifaces.map((value) => ({ value, label: value })),
						]}
						onchange={() => (page = 0)}
						testid="lspeed-interface-filter"
					/>
				</div>
				<button
					type="button"
					class="btn btn-sm my-3"
					disabled={fetching}
					onclick={loadHistory}
					data-testid="lspeed-history-refresh">{t('lspeed.refresh')}</button
				>
				<p data-testid="lspeed-resolution">
					{t(history.resolution === '1d' ? 'lspeed.daily' : 'lspeed.raw')}
				</p>
				{#if history.entries.length >= 5000}<p>{t('lspeed.limit')}</p>{/if}
				<p>{t('lspeed.entries', { count: n(rows.length, 0) })}</p>
				<div class="flex flex-wrap gap-4 my-3">
					{#each metrics as metric (metric)}<label class="label"
							><input
								type="checkbox"
								class="checkbox checkbox-sm"
								checked={visible.includes(metric)}
								onchange={(e) => pick(metric, e.currentTarget.checked)}
							/>{t(`lspeed.${metric}`)}</label
						>{/each}
				</div>
				{#if rows.length}<LineChart
						title={t('lspeed.speeds')}
						times={rows.map((r) => entryTime(r) * 1000)}
						series={series(['download_mbps', 'upload_mbps'])}
						{windowMs}
						format={(value) => n(value) + ' Mbps'}
						testid="lspeed-speed-chart"
					/><LineChart
						title={t('lspeed.latency')}
						times={rows.map((r) => entryTime(r) * 1000)}
						series={series(['ping_ms', 'jitter_ms'])}
						{windowMs}
						format={(value) => n(value) + ' ms'}
						testid="lspeed-latency-chart"
					/>{/if}
				<div class="overflow-x-auto">
					<table class="table">
						<caption>{t('lspeed.summary')}</caption><thead
							><tr
								>{#each ['metric', 'minimum', 'average', 'maximum', 'comparison'] as key (key)}<th
										scope="col">{t(`lspeed.${key}`)}</th
									>{/each}</tr
							></thead
						><tbody
							>{#each metrics as metric (metric)}{@const stats = statistics(
									rows,
									metric,
								)}{@const change = comparison(
									rows,
									prior,
									metric,
									history.resolution,
									previous.resolution,
								)}<tr
									><th scope="row">{t(`lspeed.${metric}`)} [{unit(metric)}]</th
									><td>{stats ? n(stats.min) : '—'}</td><td
										>{stats ? n(stats.avg) : '—'}</td
									><td>{stats ? n(stats.max) : '—'}</td><td
										>{change != null ? n(change) + '%' : '—'}</td
									></tr
								>{/each}</tbody
						>
					</table>
				</div>
				<DataTable
					{columns}
					rows={tableRows}
					rowKey={(row) => row.id}
					empty={t('lspeed.no_history')}
					testid="lspeed-history-table"
				>
					{#snippet cell(row, column)}{#if column.key === 'epoch'}{date(
								entryTime(row),
							)}{:else if column.key === 'server'}{row.server?.name ??
								'—'}{:else if column.key === 'interface'}{row.interface ??
								'—'}{:else}{row[column.key as Metric] != null
								? n(row[column.key as Metric]!)
								: '—'}{/if}{/snippet}
				</DataTable>
				<div class="flex gap-3 items-center my-3">
					<button
						type="button"
						class="btn btn-sm"
						disabled={currentPage === 0}
						onclick={() => (page = currentPage - 1)}
						data-testid="lspeed-prev">{t('lspeed.previous')}</button
					>
					<p>{t('lspeed.page', { page: n(currentPage + 1, 0), pages: n(pages, 0) })}</p>
					<button
						type="button"
						class="btn btn-sm"
						disabled={currentPage + 1 >= pages}
						onclick={() => (page = currentPage + 1)}
						data-testid="lspeed-next">{t('lspeed.next')}</button
					>
				</div>
			</Section>
		{:else}
			<Section title={t('lspeed.tab_settings')} description={t('lspeed.settings_help')}
				><button
					type="button"
					class="btn btn-sm my-3"
					disabled={working || !uci.isLoaded('librespeed')}
					onclick={edit}
					data-testid="lspeed-edit">{t(writable ? 'lspeed.edit' : 'lspeed.view')}</button
				>{#if config}<p>
						{t(config.schedule.enabled ? 'lspeed.schedule_on' : 'lspeed.schedule_off')}
					</p>
					<p>{config.schedule.cron}</p>
					{#each config.schedule.next_runs as epoch (epoch)}<p>
							{date(epoch)}
						</p>{/each}{/if}</Section
			>
		{/if}
	{/snippet}
</Tabs>
<Modal bind:open title={t('lspeed.tab_settings')} testid="lspeed-editor">
	{#if open}{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		{#each ['main', 'schedule', 'history'] as section (section)}<fieldset class="fieldset">
				<legend class="fieldset-legend">{t(`lspeed.section_${section}`)}</legend
				>{#each fields.filter((f) => f.section === section) as field (field.key)}{@const id =
						fieldId(field)}
					{#if field.kind === 'toggle'}<Toggle
							label={t(`lspeed.field_${id}`)}
							checked={values[id] === '1'}
							onchange={(checked) => (values[id] = checked ? '1' : '0')}
							readonly={!writable}
							description={t(`lspeed.help_${id}`)}
							testid={`lspeed-field-${id}`}
						/>
					{:else if field.kind === 'select' || id === 'main_interface'}<Select
							label={t(`lspeed.field_${id}`)}
							bind:value={values[id]}
							options={[
								...new Set([
									...(id === 'main_interface'
										? interfaces
										: (field.options ?? [])),
									values[id] ?? '',
								]),
							]
								.filter(Boolean)
								.map((value) => ({
									value,
									label:
										id === 'main_interface' || !field.options?.includes(value)
											? value
											: t(`lspeed.option_${value}`),
								}))}
							readonly={!writable}
							description={t(`lspeed.help_${id}`)}
							testid={`lspeed-field-${id}`}
						/>
					{:else}<TextField
							label={t(`lspeed.field_${id}`)}
							bind:value={values[id]}
							readonly={!writable}
							description={t(`lspeed.help_${id}`)}
							testid={`lspeed-field-${id}`}
						/>{/if}
				{/each}
			</fieldset>{/each}
		<div class="modal-action">
			<button
				type="button"
				class="btn"
				onclick={() => (open = false)}
				data-testid="lspeed-cancel">{t('lspeed.cancel')}</button
			><button
				type="button"
				class="btn btn-primary"
				disabled={!writable}
				onclick={done}
				data-testid="lspeed-done">{t('lspeed.done')}</button
			>
		</div>
	{/if}
</Modal>
