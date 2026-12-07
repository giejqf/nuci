<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Modal, poll, Section, toasts } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { natmapApi, type Action, type Status } from './api';
	import { validateRule, type RuleDraft } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(natmapApi(host));
	const writable = $derived(host.uci.canWrite('natmap'));
	const canRun = $derived(host.hasAccess('nuci-app-natmap', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);

	let open = $state(false);
	let editingId = $state<string | null>(null);
	let dialogError = $state('');
	let draft = $state<RuleDraft>(blankRule());

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('natmap'));
	const rules = $derived(uci.sections('natmap', 'natmap'));

	const str = (v: unknown) => (typeof v === 'string' ? v : '');
	const flagOn = (v: unknown, def = false) =>
		v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(String(v));

	function blankRule(): RuleDraft {
		return {
			enable: true,
			udp_mode: '1',
			family: '',
			interface: '',
			interval: '',
			stun_cycle: '',
			stun_server: 'stunserver.stunprotocol.org',
			http_server: 'example.com',
			fwmark: '',
			port: '8080',
			port_random: false,
			forward_mode: false,
			forward_target: '',
			forward_port: '',
			forward_timeout: '',
			forward_congestion: '',
			notify_script: '',
			log_stdout: true,
			log_stderr: true,
		};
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
		void host.uci.load('natmap').catch((e: unknown) => {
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

	function toggleEnable(id: string, checked: boolean) {
		if (!writable) return;
		uci.set('natmap', id, 'enable', checked ? '1' : '0');
	}

	function openDialog(id: string | null) {
		editingId = id;
		dialogError = '';
		const row = id ? uci.getSection('natmap', id) : null;
		if (row) {
			const target = str(row.forward_target);
			draft = {
				enable: flagOn(row.enable, false),
				udp_mode: flagOn(row.udp_mode, false) ? '1' : '0',
				family: str(row.family),
				interface: str(row.interface),
				interval: str(row.interval),
				stun_cycle: str(row.stun_cycle),
				stun_server: str(row.stun_server),
				http_server: str(row.http_server),
				fwmark: str(row.fwmark),
				port: str(row.port),
				port_random: flagOn(row.port_random, false),
				forward_mode: target.length > 0,
				forward_target: target,
				forward_port: str(row.forward_port),
				forward_timeout: str(row.forward_timeout),
				forward_congestion: str(row.forward_congestion),
				notify_script: str(row.notify_script),
				log_stdout: flagOn(row.log_stdout, true),
				log_stderr: flagOn(row.log_stderr, true),
			};
		} else {
			draft = blankRule();
		}
		open = true;
	}

	function saveDialog() {
		if (!writable) return;
		const clean: RuleDraft = {
			...draft,
			family: draft.family.trim(),
			interface: draft.interface.trim(),
			interval: draft.interval.trim(),
			stun_cycle: draft.stun_cycle.trim(),
			stun_server: draft.stun_server.trim(),
			http_server: draft.http_server.trim(),
			fwmark: draft.fwmark.trim(),
			port: draft.port.trim(),
			forward_target: draft.forward_mode ? draft.forward_target.trim() : '',
			forward_port: draft.forward_mode ? draft.forward_port.trim() : '',
			forward_timeout: draft.forward_mode ? draft.forward_timeout.trim() : '',
			forward_congestion:
				draft.forward_mode && draft.udp_mode === '0' ? draft.forward_congestion.trim() : '',
			notify_script: draft.notify_script.trim(),
		};
		const bad = validateRule(clean);
		if (bad) {
			dialogError = t('natmap.invalid_field', { field: t(`natmap.field_${bad}`) });
			return;
		}
		if (!editingId && rules.length >= 64) {
			dialogError = t('natmap.limit_reached');
			return;
		}
		const values: Record<string, string | null> = {
			enable: clean.enable ? '1' : '0',
			udp_mode: clean.udp_mode,
			family: clean.family || null,
			interface: clean.interface || null,
			interval: clean.interval || null,
			stun_cycle: clean.udp_mode === '1' ? clean.stun_cycle || null : null,
			stun_server: clean.stun_server,
			http_server: clean.http_server || null,
			fwmark: clean.fwmark || null,
			port: clean.port,
			port_random: clean.port_random ? '1' : '0',
			forward_target: clean.forward_target || null,
			forward_port: clean.forward_port || null,
			forward_timeout: clean.forward_timeout || null,
			forward_congestion: clean.forward_congestion || null,
			notify_script: clean.notify_script || null,
			log_stdout: clean.log_stdout ? '1' : '0',
			log_stderr: clean.log_stderr ? '1' : '0',
		};
		if (!editingId) {
			const init: Record<string, string> = {};
			for (const [k, v] of Object.entries(values)) if (v !== null) init[k] = v;
			uci.add('natmap', 'natmap', undefined, init);
		} else {
			for (const [k, v] of Object.entries(values)) {
				const prev = uci.get('natmap', editingId, k);
				if ((prev ?? null) !== v) uci.set('natmap', editingId, k, v);
			}
		}
		open = false;
	}
</script>

<Section title={t('natmap.nav')} description={t('natmap.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('natmap.read_only')}</p>{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="natmap-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="natmap-running"
				>{st.running ? t('natmap.running') : t('natmap.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="natmap-boot"
				>{st.enabled ? t('natmap.boot_on') : t('natmap.boot_off')}</span
			>
		</div>
		{#if canRun}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working}
						onclick={() => run(action as Action)}
						data-testid="natmap-{action}">{t(`natmap.${action}`)}</button
					>
				{/each}
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('natmap.job_failed', { code: st.job.rc })}
			</p>
		{/if}
	{:else if !error}
		<span class="loading loading-spinner" role="status" aria-label={t('natmap.loading')}></span>
	{/if}
</Section>

{#if loaded}
	<Section title={t('natmap.rules_title')} description={t('natmap.rules_help')}>
		{#if writable}
			<div class="mb-3">
				<button
					type="button"
					class="btn btn-primary btn-sm"
					onclick={() => openDialog(null)}
					data-testid="natmap-add">{t('natmap.add_rule')}</button
				>
			</div>
		{/if}
		{#if rules.length === 0}
			<p class="text-base-content/75 text-sm">{t('natmap.no_rules')}</p>
		{:else}
			<div class="overflow-x-auto">
				<table class="table table-sm nuci-stack" data-testid="natmap-table">
					<thead>
						<tr>
							<th>{t('natmap.field_enable')}</th>
							<th>{t('natmap.field_udp_mode')}</th>
							<th>{t('natmap.field_port')}</th>
							<th>{t('natmap.col_external_ip')}</th>
							<th>{t('natmap.col_external_port')}</th>
							<th>{t('natmap.col_actions')}</th>
						</tr>
					</thead>
					<tbody>
						{#each rules as row (row['.name'])}
							{@const live = st?.instances[row['.name']]}
							<tr data-testid="natmap-row-{row['.name']}">
								<td data-label={t('natmap.field_enable')}>
									<input
										type="checkbox"
										class="toggle toggle-sm"
										aria-label={t('natmap.field_enable')}
										checked={flagOn(row.enable, false)}
										disabled={!writable}
										onchange={(e) =>
											toggleEnable(row['.name'], e.currentTarget.checked)}
										data-testid="natmap-enable-{row['.name']}"
									/>
								</td>
								<td data-label={t('natmap.field_udp_mode')}
									>{flagOn(row.udp_mode, false) ? 'UDP' : 'TCP'}</td
								>
								<td data-label={t('natmap.field_port')}>
									{row.port || '—'}
									{#if flagOn(row.port_random, false)}
										<span class="badge badge-ghost badge-xs ml-1"
											>{t('natmap.random_badge')}</span
										>
									{/if}
								</td>
								<td
									data-label={t('natmap.col_external_ip')}
									data-testid="natmap-ip-{row['.name']}">{live?.ip ?? '—'}</td
								>
								<td
									data-label={t('natmap.col_external_port')}
									data-testid="natmap-extport-{row['.name']}"
									>{live?.port != null ? String(live.port) : '—'}</td
								>
								<td data-label={t('natmap.col_actions')}>
									<div class="flex gap-2">
										<button
											type="button"
											class="btn btn-ghost btn-xs"
											onclick={() => openDialog(row['.name'])}
											data-testid="natmap-edit-{row['.name']}"
											>{writable
												? t('natmap.edit')
												: t('natmap.view')}</button
										>
										{#if writable}
											<button
												type="button"
												class="btn btn-ghost btn-xs text-error"
												onclick={() => uci.remove('natmap', row['.name'])}
												data-testid="natmap-del-{row['.name']}"
												>{t('natmap.delete')}</button
											>
										{/if}
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</Section>
{/if}

<Modal
	{open}
	title={editingId ? t('natmap.edit_rule') : t('natmap.add_rule')}
	onclose={() => (open = false)}
>
	{#if dialogError}<p role="alert" class="text-error mb-2 text-sm">{dialogError}</p>{/if}
	<div class="space-y-3">
		<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
			<input
				type="checkbox"
				class="toggle toggle-sm"
				bind:checked={draft.enable}
				disabled={!writable}
				data-testid="natmap-field-enable"
			/>
			<span>{t('natmap.field_enable')}</span>
		</label>

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_udp_mode')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={draft.udp_mode}
				disabled={!writable}
				data-testid="natmap-field-protocol"
			>
				<option value="1">UDP</option>
				<option value="0">TCP</option>
			</select>
		</label>

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_family')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={draft.family}
				disabled={!writable}
				data-testid="natmap-field-family"
			>
				<option value="">{t('natmap.family_both')}</option>
				<option value="ipv4">{t('natmap.family_ipv4')}</option>
				<option value="ipv6">{t('natmap.family_ipv6')}</option>
			</select>
		</label>

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_interface')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				list="natmap-interfaces"
				bind:value={draft.interface}
				disabled={!writable}
				placeholder="wan"
				data-testid="natmap-field-interface"
			/>
			<datalist id="natmap-interfaces">
				{#each st?.interfaces ?? [] as name (name)}
					<option value={name}></option>
				{/each}
			</datalist>
		</label>

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_stun_server')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={draft.stun_server}
				disabled={!writable}
				placeholder="stunserver.stunprotocol.org"
				data-testid="natmap-field-stun"
			/>
		</label>

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_http_server')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={draft.http_server}
				disabled={!writable}
				placeholder="example.com"
				data-testid="natmap-field-http"
			/>
			<span class="text-base-content/75 mt-1 block text-xs"
				>{t('natmap.http_server_help')}</span
			>
		</label>

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_port')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={draft.port}
				disabled={!writable}
				placeholder="8080"
				data-testid="natmap-field-port"
			/>
			<span class="text-base-content/75 mt-1 block text-xs">{t('natmap.port_help')}</span>
		</label>

		<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
			<input
				type="checkbox"
				class="checkbox checkbox-sm"
				bind:checked={draft.port_random}
				disabled={!writable}
				data-testid="natmap-field-port-random"
			/>
			<span>{t('natmap.field_port_random')}</span>
		</label>

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_interval')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={draft.interval}
				disabled={!writable}
				placeholder="10"
				data-testid="natmap-field-interval"
			/>
		</label>

		{#if draft.udp_mode === '1'}
			<label class="form-control w-full">
				<span class="mb-1 block text-sm font-medium">{t('natmap.field_stun_cycle')}</span>
				<input
					type="text"
					class="input input-bordered w-full"
					bind:value={draft.stun_cycle}
					disabled={!writable}
					placeholder="5"
					data-testid="natmap-field-stun-cycle"
				/>
			</label>
		{/if}

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_fwmark')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={draft.fwmark}
				disabled={!writable}
				placeholder="0x1"
				data-testid="natmap-field-fwmark"
			/>
		</label>

		<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
			<input
				type="checkbox"
				class="toggle toggle-sm"
				bind:checked={draft.forward_mode}
				disabled={!writable}
				data-testid="natmap-field-forward-mode"
			/>
			<span>{t('natmap.field_forward_mode')}</span>
		</label>

		{#if draft.forward_mode}
			<label class="form-control w-full">
				<span class="mb-1 block text-sm font-medium"
					>{t('natmap.field_forward_target')}</span
				>
				<input
					type="text"
					class="input input-bordered w-full"
					bind:value={draft.forward_target}
					disabled={!writable}
					placeholder="192.168.1.10"
					data-testid="natmap-field-forward-target"
				/>
			</label>
			<label class="form-control w-full">
				<span class="mb-1 block text-sm font-medium">{t('natmap.field_forward_port')}</span>
				<input
					type="text"
					class="input input-bordered w-full"
					bind:value={draft.forward_port}
					disabled={!writable}
					placeholder="8080"
					data-testid="natmap-field-forward-port"
				/>
			</label>
			<label class="form-control w-full">
				<span class="mb-1 block text-sm font-medium"
					>{t('natmap.field_forward_timeout')}</span
				>
				<input
					type="text"
					class="input input-bordered w-full"
					bind:value={draft.forward_timeout}
					disabled={!writable}
					placeholder="60"
					data-testid="natmap-field-forward-timeout"
				/>
			</label>
			{#if draft.udp_mode === '0'}
				<label class="form-control w-full">
					<span class="mb-1 block text-sm font-medium"
						>{t('natmap.field_forward_congestion')}</span
					>
					<input
						type="text"
						class="input input-bordered w-full"
						bind:value={draft.forward_congestion}
						disabled={!writable}
						placeholder="cubic"
					/>
				</label>
			{/if}
		{/if}

		<label class="form-control w-full">
			<span class="mb-1 block text-sm font-medium">{t('natmap.field_notify_script')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={draft.notify_script}
				disabled={!writable}
				placeholder="/usr/local/bin/natmap-notify.sh"
				data-testid="natmap-field-notify"
			/>
			<span class="text-base-content/75 mt-1 block text-xs">{t('natmap.notify_help')}</span>
		</label>

		<div class="flex flex-wrap gap-4 pt-1">
			<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					bind:checked={draft.log_stdout}
					disabled={!writable}
				/>
				<span>{t('natmap.field_log_stdout')}</span>
			</label>
			<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
				<input
					type="checkbox"
					class="checkbox checkbox-sm"
					bind:checked={draft.log_stderr}
					disabled={!writable}
				/>
				<span>{t('natmap.field_log_stderr')}</span>
			</label>
		</div>
	</div>
	{#snippet actions()}
		<button type="button" class="btn" onclick={() => (open = false)} data-testid="natmap-cancel"
			>{t('natmap.cancel')}</button
		>
		{#if writable}
			<button
				type="button"
				class="btn btn-primary"
				onclick={saveDialog}
				data-testid="natmap-done">{t('natmap.done')}</button
			>
		{/if}
	{/snippet}
</Modal>
