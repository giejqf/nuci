<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, poll, Section, toasts } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { p910ndApi, type Action, type Status } from './api';
	import {
		bindIpOk,
		devicePathOk,
		normalizeMdnsCmd,
		normalizeMdnsProduct,
		portIndexOk,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(p910ndApi(host));
	const writable = $derived(host.uci.canWrite('p910nd'));
	const canRun = $derived(host.hasAccess('nuci-app-p910nd', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);

	let editId = $state<string | null>(null);
	let dEnabled = $state(true);
	let dDevice = $state('/dev/usb/lp0');
	let dPort = $state('0');
	let dBind = $state('');
	let dBidi = $state(true);
	let dRoot = $state(false);
	let dMdns = $state(false);
	let dTy = $state('');
	let dNote = $state('');
	let dProduct = $state('');
	let dMfg = $state('');
	let dMdl = $state('');
	let dCmd = $state('');
	let formErr = $state('');

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('p910nd'));
	const printers = $derived(uci.sections('p910nd', 'p910nd'));
	const ports = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

	function resetForm() {
		editId = null;
		dEnabled = true;
		dDevice = st?.devices[0] ?? '/dev/usb/lp0';
		dPort = '0';
		dBind = '';
		dBidi = true;
		dRoot = false;
		dMdns = false;
		dTy = '';
		dNote = '';
		dProduct = '';
		dMfg = '';
		dMdl = '';
		dCmd = '';
		formErr = '';
	}

	function startEdit(sec: Record<string, unknown>) {
		editId = String(sec['.name'] ?? '');
		dEnabled = sec.enabled === '1';
		dDevice = String(sec.device ?? '/dev/usb/lp0');
		dPort = String(sec.port ?? '0');
		dBind = String(sec.bind ?? '');
		dBidi = sec.bidirectional !== '0';
		dRoot = sec.runas_root === '1';
		dMdns = sec.mdns === '1';
		dTy = String(sec.mdns_ty ?? '');
		dNote = String(sec.mdns_note ?? '');
		dProduct = String(sec.mdns_product ?? '');
		dMfg = String(sec.mdns_mfg ?? '');
		dMdl = String(sec.mdns_mdl ?? '');
		dCmd = String(sec.mdns_cmd ?? '');
		formErr = '';
	}

	function saveRow() {
		const device = dDevice.trim();
		const port = dPort.trim();
		const bind = dBind.trim();
		if (!devicePathOk(device)) {
			formErr = t('p910nd.err_device');
			return;
		}
		if (!portIndexOk(port)) {
			formErr = t('p910nd.err_port');
			return;
		}
		if (!bindIpOk(bind)) {
			formErr = t('p910nd.err_bind');
			return;
		}
		formErr = '';

		const fields: Record<string, string | null> = {
			enabled: dEnabled ? '1' : '0',
			device,
			port,
			bind: bind || null,
			bidirectional: dBidi ? '1' : '0',
			runas_root: dRoot ? '1' : '0',
			mdns: dMdns ? '1' : '0',
			mdns_ty: dMdns && dTy.trim() ? dTy.trim() : null,
			mdns_note: dMdns && dNote.trim() ? dNote.trim() : null,
			mdns_product: dMdns ? normalizeMdnsProduct(dProduct) || null : null,
			mdns_mfg: dMdns && dMfg.trim() ? dMfg.trim() : null,
			mdns_mdl: dMdns && dMdl.trim() ? dMdl.trim() : null,
			mdns_cmd: dMdns ? normalizeMdnsCmd(dCmd) || null : null,
		};

		if (editId) {
			for (const [k, v] of Object.entries(fields)) {
				uci.set('p910nd', editId, k, v);
			}
		} else {
			const init: Record<string, string> = {};
			for (const [k, v] of Object.entries(fields)) {
				if (v !== null) init[k] = v;
			}
			uci.add('p910nd', 'p910nd', undefined, init);
		}
		resetForm();
	}

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		void host.uci.load('p910nd').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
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
</script>

<Section title={t('p910nd.nav')} description={t('p910nd.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('p910nd.read_only')}</p>{/if}
	{#if st && !st.installed}
		<p role="alert" class="text-warning">{t('p910nd.not_installed')}</p>
	{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="p910nd-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="p910nd-running"
				>{st.running ? t('p910nd.running') : t('p910nd.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="p910nd-boot"
				>{st.enabled ? t('p910nd.boot_on') : t('p910nd.boot_off')}</span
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
						data-testid="p910nd-{action}">{t(`p910nd.${action}`)}</button
					>
				{/each}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={refresh}
					data-testid="p910nd-refresh">{t('p910nd.refresh')}</button
				>
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('p910nd.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

{#if loaded}
	<Section title={t('p910nd.printers_title')}>
		{#if printers.length === 0}
			<p class="text-sm">{t('p910nd.printers_empty')}</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="table table-sm" data-testid="p910nd-table">
					<thead>
						<tr>
							<th>{t('p910nd.enabled')}</th>
							<th>{t('p910nd.device')}</th>
							<th>{t('p910nd.port')}</th>
							<th>{t('p910nd.bind')}</th>
							<th>{t('p910nd.bidirectional')}</th>
							<th>{t('p910nd.mdns')}</th>
							{#if writable}<th>{t('p910nd.actions')}</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each printers as sec (sec['.name'])}
							<tr>
								<td>{sec.enabled === '1' ? t('p910nd.yes') : t('p910nd.no')}</td>
								<td class="font-mono">{sec.device ?? ''}</td>
								<td class="font-mono">{9100 + Number(sec.port ?? 0)}</td>
								<td class="font-mono">{sec.bind || t('p910nd.any_ip')}</td>
								<td
									>{sec.bidirectional !== '0'
										? t('p910nd.yes')
										: t('p910nd.no')}</td
								>
								<td
									>{sec.mdns === '1'
										? sec.mdns_ty || t('p910nd.yes')
										: t('p910nd.no')}</td
								>
								{#if writable}
									<td class="flex gap-1.5">
										<button
											type="button"
											class="btn btn-xs"
											onclick={() => startEdit(sec)}
											data-testid="p910nd-edit-{sec['.name']}"
											>{t('p910nd.edit')}</button
										>
										<button
											type="button"
											class="btn btn-xs btn-error btn-outline"
											onclick={() => uci.remove('p910nd', sec['.name'])}
											data-testid="p910nd-del-{sec['.name']}"
											>{t('p910nd.remove')}</button
										>
									</td>
								{/if}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</Section>

	{#if writable}
		<Section title={editId ? t('p910nd.edit_title') : t('p910nd.add_title')}>
			<div class="grid gap-4 md:grid-cols-2">
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="p910nd-device"
						>{t('p910nd.device')}</label
					>
					<input
						id="p910nd-device"
						list="p910nd-devices"
						class="input input-bordered input-sm font-mono"
						bind:value={dDevice}
						placeholder="/dev/usb/lp0"
						data-testid="p910nd-device"
					/>
					<datalist id="p910nd-devices">
						{#each st?.devices ?? [] as dev (dev)}
							<option value={dev}></option>
						{/each}
					</datalist>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="p910nd-port">{t('p910nd.port')}</label>
					<select
						id="p910nd-port"
						class="select select-bordered select-sm font-mono"
						bind:value={dPort}
						data-testid="p910nd-port"
					>
						{#each ports as idx (idx)}
							<option value={idx}>{9100 + Number(idx)}</option>
						{/each}
					</select>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="p910nd-bind">{t('p910nd.bind')}</label>
					<input
						id="p910nd-bind"
						list="p910nd-addrs"
						class="input input-bordered input-sm font-mono"
						bind:value={dBind}
						placeholder={t('p910nd.any_ip')}
						data-testid="p910nd-bind"
					/>
					<datalist id="p910nd-addrs">
						{#each st?.addresses ?? [] as addr (addr.address)}
							<option value={addr.address}>{addr.address} ({addr.iface})</option>
						{/each}
					</datalist>
				</div>
				<div class="flex flex-wrap items-center gap-4 pt-5">
					<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
						<input
							type="checkbox"
							class="checkbox checkbox-sm"
							bind:checked={dEnabled}
							data-testid="p910nd-enabled"
						/>
						<span>{t('p910nd.enabled')}</span>
					</label>
					<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
						<input
							type="checkbox"
							class="checkbox checkbox-sm"
							bind:checked={dBidi}
							data-testid="p910nd-bidi"
						/>
						<span>{t('p910nd.bidirectional')}</span>
					</label>
					<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
						<input
							type="checkbox"
							class="checkbox checkbox-sm"
							bind:checked={dRoot}
							data-testid="p910nd-root"
						/>
						<span>{t('p910nd.runas_root')}</span>
					</label>
					<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
						<input
							type="checkbox"
							class="checkbox checkbox-sm"
							bind:checked={dMdns}
							data-testid="p910nd-mdns"
						/>
						<span>{t('p910nd.mdns')}</span>
					</label>
				</div>
			</div>
			{#if dMdns}
				<div class="mt-4 grid gap-4 md:grid-cols-2">
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="p910nd-ty"
							>{t('p910nd.mdns_ty')}</label
						>
						<input
							id="p910nd-ty"
							class="input input-bordered input-sm"
							bind:value={dTy}
							placeholder="HP LaserJet"
							data-testid="p910nd-mdns-ty"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="p910nd-note"
							>{t('p910nd.mdns_note')}</label
						>
						<input
							id="p910nd-note"
							class="input input-bordered input-sm"
							bind:value={dNote}
							placeholder="Office"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="p910nd-product"
							>{t('p910nd.mdns_product')}</label
						>
						<input
							id="p910nd-product"
							class="input input-bordered input-sm"
							bind:value={dProduct}
							placeholder="(LaserJet)"
							data-testid="p910nd-mdns-product"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="p910nd-mfg"
							>{t('p910nd.mdns_mfg')}</label
						>
						<input
							id="p910nd-mfg"
							class="input input-bordered input-sm"
							bind:value={dMfg}
							placeholder="HP"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="p910nd-mdl"
							>{t('p910nd.mdns_mdl')}</label
						>
						<input
							id="p910nd-mdl"
							class="input input-bordered input-sm"
							bind:value={dMdl}
							placeholder="CP2025dn"
						/>
					</div>
					<div class="flex flex-col gap-1">
						<label class="text-sm font-medium" for="p910nd-cmd"
							>{t('p910nd.mdns_cmd')}</label
						>
						<input
							id="p910nd-cmd"
							class="input input-bordered input-sm font-mono"
							bind:value={dCmd}
							placeholder="PCL,PS,PDF"
							data-testid="p910nd-mdns-cmd"
						/>
					</div>
				</div>
			{/if}
			{#if formErr}<p role="alert" class="text-error mt-2 text-sm">{formErr}</p>{/if}
			<div class="mt-3 flex gap-2">
				<button
					type="button"
					class="btn btn-sm btn-primary"
					onclick={saveRow}
					data-testid="p910nd-save-row">{t('p910nd.save_row')}</button
				>
				{#if editId}
					<button type="button" class="btn btn-sm btn-ghost" onclick={resetForm}
						>{t('p910nd.cancel')}</button
					>
				{/if}
			</div>
		</Section>
	{/if}
{/if}
