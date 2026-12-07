<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, poll, Section, Select, TextField, toasts, Toggle } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { qosApi, type Action, type Status } from './api';
	import { hostIpOk, ifaceNameOk, portsListOk, positiveIntOk, protoOk, uintOk } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(qosApi(host));
	const writable = $derived(host.uci.canWrite('qos'));
	const canRun = $derived(host.hasAccess('nuci-app-qos', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);

	let newIface = $state('');
	let newIfaceErr = $state('');

	let rTarget = $state('Priority');
	let rSrc = $state('');
	let rDst = $state('');
	let rProto = $state('');
	let rPorts = $state('');
	let rBytes = $state('');
	let rComment = $state('');
	let ruleErr = $state('');

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('qos'));
	const ifaces = $derived(uci.sections('qos', 'interface'));
	const rules = $derived(uci.sections('qos', 'classify'));
	const classgroups = $derived.by(() => {
		const list: string[] = ['Default'];
		for (const cg of uci.sections('qos', 'classgroup')) {
			const n = cg['.name'];
			if (n && !list.includes(n)) list.push(n);
		}
		return list.map((v) => ({ value: v, label: v }));
	});
	const targetClasses = $derived.by(() => {
		const list: string[] = ['Priority', 'Express', 'Normal', 'Bulk'];
		for (const c of uci.sections('qos', 'class')) {
			const n = c['.name'];
			if (n && !n.endsWith('_down') && !list.includes(n)) list.push(n);
		}
		return list;
	});

	const speedValidator = (v: string) => (positiveIntOk(v, true) ? null : t('qos.err_speed'));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		void host.uci.load('qos').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 4000);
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
		if (!ifaceNameOk(name)) {
			newIfaceErr = t('qos.err_iface');
			return;
		}
		newIfaceErr = '';
		uci.add('qos', 'interface', name, {
			classgroup: 'Default',
			enabled: '1',
			download: '1024',
			upload: '128',
		});
		newIface = '';
	}

	function addRule() {
		const srchost = rSrc.trim();
		const dsthost = rDst.trim();
		const proto = rProto.trim();
		const ports = rPorts.trim();
		const connbytes = rBytes.trim();
		const comment = rComment.trim();
		if (!hostIpOk(srchost) || !hostIpOk(dsthost)) {
			ruleErr = t('qos.err_host');
			return;
		}
		if (!protoOk(proto)) {
			ruleErr = t('qos.err_proto');
			return;
		}
		if (!portsListOk(ports)) {
			ruleErr = t('qos.err_ports');
			return;
		}
		if (!uintOk(connbytes, true)) {
			ruleErr = t('qos.err_bytes');
			return;
		}
		ruleErr = '';
		const values: Record<string, string> = { target: rTarget };
		if (srchost) values.srchost = srchost;
		if (dsthost) values.dsthost = dsthost;
		if (proto) values.proto = proto;
		if (ports) values.ports = ports;
		if (connbytes) values.connbytes = connbytes;
		if (comment) values.comment = comment;
		uci.add('qos', 'classify', undefined, values);
		rSrc = '';
		rDst = '';
		rProto = '';
		rPorts = '';
		rBytes = '';
		rComment = '';
	}
</script>

<Section title={t('qos.nav')} description={t('qos.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p class="mb-2 text-sm">{t('qos.read_only')}</p>{/if}
	{#if st && !st.installed}
		<p role="alert" class="text-warning">{t('qos.not_installed')}</p>
	{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="qos-ready">
			<span
				class="badge {st.active_qdiscs.length > 0 ? 'badge-success' : 'badge-ghost'}"
				data-testid="qos-active"
				>{st.active_qdiscs.length > 0
					? t('qos.active', { count: st.active_qdiscs.length })
					: t('qos.inactive')}</span
			>
			<span class="badge badge-ghost" data-testid="qos-boot"
				>{st.enabled ? t('qos.boot_on') : t('qos.boot_off')}</span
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
						data-testid="qos-{action}">{t(`qos.${action}`)}</button
					>
				{/each}
				<button
					type="button"
					class="btn btn-sm btn-ghost"
					disabled={working}
					onclick={refresh}
					data-testid="qos-refresh">{t('qos.refresh')}</button
				>
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('qos.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{/if}
</Section>

{#if loaded}
	<Section title={t('qos.ifaces_title')}>
		{#if ifaces.length === 0}
			<p class="text-sm">{t('qos.ifaces_empty')}</p>
		{:else}
			<div class="space-y-4" data-testid="qos-ifaces">
				{#each ifaces as sec (sec['.name'])}
					<div class="border-base-300 rounded-box border p-3">
						<div class="mb-2 flex items-center justify-between">
							<h3 class="font-mono font-semibold">{sec['.name']}</h3>
							{#if writable}
								<button
									type="button"
									class="btn btn-xs btn-error btn-outline"
									onclick={() => uci.remove('qos', sec['.name'])}
									>{t('qos.remove')}</button
								>
							{/if}
						</div>
						<div class="grid gap-3 md:grid-cols-3">
							<Toggle
								uci="qos.{sec['.name']}.enabled"
								label={t('qos.enabled')}
								default={false}
								testid="qos-iface-{sec['.name']}-enabled"
							/>
							<Toggle
								uci="qos.{sec['.name']}.overhead"
								label={t('qos.overhead')}
								default={false}
							/>
							<Toggle
								uci="qos.{sec['.name']}.halfduplex"
								label={t('qos.halfduplex')}
								default={false}
							/>
							<Select
								uci="qos.{sec['.name']}.classgroup"
								label={t('qos.classgroup')}
								options={classgroups}
							/>
							<TextField
								uci="qos.{sec['.name']}.download"
								label={t('qos.download')}
								placeholder="1024"
								validate={speedValidator}
								testid="qos-iface-{sec['.name']}-down"
							/>
							<TextField
								uci="qos.{sec['.name']}.upload"
								label={t('qos.upload')}
								placeholder="128"
								validate={speedValidator}
								testid="qos-iface-{sec['.name']}-up"
							/>
						</div>
					</div>
				{/each}
			</div>
		{/if}
		{#if writable}
			<div class="mt-3 flex flex-wrap items-end gap-2">
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="qos-new-iface">{t('qos.iface')}</label>
					<input
						id="qos-new-iface"
						list="qos-networks"
						class="input input-bordered input-sm font-mono"
						bind:value={newIface}
						placeholder="wan"
						data-testid="qos-iface-input"
					/>
					<datalist id="qos-networks">
						{#each st?.networks ?? [] as net (net)}
							<option value={net}></option>
						{/each}
					</datalist>
				</div>
				<button
					type="button"
					class="btn btn-sm btn-primary"
					onclick={addInterface}
					data-testid="qos-iface-add">{t('qos.iface_add')}</button
				>
			</div>
			{#if newIfaceErr}<p role="alert" class="text-error mt-1 text-sm">{newIfaceErr}</p>{/if}
		{/if}
	</Section>

	<Section title={t('qos.rules_title')}>
		{#if rules.length === 0}
			<p class="text-sm">{t('qos.rules_empty')}</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="table table-sm" data-testid="qos-rules-table">
					<thead>
						<tr>
							<th>{t('qos.target')}</th>
							<th>{t('qos.srchost')}</th>
							<th>{t('qos.dsthost')}</th>
							<th>{t('qos.proto')}</th>
							<th>{t('qos.ports')}</th>
							<th>{t('qos.connbytes')}</th>
							<th>{t('qos.comment')}</th>
							{#if writable}<th class="w-24">{t('qos.actions')}</th>{/if}
						</tr>
					</thead>
					<tbody>
						{#each rules as sec (sec['.name'])}
							<tr>
								<td class="font-semibold">{sec.target ?? ''}</td>
								<td class="font-mono text-xs">{sec.srchost || t('qos.all')}</td>
								<td class="font-mono text-xs">{sec.dsthost || t('qos.all')}</td>
								<td class="font-mono text-xs">{sec.proto || t('qos.all')}</td>
								<td class="font-mono text-xs">{sec.ports || t('qos.all')}</td>
								<td class="font-mono text-xs">{sec.connbytes || '—'}</td>
								<td>{sec.comment ?? ''}</td>
								{#if writable}
									<td>
										<button
											type="button"
											class="btn btn-xs btn-error btn-outline"
											onclick={() => uci.remove('qos', sec['.name'])}
											>{t('qos.remove')}</button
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
			<div class="mt-3 grid gap-2 sm:grid-cols-2 md:grid-cols-4">
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="qos-r-target">{t('qos.target')}</label>
					<select
						id="qos-r-target"
						class="select select-bordered select-sm"
						bind:value={rTarget}
						data-testid="qos-rule-target"
					>
						{#each targetClasses as cls (cls)}
							<option value={cls}>{cls}</option>
						{/each}
					</select>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="qos-r-src">{t('qos.srchost')}</label>
					<input
						id="qos-r-src"
						list="qos-hosts"
						class="input input-bordered input-sm font-mono"
						bind:value={rSrc}
						placeholder={t('qos.all')}
						data-testid="qos-rule-src"
					/>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="qos-r-dst">{t('qos.dsthost')}</label>
					<input
						id="qos-r-dst"
						list="qos-hosts"
						class="input input-bordered input-sm font-mono"
						bind:value={rDst}
						placeholder={t('qos.all')}
					/>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="qos-r-proto">{t('qos.proto')}</label>
					<input
						id="qos-r-proto"
						class="input input-bordered input-sm font-mono"
						bind:value={rProto}
						placeholder="tcp"
						data-testid="qos-rule-proto"
					/>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="qos-r-ports">{t('qos.ports')}</label>
					<input
						id="qos-r-ports"
						class="input input-bordered input-sm font-mono"
						bind:value={rPorts}
						placeholder="22,53"
						data-testid="qos-rule-ports"
					/>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="qos-r-bytes">{t('qos.connbytes')}</label
					>
					<input
						id="qos-r-bytes"
						class="input input-bordered input-sm font-mono"
						bind:value={rBytes}
					/>
				</div>
				<div class="flex flex-col gap-1">
					<label class="text-sm font-medium" for="qos-r-comment">{t('qos.comment')}</label
					>
					<input
						id="qos-r-comment"
						class="input input-bordered input-sm"
						bind:value={rComment}
						data-testid="qos-rule-comment"
					/>
				</div>
				<div class="flex items-end">
					<button
						type="button"
						class="btn btn-sm btn-primary"
						onclick={addRule}
						data-testid="qos-rule-add">{t('qos.rule_add')}</button
					>
				</div>
			</div>
			<datalist id="qos-hosts">
				{#each st?.hosts ?? [] as h (h.ip)}
					<option value={h.ip}>{h.ip}{h.hostname ? ` (${h.hostname})` : ''}</option>
				{/each}
			</datalist>
			{#if ruleErr}<p role="alert" class="text-error mt-1 text-sm">{ruleErr}</p>{/if}
		{/if}
	</Section>
{/if}
