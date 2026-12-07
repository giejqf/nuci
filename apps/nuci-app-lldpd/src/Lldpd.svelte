<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Section,
		TextField,
		Toggle,
		Select,
		ListField,
		Tabs,
		Modal,
		getNuciContext,
		poll,
	} from '@nuci/ui';
	import {
		lldpdApi,
		first,
		value,
		chassis,
		detailRows,
		type Action,
		type Status,
		type Native,
	} from './api';
	import { fields, groups, valueOf, words, fieldOk, validate, tlvOk } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(lldpdApi(host)),
		writable = $derived(host.uci.canWrite('lldpd')),
		canRun = $derived(host.hasAccess('nuci-app-lldpd', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		active = $state('status'),
		search = $state(''),
		open = $state(false),
		group = $state('general'),
		values = $state<Record<string, string>>({}),
		dialogError = $state(''),
		tlvOpen = $state(false),
		editing = $state<string | null>(null),
		ports = $state(''),
		tlv = $state(''),
		details = $state<Native | null>(null);
	const working = $derived(busy || uci.busy || !!st?.job.running),
		custom = $derived(uci.sections('lldpd', 'custom-tlv'));
	const neighbors = $derived(
		(st?.neighbors ?? []).filter((row) =>
			JSON.stringify(row).toLowerCase().includes(search.toLowerCase()),
		),
	);
	const n = (s: string) =>
		/^\d+$/.test(s) ? new Intl.NumberFormat(host.locale).format(BigInt(s)) : s;
	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('lldpd').catch((e) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function edit(next: string) {
		group = next;
		const row = uci.getSection('lldpd', 'config');
		values = Object.fromEntries(fields.map((f) => [f.key, valueOf(f, row?.[f.key])]));
		dialogError = '';
		open = true;
	}
	function done() {
		if (!writable) return;
		const invalid = validate(values);
		if (invalid) {
			dialogError = t('lldp.invalid', { field: t(`lldp.field_${invalid}`) });
			return;
		}
		if (!uci.getSection('lldpd', 'config')) uci.add('lldpd', 'lldpd', 'config');
		for (const f of fields.filter((f) => f.group === group)) {
			const next = f.kind === 'patterns' ? words(values[f.key] ?? '') : values[f.key] || null,
				old = uci.get('lldpd', 'config', f.key);
			if (JSON.stringify(old ?? null) !== JSON.stringify(next))
				uci.set('lldpd', 'config', f.key, next);
		}
		open = false;
	}
	function editTlv(id: string | null) {
		editing = id;
		const row = id ? uci.getSection('lldpd', id) : null;
		ports = Array.isArray(row?.ports) ? row.ports.join('\n') : String(row?.ports ?? '');
		tlv = String(row?.tlv ?? '');
		dialogError = '';
		tlvOpen = true;
	}
	function doneTlv() {
		if (!writable) return;
		if (
			!tlvOk(tlv) ||
			!fieldOk({ group: '', key: 'ports', kind: 'patterns', default: '' }, ports)
		) {
			dialogError = t('lldp.invalid', { field: t('lldp.tlv') });
			return;
		}
		if (!editing) {
			if (custom.length >= 64) {
				dialogError = t('lldp.limit');
				return;
			}
			uci.add('lldpd', 'custom-tlv', undefined, { ports: words(ports), tlv });
		} else {
			uci.set('lldpd', editing, 'ports', words(ports));
			uci.set('lldpd', editing, 'tlv', tlv);
		}
		tlvOpen = false;
	}
</script>

<Section title={t('lldp.nav')} description={t('lldp.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('lldp.read_only')}</p>{/if}
	{#if st}<p data-testid="lldp-ready">
			{t(st.running ? 'lldp.running' : 'lldp.stopped')} · {t(
				st.boot ? 'lldp.boot_on' : 'lldp.boot_off',
			)}
		</p>
		<div class="flex flex-wrap gap-2 my-3">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun ||
						working ||
						(['start', 'restart'].includes(a) && st.issues.length > 0)}
					onclick={() => run(a as Action)}
					data-testid={`lldp-${a}`}>{t(`lldp.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert" class="text-error">
				{t('lldp.failed', { code: st.job.rc })}
			</p>{/if}
		{#each st.issues as issue, i (i)}<p role="alert" class="text-error">
				{issue.id ?? ''}
				{t('lldp.invalid', {
					field:
						issue.field === 'tlv'
							? t('lldp.tlv')
							: issue.field
								? t(`lldp.field_${issue.field}`)
								: t('lldp.settings'),
				})}
			</p>{/each}
		{#if st.truncated}<p>{t('lldp.truncated')}</p>{/if}
		{#if !st.snmp}<p>{t('lldp.snmp_absent')}</p>{/if}
	{/if}
</Section>
<Tabs
	bind:active
	tabs={['status', 'local', 'statistics', 'settings', 'tlvs'].map((id) => ({
		id,
		label: t(`lldp.${id}`),
	}))}
>
	{#snippet children(tab)}
		{#if tab === 'status'}<Section title={t('lldp.status')}>
				<TextField label={t('lldp.search')} bind:value={search} testid="lldp-search" />
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="overflow-x-auto"
					role="region"
					aria-label={t('lldp.status')}
					tabindex="0"
				>
					<table class="table" data-testid="lldp-neighbors">
						<thead
							><tr
								>{#each ['interfaces', 'protocol', 'chassis', 'port', 'age', 'details'] as key (key)}<th
										scope="col">{t(`lldp.${key}`)}</th
									>{/each}</tr
							></thead
						><tbody
							>{#each neighbors as row, i (i)}<tr
									><th scope="row">{String(row.name ?? '')}</th><td
										>{String(row.via ?? '')}</td
									><td
										>{value(chassis(row), 'name') ||
											value(chassis(row), 'id')}</td
									><td
										>{value(first(row, 'port'), 'descr') ||
											value(first(row, 'port'), 'id')}</td
									><td>{String(row.age ?? '')}</td><td
										><button
											type="button"
											class="btn btn-xs"
											onclick={() => (details = row)}
											data-testid={`lldp-neighbor-${i}`}
											>{t('lldp.details')}</button
										></td
									></tr
								>{:else}<tr><td colspan="6">{t('lldp.empty')}</td></tr
								>{/each}</tbody
						>
					</table>
				</div>
			</Section>
		{:else if tab === 'local'}<Section title={t('lldp.local')}>
				<dl class="grid grid-cols-1 sm:grid-cols-2 gap-2">
					{#each ['name', 'descr', 'id', 'mgmt-ip', 'capability'] as key (key)}<dt>
							{t(
								key === 'name'
									? 'lldp.name'
									: key === 'descr'
										? 'lldp.description'
										: key === 'id'
											? 'lldp.id'
											: key === 'mgmt-ip'
												? 'lldp.management'
												: 'lldp.capabilities',
							)}
						</dt>
						<dd>
							{key === 'capability'
								? (Array.isArray(st?.chassis.capability)
										? st.chassis.capability
										: []
									)
										.map((v) =>
											v && typeof v === 'object' && !Array.isArray(v)
												? String(v.type ?? '') + (v.enabled ? ' ✓' : '')
												: '',
										)
										.join(', ')
								: key === 'mgmt-ip'
									? (Array.isArray(st?.chassis['mgmt-ip'])
											? st.chassis['mgmt-ip']
											: []
										)
											.map((v) =>
												v && typeof v === 'object' && !Array.isArray(v)
													? String(v.value ?? '')
													: '',
											)
											.join(', ')
									: value(st?.chassis ?? {}, key)}
						</dd>{/each}
				</dl>
				<button
					type="button"
					class="btn btn-sm my-3"
					onclick={() => (details = st?.chassis ?? {})}>{t('lldp.details')}</button
				>
				<details>
					<summary>{t('lldp.daemon_details')}</summary>
					<pre class="whitespace-pre-wrap break-words text-xs">{st?.features ?? ''}</pre>
				</details>
			</Section>
		{:else if tab === 'statistics'}<Section title={t('lldp.statistics')}>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="overflow-x-auto"
					role="region"
					aria-label={t('lldp.statistics')}
					tabindex="0"
				>
					<table class="table" data-testid="lldp-statistics">
						<thead
							><tr
								>{#each ['interfaces', 'admin', 'tx', 'rx', 'discarded', 'unrecognized', 'ageout', 'insert', 'delete'] as key (key)}<th
										scope="col">{t(`lldp.${key}`)}</th
									>{/each}</tr
							></thead
						><tbody
							>{#each st?.statistics ?? [] as row, i (i)}<tr
									><th scope="row">{String(row.name ?? '')}</th><td
										>{value(
											(st?.interfaces ?? []).find(
												(v) => v.name === row.name,
											) ?? {},
											'status',
										)}</td
									>{#each ['tx', 'rx', 'rx_discarded_cnt', 'rx_unrecognized_cnt', 'ageout_cnt', 'insert_cnt', 'delete_cnt'] as k (k)}<td
											>{n(value(row, k))}</td
										>{/each}</tr
								>{:else}<tr><td colspan="9">{t('lldp.empty')}</td></tr
								>{/each}</tbody
						>
					</table>
				</div>
			</Section>
		{:else if tab === 'settings'}<Section
				title={t('lldp.settings')}
				description={t('lldp.patterns_help')}
			>
				<p>{t('lldp.native_help')}</p>
				<div class="flex flex-wrap gap-2 my-3">
					{#each groups as next (next)}<button
							type="button"
							class="btn btn-sm"
							disabled={working || !uci.isLoaded('lldpd')}
							onclick={() => edit(next)}
							data-testid={`lldp-edit-${next}`}>{t(`lldp.${next}`)}</button
						>{/each}
				</div>
			</Section>
		{:else}<Section title={t('lldp.tlvs')} description={t('lldp.tlv_help')}>
				<button
					type="button"
					class="btn btn-sm my-3"
					disabled={!writable || working || !uci.isLoaded('lldpd')}
					onclick={() => editTlv(null)}
					data-testid="lldp-add-tlv">{t('lldp.add')}</button
				>
				<div class="overflow-x-auto">
					<table class="table">
						<thead
							><tr
								><th scope="col">{t('lldp.ports')}</th><th scope="col"
									>{t('lldp.tlv')}</th
								><th scope="col">{t('lldp.edit')}</th></tr
							></thead
						><tbody
							>{#each custom as row (row['.name'])}<tr
									><td
										>{Array.isArray(row.ports)
											? row.ports.join(', ')
											: String(row.ports ?? '')}</td
									><td class="break-all">{String(row.tlv ?? '')}</td><td
										><button
											type="button"
											class="btn btn-xs"
											onclick={() => editTlv(row['.name'])}
											>{t(writable ? 'lldp.edit' : 'lldp.view')}</button
										>
										<button
											type="button"
											class="btn btn-xs"
											disabled={!writable || working}
											onclick={() => uci.remove('lldpd', row['.name'])}
											data-testid={`lldp-remove-${row['.name']}`}
											>{t('lldp.remove')}</button
										></td
									></tr
								>{:else}<tr><td colspan="3">{t('lldp.empty')}</td></tr
								>{/each}</tbody
						>
					</table>
				</div>
			</Section>{/if}
	{/snippet}
</Tabs>
<Modal bind:open title={t(`lldp.${group}`)} testid="lldp-editor">
	{#if open}{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
			{#each fields.filter((f) => f.group === group) as f (f.key)}
				{#if f.kind === 'flag'}<Toggle
						label={t(`lldp.field_${f.key}`)}
						checked={values[f.key] === '1'}
						readonly={!writable}
						onchange={(v) => (values[f.key] = v ? '1' : '0')}
						testid={`lldp-field-${f.key}`}
					/>
				{:else if f.kind === 'enum'}<Select
						label={t(`lldp.field_${f.key}`)}
						bind:value={values[f.key]}
						options={(f.options ?? []).map((v) => ({ value: v, label: v }))}
						readonly={!writable}
						testid={`lldp-field-${f.key}`}
					/>
				{:else if f.kind === 'patterns'}<fieldset class="fieldset">
						<label class="fieldset-legend" for={`lldp-input-${f.key}`}
							>{t(`lldp.field_${f.key}`)}</label
						><textarea
							id={`lldp-input-${f.key}`}
							class="textarea w-full"
							bind:value={values[f.key]}
							readonly={!writable}
							rows="3"
							data-testid={`lldp-field-${f.key}`}></textarea>
					</fieldset>
				{:else if f.kind === 'capabilities'}<ListField
						label={t(`lldp.field_${f.key}`)}
						options={(f.options ?? []).map((v) => ({ value: v, label: v }))}
						values={(values[f.key] ?? '').split(',')}
						onchange={(v) => (values[f.key] = v.join(','))}
						readonly={!writable}
						testid={`lldp-field-${f.key}`}
					/>
				{:else}<TextField
						label={t(`lldp.field_${f.key}`)}
						bind:value={values[f.key]}
						readonly={!writable || (f.key === 'agentxsocket' && !st?.snmp)}
						validate={(s) => (fieldOk(f, s) ? null : 'lldp.invalid_value')}
						testid={`lldp-field-${f.key}`}
					/>{/if}
			{/each}
		</div>{/if}
	{#snippet actions()}<button
			type="button"
			class="btn"
			onclick={() => (open = false)}
			data-testid="lldp-cancel">{t('lldp.cancel')}</button
		><button
			type="button"
			class="btn btn-primary"
			disabled={!writable || working}
			onclick={done}
			data-testid="lldp-done">{t('lldp.done')}</button
		>{/snippet}
</Modal>
<Modal
	open={tlvOpen}
	onclose={() => (tlvOpen = false)}
	title={t('lldp.tlvs')}
	testid="lldp-tlv-editor"
>
	{#if tlvOpen}{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		<fieldset class="fieldset">
			<label class="fieldset-legend" for="lldp-tlv-ports">{t('lldp.ports')}</label><textarea
				id="lldp-tlv-ports"
				class="textarea w-full"
				bind:value={ports}
				readonly={!writable}
				rows="2"
				data-testid="lldp-tlv-ports"></textarea>
		</fieldset>
		<TextField
			label={t('lldp.tlv')}
			bind:value={tlv}
			readonly={!writable}
			testid="lldp-tlv-value"
		/>{/if}
	{#snippet actions()}<button type="button" class="btn" onclick={() => (tlvOpen = false)}
			>{t('lldp.cancel')}</button
		><button
			type="button"
			class="btn btn-primary"
			disabled={!writable || working}
			onclick={doneTlv}
			data-testid="lldp-tlv-done">{t('lldp.done')}</button
		>{/snippet}
</Modal>
<Modal
	open={details !== null}
	onclose={() => (details = null)}
	title={t('lldp.details')}
	testid="lldp-details"
	>{#if details}<dl class="grid grid-cols-1 sm:grid-cols-2 gap-2 break-all">
			{#each detailRows(details) as [k, v], i (i)}<dt>{k}</dt>
				<dd>{v}</dd>{/each}
		</dl>{/if}{#snippet actions()}<button
			type="button"
			class="btn"
			onclick={() => (details = null)}>{t('lldp.close')}</button
		>{/snippet}</Modal
>
