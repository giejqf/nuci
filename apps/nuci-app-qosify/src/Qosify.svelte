<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		getNuciContext,
		poll,
		Section,
		Select,
		Tabs,
		TextField,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { qosifyApi, type Action, type RulesResult, type Status } from './api';
	import { bandwidthOk, dscpOrClassOk, sectionNameOk, uintOk } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(qosifyApi(host));
	const writable = $derived(host.uci.canWrite('qosify'));
	const canRun = $derived(host.hasAccess('nuci-app-qosify', 'write'));

	let st = $state<Status | null>(null);
	let rulesRes = $state<RulesResult | null>(null);
	let rulesDraft = $state('');
	let rulesLoaded = $state(false);
	let rulesBusy = $state(false);
	let rulesError = $state('');
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state('overview');
	let mapFilter = $state('');

	let newIface = $state('');
	let newIfaceErr = $state('');
	let newClassName = $state('');
	let newClassIn = $state('CS0');
	let newClassOut = $state('CS0');
	let newClassErr = $state('');

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('qosify'));
	const defaultsId = $derived(uci.sections('qosify', 'defaults')[0]?.['.name'] ?? '');
	const ifaceSections = $derived(uci.sections('qosify', 'interface'));
	const classSections = $derived(uci.sections('qosify', 'class'));

	const modeOptions = [
		{ value: 'diffserv4', label: 'diffserv4' },
		{ value: 'diffserv3', label: 'diffserv3' },
		{ value: 'diffserv8', label: 'diffserv8' },
		{ value: 'besteffort', label: 'besteffort' },
		{ value: 'precedence', label: 'precedence' },
	];

	const overheadOptions = [
		'none',
		'manual',
		'conservative',
		'ethernet',
		'docsis',
		'pppoe-ptm',
		'bridged-ptm',
		'pppoe-vcmux',
		'pppoe-llcsnap',
		'pppoa-vcmux',
		'pppoa-llc',
		'bridged-vcmux',
		'bridged-llcsnap',
		'ipoa-vcmux',
		'ipoa-llcsnap',
	].map((v) => ({ value: v, label: v }));

	const shapedRows = $derived.by(() => {
		const out: Array<{
			name: string;
			ifname: string;
			active: boolean;
			ingress: boolean;
			egress: boolean;
		}> = [];
		for (const [k, v] of Object.entries(st?.qosify_status?.interfaces ?? {})) {
			out.push({
				name: k,
				ifname: v.ifname ?? '',
				active: !!v.active,
				ingress: !!v.ingress,
				egress: !!v.egress,
			});
		}
		for (const [k, v] of Object.entries(st?.qosify_status?.devices ?? {})) {
			out.push({
				name: k,
				ifname: v.ifname ?? '',
				active: !!v.active,
				ingress: !!v.ingress,
				egress: !!v.egress,
			});
		}
		return out;
	});

	const filteredEntries = $derived.by(() => {
		const q = mapFilter.trim().toLowerCase();
		const list = st?.entries ?? [];
		if (!q) return list;
		return list.filter(
			(e) =>
				e.addr.toLowerCase().includes(q) ||
				e.dscp.toLowerCase().includes(q) ||
				e.type.toLowerCase().includes(q),
		);
	});

	const bwValidator = (v: string) => (bandwidthOk(v, true) ? null : t('qosify.err_bw'));
	const dscpValidator = (v: string) => (dscpOrClassOk(v, true) ? null : t('qosify.err_dscp'));
	const uintValidator = (v: string) => (uintOk(v, true) ? null : t('qosify.err_uint'));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	async function loadRules() {
		rulesBusy = true;
		try {
			rulesRes = await api.rules();
			rulesDraft = rulesRes.content;
			rulesLoaded = true;
			rulesError = '';
		} catch (e) {
			rulesError = String((e as Error).message ?? e);
		} finally {
			rulesBusy = false;
		}
	}

	onMount(() => {
		void host.uci.load('qosify').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
	});

	$effect(() => {
		if (tab === 'rules' && !rulesLoaded && !rulesBusy) void loadRules();
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	function addInterface() {
		const name = newIface.trim();
		if (!sectionNameOk(name)) {
			newIfaceErr = t('qosify.err_name');
			return;
		}
		newIfaceErr = '';
		uci.add('qosify', 'interface', name, {
			name,
			disabled: '0',
			bandwidth_up: '100mbit',
			bandwidth_down: '100mbit',
			overhead_type: 'none',
			ingress: '1',
			egress: '1',
			mode: 'diffserv4',
			nat: '1',
			host_isolate: '1',
		});
		newIface = '';
	}

	function addClass() {
		const name = newClassName.trim();
		const ingress = newClassIn.trim();
		const egress = newClassOut.trim();
		if (!sectionNameOk(name)) {
			newClassErr = t('qosify.err_name');
			return;
		}
		if (!dscpOrClassOk(ingress, false) || !dscpOrClassOk(egress, false)) {
			newClassErr = t('qosify.err_dscp');
			return;
		}
		newClassErr = '';
		uci.add('qosify', 'class', name, { ingress, egress });
		newClassName = '';
	}

	async function saveRules() {
		rulesBusy = true;
		try {
			await api.writeRules(rulesDraft);
			toasts.success(t('qosify.rules_saved'));
			await loadRules();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			rulesBusy = false;
		}
	}
</script>

<Section title={t('qosify.nav')} description={t('qosify.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('qosify.read_only')}</p>{/if}
	{#if st && !st.installed}
		<p role="alert" class="text-warning">{t('qosify.not_installed')}</p>
	{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="qosify-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="qosify-running"
				>{st.running ? t('qosify.running') : t('qosify.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="qosify-boot"
				>{st.enabled ? t('qosify.boot_on') : t('qosify.boot_off')}</span
			>
		</div>
		{#if canRun}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="qosify-{action}">{t(`qosify.${action}`)}</button
					>
				{/each}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={refresh}
					data-testid="qosify-refresh">{t('qosify.refresh')}</button
				>
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('qosify.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={[
		{ id: 'overview', label: t('qosify.tab_overview') },
		{ id: 'interfaces', label: t('qosify.tab_interfaces') },
		{ id: 'classes', label: t('qosify.tab_classes') },
		{ id: 'rules', label: t('qosify.tab_rules') },
	]}
>
	{#if tab === 'overview'}
		<Section title={t('qosify.shaped_title')}>
			{#if shapedRows.length === 0}
				<p class="text-sm">{t('qosify.shaped_empty')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="qosify-shaped-table">
						<thead>
							<tr>
								<th>{t('qosify.col_name')}</th>
								<th>{t('qosify.col_ifname')}</th>
								<th>{t('qosify.col_active')}</th>
								<th>{t('qosify.col_ingress')}</th>
								<th>{t('qosify.col_egress')}</th>
							</tr>
						</thead>
						<tbody>
							{#each shapedRows as row (row.name)}
								<tr>
									<td class="font-mono">{row.name}</td>
									<td class="font-mono">{row.ifname}</td>
									<td>{row.active ? t('qosify.yes') : t('qosify.no')}</td>
									<td>{row.ingress ? t('qosify.yes') : t('qosify.no')}</td>
									<td>{row.egress ? t('qosify.yes') : t('qosify.no')}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>

		<Section title={t('qosify.map_title')}>
			<div class="mb-3 flex items-center gap-2">
				<label class="text-sm font-medium" for="qosify-map-filter"
					>{t('qosify.map_filter')}</label
				>
				<input
					id="qosify-map-filter"
					class="input input-bordered input-sm w-56"
					bind:value={mapFilter}
					data-testid="qosify-map-filter"
				/>
			</div>
			{#if filteredEntries.length === 0}
				<p class="text-sm" data-testid="qosify-map-empty">{t('qosify.map_empty')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="qosify-map-table">
						<thead>
							<tr>
								<th>{t('qosify.col_type')}</th>
								<th>{t('qosify.col_addr')}</th>
								<th>{t('qosify.col_dscp')}</th>
								<th>{t('qosify.col_source')}</th>
							</tr>
						</thead>
						<tbody>
							{#each filteredEntries as e, idx (idx)}
								<tr>
									<td class="font-mono text-xs">{e.type}</td>
									<td class="font-mono text-xs">{e.addr}</td>
									<td class="font-mono text-xs">{e.dscp}</td>
									<td class="text-xs"
										>{e.user ? 'user' : e.file ? 'file' : 'runtime'}</td
									>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</Section>
	{:else if tab === 'interfaces' && loaded}
		{#if defaultsId}
			<Section title={t('qosify.defaults_title')}>
				<div class="grid gap-4 md:grid-cols-2">
					<TextField
						uci="qosify.{defaultsId}.dscp_prio"
						label={t('qosify.dscp_prio')}
						validate={dscpValidator}
						testid="qosify-dscp-prio"
					/>
					<TextField
						uci="qosify.{defaultsId}.dscp_icmp"
						label={t('qosify.dscp_icmp')}
						validate={dscpValidator}
					/>
					<TextField
						uci="qosify.{defaultsId}.dscp_default_tcp"
						label={t('qosify.dscp_default_tcp')}
						validate={dscpValidator}
					/>
					<TextField
						uci="qosify.{defaultsId}.dscp_default_udp"
						label={t('qosify.dscp_default_udp')}
						validate={dscpValidator}
					/>
					<TextField
						uci="qosify.{defaultsId}.dscp_bulk"
						label={t('qosify.dscp_bulk')}
						validate={dscpValidator}
					/>
					<TextField
						uci="qosify.{defaultsId}.prio_max_avg_pkt_len"
						label={t('qosify.prio_pkt_len')}
						placeholder="500"
						validate={uintValidator}
						testid="qosify-prio-len"
					/>
					<TextField
						uci="qosify.{defaultsId}.bulk_trigger_pps"
						label={t('qosify.bulk_pps')}
						validate={uintValidator}
					/>
					<TextField
						uci="qosify.{defaultsId}.bulk_trigger_timeout"
						label={t('qosify.bulk_timeout')}
						validate={uintValidator}
					/>
					<TextField
						uci="qosify.{defaultsId}.timeout"
						label={t('qosify.timeout')}
						validate={uintValidator}
					/>
				</div>
			</Section>
		{/if}

		<Section title={t('qosify.interfaces_title')}>
			{#if ifaceSections.length === 0}
				<p class="text-sm">{t('qosify.interfaces_empty')}</p>
			{:else}
				<div class="space-y-4">
					{#each ifaceSections as sec (sec['.name'])}
						<div class="border-base-300 rounded-box border p-3">
							<div class="mb-2 flex items-center justify-between">
								<h3 class="font-mono font-semibold">{sec['.name']}</h3>
								{#if writable}
									<button
										type="button"
										class="btn btn-xs btn-error btn-outline"
										onclick={() => uci.remove('qosify', sec['.name'])}
										>{t('qosify.remove')}</button
									>
								{/if}
							</div>
							<div class="grid gap-3 md:grid-cols-3">
								<Toggle
									uci="qosify.{sec['.name']}.disabled"
									label={t('qosify.disabled')}
									default={false}
									testid="qosify-iface-{sec['.name']}-disabled"
								/>
								<Toggle
									uci="qosify.{sec['.name']}.ingress"
									label={t('qosify.col_ingress')}
									default={true}
								/>
								<Toggle
									uci="qosify.{sec['.name']}.egress"
									label={t('qosify.col_egress')}
									default={true}
								/>
								<TextField
									uci="qosify.{sec['.name']}.bandwidth_up"
									label={t('qosify.bw_up')}
									placeholder="100mbit"
									validate={bwValidator}
									testid="qosify-iface-{sec['.name']}-up"
								/>
								<TextField
									uci="qosify.{sec['.name']}.bandwidth_down"
									label={t('qosify.bw_down')}
									placeholder="100mbit"
									validate={bwValidator}
									testid="qosify-iface-{sec['.name']}-down"
								/>
								<Select
									uci="qosify.{sec['.name']}.mode"
									label={t('qosify.mode')}
									options={modeOptions}
								/>
								<Select
									uci="qosify.{sec['.name']}.overhead_type"
									label={t('qosify.overhead_type')}
									options={overheadOptions}
								/>
								<Toggle
									uci="qosify.{sec['.name']}.nat"
									label={t('qosify.nat')}
									default={true}
								/>
								<Toggle
									uci="qosify.{sec['.name']}.host_isolate"
									label={t('qosify.host_isolate')}
									default={true}
								/>
								<Toggle
									uci="qosify.{sec['.name']}.autorate_ingress"
									label={t('qosify.autorate')}
									default={false}
								/>
							</div>
						</div>
					{/each}
				</div>
			{/if}
			{#if writable}
				<div class="mt-3 flex flex-wrap items-end gap-2">
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="qosify-new-iface"
							>{t('qosify.col_name')}</label
						>
						<input
							id="qosify-new-iface"
							list="qosify-nets"
							class="input input-bordered input-sm font-mono"
							bind:value={newIface}
							placeholder="wan"
						/>
						<datalist id="qosify-nets">
							{#each st?.networks ?? [] as net (net)}
								<option value={net}></option>
							{/each}
						</datalist>
					</div>
					<button type="button" class="btn btn-sm btn-primary" onclick={addInterface}
						>{t('qosify.iface_add')}</button
					>
				</div>
				{#if newIfaceErr}<p role="alert" class="text-error mt-1 text-sm">
						{newIfaceErr}
					</p>{/if}
			{/if}
		</Section>
	{:else if tab === 'classes' && loaded}
		<Section title={t('qosify.classes_title')}>
			{#if classSections.length === 0}
				<p class="text-sm">{t('qosify.classes_empty')}</p>
			{:else}
				<div class="overflow-x-auto">
					<table class="table table-sm" data-testid="qosify-classes-table">
						<thead>
							<tr>
								<th>{t('qosify.class_name')}</th>
								<th>{t('qosify.col_ingress')}</th>
								<th>{t('qosify.col_egress')}</th>
								{#if writable}<th class="w-24">{t('qosify.actions')}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each classSections as sec (sec['.name'])}
								<tr>
									<td class="font-mono font-semibold">{sec['.name']}</td>
									<td class="font-mono">{sec.ingress ?? sec.value ?? ''}</td>
									<td class="font-mono">{sec.egress ?? sec.value ?? ''}</td>
									{#if writable}
										<td>
											<button
												type="button"
												class="btn btn-xs btn-error btn-outline"
												onclick={() => uci.remove('qosify', sec['.name'])}
												>{t('qosify.remove')}</button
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
						<label class="text-sm font-medium" for="qosify-c-name"
							>{t('qosify.class_name')}</label
						>
						<input
							id="qosify-c-name"
							class="input input-bordered input-sm font-mono"
							bind:value={newClassName}
							placeholder="gaming"
							data-testid="qosify-class-name"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="qosify-c-in"
							>{t('qosify.col_ingress')}</label
						>
						<input
							id="qosify-c-in"
							class="input input-bordered input-sm w-28 font-mono"
							bind:value={newClassIn}
							data-testid="qosify-class-in"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="qosify-c-out"
							>{t('qosify.col_egress')}</label
						>
						<input
							id="qosify-c-out"
							class="input input-bordered input-sm w-28 font-mono"
							bind:value={newClassOut}
							data-testid="qosify-class-out"
						/>
					</div>
					<button
						type="button"
						class="btn btn-sm btn-primary"
						onclick={addClass}
						data-testid="qosify-class-add">{t('qosify.class_add')}</button
					>
				</div>
				{#if newClassErr}<p role="alert" class="text-error mt-1 text-sm">
						{newClassErr}
					</p>{/if}
			{/if}
		</Section>
	{:else if tab === 'rules'}
		<Section title={t('qosify.rules_title')} description={t('qosify.rules_hint')}>
			{#if rulesError}<p role="alert" class="text-error mb-2 text-sm">{rulesError}</p>{/if}
			{#if rulesRes?.truncated}
				<p role="alert" class="text-warning mb-2 text-sm">{t('qosify.rules_truncated')}</p>
			{/if}
			<textarea
				class="textarea textarea-bordered h-72 w-full font-mono text-xs"
				bind:value={rulesDraft}
				readonly={!canRun}
				aria-label={t('qosify.rules_title')}
				data-testid="qosify-rules-editor"></textarea>
			{#if canRun}
				<div class="mt-3">
					<button
						type="button"
						class="btn btn-sm btn-primary"
						disabled={rulesBusy || !rulesLoaded}
						onclick={saveRules}
						data-testid="qosify-rules-save">{t('qosify.rules_save')}</button
					>
				</div>
			{/if}
		</Section>
	{/if}
</Tabs>
