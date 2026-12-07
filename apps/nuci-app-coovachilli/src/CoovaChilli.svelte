<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext, UciValue } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, TextField, Select, Modal, poll } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { coovachilliApi, type Status, type Action } from './api';
	import { fields, groups, choices, nameOk, invalid, managedHook } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(coovachilliApi(host)),
		canEdit = $derived(host.uci.canWrite('chilli')),
		canRun = $derived(host.hasAccess('nuci-app-coovachilli', 'write'));
	let st = $state<Status | null>(null),
		selected = $state(''),
		error = $state(''),
		busy = $state(false),
		open = $state(false),
		editing = $state<string | null>(null),
		name = $state(''),
		group = $state('general'),
		values = $state<Record<string, string>>(Object.fromEntries(fields.map((f) => [f.key, '']))),
		dialogError = $state('');
	const working = $derived(busy || uci.busy || !!st?.job.running);
	const scalar = (v: unknown) =>
		Array.isArray(v) ? v.join(',') : typeof v === 'string' ? v : '';
	async function refresh() {
		try {
			st = await api.status(selected);
			if (!selected && st.instances.length) selected = st.instances[0]!.id;
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('chilli').catch((e: unknown) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function run(a: Action) {
		busy = true;
		try {
			await api.service(a);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function client(mac: string, a: 'authorize' | 'logout') {
		busy = true;
		try {
			await api.client(selected, mac, a);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function edit(id: string | null) {
		editing = id;
		name = id ?? '';
		group = 'general';
		const s = id ? uci.getSection('chilli', id) : undefined;
		values = Object.fromEntries(
			fields.map((f) => {
				let v = scalar(s?.[f.key]);
				if (canEdit) v = managedHook(f.key, v);
				if (f.kind === 'bool') v = v === 'true' ? '1' : v === 'false' ? '0' : v;
				return [f.key, v];
			}),
		);
		if (!id) {
			values.disabled = '1';
			values.ipup = '/usr/libexec/nuci/coovachilli-up';
			values.ipdown = '/usr/libexec/nuci/coovachilli-down';
		}
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		if (!nameOk(name) || (name !== editing && uci.getSection('chilli', name))) {
			dialogError = t('coovachilli.invalid_name');
			return;
		}
		const key = invalid(values);
		if (key) {
			dialogError = t('coovachilli.invalid', { field: t(`coovachilli.field_${key}`) });
			return;
		}
		const options: Record<string, UciValue> = {};
		const old = editing ? uci.getSection('chilli', editing) : undefined;
		for (const [k, v] of Object.entries(old ?? {}))
			if (!k.startsWith('.') && (typeof v === 'string' || Array.isArray(v))) options[k] = v;
		for (const f of fields) {
			if (values[f.key]) options[f.key] = values[f.key]!;
			else delete options[f.key];
		}
		if (!editing || editing !== name) {
			if (editing) uci.remove('chilli', editing);
			uci.add('chilli', 'chilli', name, options);
		} else for (const f of fields) uci.set('chilli', editing, f.key, values[f.key] || null);
		open = false;
	}
</script>

<Section title={t('coovachilli.nav')} description={t('coovachilli.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}{#if !canEdit}<p>
			{t('coovachilli.read_only')}
		</p>{/if}
	<p>{t('coovachilli.guard_help')}</p>
	{#if st}<div class="flex flex-wrap gap-2">
			<span class="badge" data-testid="cc-running"
				>{t(st.running ? 'coovachilli.running' : 'coovachilli.stopped')}</span
			><span class="badge" data-testid="cc-boot"
				>{t(st.boot ? 'coovachilli.boot_on' : 'coovachilli.boot_off')}</span
			>
		</div>
		{#if !st.config_valid}<p role="status">{t('coovachilli.invalid_config')}</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'reload', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun || working}
					onclick={() => run(a as Action)}
					data-testid={`cc-${a}`}>{t(`coovachilli.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert">{t('coovachilli.failed', { code: st.job.rc })}</p>{/if}{/if}
</Section>
<Section title={t('coovachilli.instances')} description={t('coovachilli.list_help')}>
	<div data-testid="cc-config">
		<button
			type="button"
			class="btn btn-sm"
			disabled={!canEdit || working}
			onclick={() => edit(null)}
			data-testid="cc-add">{t('coovachilli.add')}</button
		>
		<div class="overflow-x-auto">
			<table class="table">
				<thead
					><tr
						><th>{t('coovachilli.instance')}</th><th>{t('coovachilli.field_dhcpif')}</th
						><th>{t('coovachilli.field_tundev')}</th><th>{t('coovachilli.edit')}</th
						></tr
					></thead
				><tbody>
					{#each uci.sections('chilli', 'chilli') as s, i (s['.name'])}<tr
							data-testid={`cc-row-${s['.name']}`}
							><td>{s['.name']}</td><td>{scalar(s.dhcpif || s.network)}</td><td
								>{scalar(s.tundev)}</td
							><td
								><button
									type="button"
									class="btn btn-xs"
									onclick={() => edit(s['.name'])}
									data-testid={i === 0
										? 'cc-first-edit'
										: `cc-edit-${s['.name']}`}
									>{t(canEdit ? 'coovachilli.edit' : 'coovachilli.view')}</button
								><button
									type="button"
									class="btn btn-xs"
									disabled={!canEdit || working}
									onclick={() => uci.remove('chilli', s['.name'])}
									data-testid={`cc-remove-${s['.name']}`}
									>{t('coovachilli.remove')}</button
								></td
							></tr
						>{:else}<tr><td colspan="4">{t('coovachilli.empty')}</td></tr>{/each}
				</tbody>
			</table>
		</div>
	</div>
</Section>
<Section title={t('coovachilli.sessions')}>
	<Select
		label={t('coovachilli.instance')}
		bind:value={selected}
		options={(st?.instances ?? []).map((s) => ({ value: s.id, label: s.id }))}
		testid="cc-instance"
	/>
	<div class="overflow-x-auto">
		<table class="table">
			<thead
				><tr
					><th>{t('coovachilli.mac_address')}</th><th>{t('coovachilli.address')}</th><th
						>{t('coovachilli.state')}</th
					><th>{t('coovachilli.username')}</th><th>{t('coovachilli.authorize')}</th></tr
				></thead
			><tbody>
				{#each st?.instances.find((i) => i.id === selected)?.clients ?? [] as c (c.mac)}<tr
						data-testid={`cc-client-${c.mac}`}
						><td>{c.mac}</td><td>{c.ip}</td><td data-testid="cc-client-state"
							>{c.state}</td
						><td>{c.username}</td><td
							><button
								type="button"
								class="btn btn-xs"
								disabled={!canRun || working || c.authenticated}
								onclick={() => client(c.mac, 'authorize')}
								data-testid="cc-authorize">{t('coovachilli.authorize')}</button
							><button
								type="button"
								class="btn btn-xs"
								disabled={!canRun || working || !c.authenticated}
								onclick={() => client(c.mac, 'logout')}
								data-testid="cc-logout">{t('coovachilli.logout')}</button
							></td
						></tr
					>{:else}<tr><td colspan="5">{t('coovachilli.empty')}</td></tr>{/each}
			</tbody>
		</table>
	</div>
	{#if st?.instances.find((i) => i.id === selected)?.truncated}<p>
			{t('coovachilli.truncated')}
		</p>{/if}
</Section>
<Modal bind:open title={t('coovachilli.editor')} testid="cc-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	<TextField
		label={t('coovachilli.name')}
		bind:value={name}
		readonly={!canEdit}
		testid="cc-name"
	/>
	<Select
		label={t('coovachilli.group')}
		bind:value={group}
		options={groups.map((value) => ({ value, label: t(`coovachilli.${value}`) }))}
		testid="cc-group"
	/>
	{#each fields.filter((f) => f.group === group) as f (f.key)}
		{#if choices[f.kind]}<Select
				label={t(`coovachilli.field_${f.key}`)}
				bind:value={values[f.key]}
				options={choices[f.kind]!.map((value) => ({
					value,
					label:
						f.kind === 'bool'
							? t(
									value === ''
										? 'coovachilli.default'
										: value === '1'
											? 'coovachilli.on'
											: 'coovachilli.off',
								)
							: value || t('coovachilli.default'),
				}))}
				readonly={!canEdit}
				testid={`cc-field-${f.key}`}
			/>
		{:else}<TextField
				label={t(`coovachilli.field_${f.key}`)}
				bind:value={values[f.key]}
				type={f.kind === 'secret' ? 'password' : 'text'}
				autocomplete={f.kind === 'secret' ? 'new-password' : undefined}
				readonly={!canEdit}
				testid={`cc-field-${f.key}`}
			/>{/if}
	{/each}
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="cc-cancel">{t('coovachilli.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="cc-done"
			>{t('coovachilli.done')}</button
		>{/snippet}
</Modal>
