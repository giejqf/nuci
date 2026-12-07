<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Modal, Section, TextField, getNuciContext, poll } from '@nuci/ui';
	import { lxcApi, type Action, type Configuration, type Job, type Status } from './api';
	import { actions, parseImages, validName, validServer, validThreshold } from './model';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(lxcApi(host));
	const writable = $derived(host.uci.canWrite('lxc'));
	let status = $state<Status | null>(null);
	let catalog = $state<Job | null>(null);
	let job = $state<Job | null>(null);
	const canManage = $derived(writable && job !== null);
	let busy = $state(false);
	let error = $state('');
	let section = $derived(uci.sections('lxc', 'lxc')[0]);
	let name = $state('');
	let distribution = $state('');
	let release = $state('');
	let variant = $state('default');
	let images = $derived(parseImages(catalog?.log ?? ''));
	let pending = $state<{ name: string; action: Action } | null>(null);
	let confirmOpen = $state(false);
	let editOpen = $state(false);
	let editName = $state('');
	let configuration = $state<Configuration | null>(null);
	let configText = $state('');

	async function refresh() {
		try {
			status = await api.status();
			if (writable) {
				try {
					const details = await api.details();
					catalog = details.catalog;
					job = details.job;
				} catch (e) {
					catalog = null;
					job = null;
					if (!(e instanceof Error && 'isPermissionDenied' in e && e.isPermissionDenied))
						throw e;
				}
			}
		} catch (e) {
			error = String(e);
		}
	}

	onMount(() => {
		void host.uci
			.load('lxc')
			.then(refresh)
			.catch((e) => (error = String(e)));
		return poll(refresh, 4000);
	});

	async function run(operation: () => Promise<unknown>) {
		busy = true;
		error = '';
		try {
			await operation();
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}

	function request(name: string, action: Action) {
		if (action === 'destroy' || action === 'reboot') {
			pending = { name, action };
			confirmOpen = true;
		} else {
			void run(() => api.action(name, action));
		}
	}

	function confirm() {
		const choice = pending;
		confirmOpen = false;
		if (choice) void run(() => api.action(choice.name, choice.action));
	}

	async function edit(name: string) {
		await run(async () => {
			configuration = await api.configGet(name);
			configText = configuration.text;
			editName = name;
			editOpen = true;
		});
	}

	function saveConfig() {
		const saved = configuration;
		if (!saved) return;
		void run(async () => {
			await api.configSet(editName, configText, saved.revision);
			editOpen = false;
		});
	}
</script>

<Section title={t('lxc.nav')} description={t('lxc.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if status && !canManage}<p>{t('lxc.read_only')}</p>{/if}
	{#if status}
		<p data-testid="lxc-ready">
			{t('lxc.storage', { path: status.storage ?? t('lxc.unavailable') })}
		</p>
		<div class="overflow-x-auto">
			<table class="table">
				<thead
					><tr>
						<th scope="col">{t('lxc.name')}</th>
						<th scope="col">{t('lxc.state')}</th>
						<th scope="col">{t('lxc.actions')}</th>
					</tr></thead
				><tbody>
					{#each status.containers as row (row.name)}
						<tr data-testid={`lxc-row-${row.name}`}>
							<th scope="row">{row.name}</th>
							<td>{t(`lxc.state_${row.state}`)}</td>
							<td>
								<div class="flex flex-wrap gap-2">
									{#each actions(row.state) as action (action)}
										<button
											type="button"
											class="btn btn-xs"
											disabled={!canManage || busy || status.job.running}
											onclick={() => request(row.name, action)}
											data-testid={`lxc-${action}-${row.name}`}
											>{t(`lxc.${action}`)}</button
										>
									{/each}
									<button
										type="button"
										class="btn btn-xs"
										disabled={!canManage ||
											busy ||
											status.job.running ||
											row.state !== 'STOPPED'}
										onclick={() => edit(row.name)}
										data-testid={`lxc-edit-${row.name}`}>{t('lxc.edit')}</button
									>
								</div>
							</td>
						</tr>
					{:else}<tr><td colspan="3">{t('lxc.empty')}</td></tr>{/each}
				</tbody>
			</table>
		</div>
		{#if status.job.running}<p role="status">{t('lxc.working')}</p>{/if}
		{#if job?.rc}<p role="alert">{t('lxc.failed', { code: job.rc })}</p>{/if}
		{#if job?.log}<pre class="whitespace-pre-wrap text-xs">{job.log}</pre>{/if}
	{/if}
</Section>

<Section title={t('lxc.create')} description={t('lxc.images_help')}>
	<div class="grid gap-3 sm:grid-cols-2">
		<TextField
			label={t('lxc.name')}
			bind:value={name}
			readonly={!canManage}
			testid="lxc-name"
		/>
		<TextField
			label={t('lxc.distribution')}
			bind:value={distribution}
			readonly={!canManage}
			testid="lxc-distribution"
		/>
		<TextField
			label={t('lxc.release')}
			bind:value={release}
			readonly={!canManage}
			testid="lxc-release"
		/>
		<TextField
			label={t('lxc.variant')}
			bind:value={variant}
			readonly={!canManage}
			testid="lxc-variant"
		/>
	</div>
	<button
		type="button"
		class="btn btn-sm mt-3"
		disabled={!canManage || busy || catalog?.running || !status?.settings_valid}
		onclick={() => run(() => api.catalog())}
		data-testid="lxc-catalog">{t('lxc.catalog')}</button
	>
	{#if catalog?.running}<p role="status">{t('lxc.working')}</p>{/if}
	{#if catalog?.rc}<p role="alert">{t('lxc.failed', { code: catalog.rc })}</p>{/if}
	{#if images.length}
		<label class="fieldset">
			<span class="fieldset-legend">{t('lxc.image')}</span>
			<select
				class="select"
				onchange={(event) => {
					const image = images[Number(event.currentTarget.value)];
					if (image) ({ distribution, release, variant } = image);
				}}
			>
				<option value="" disabled selected>{t('lxc.image')}</option>
				{#each images as image, i (i)}
					<option value={i}>{image.distribution} {image.release} {image.variant}</option>
				{/each}
			</select>
		</label>
	{/if}
	<button
		type="button"
		class="btn btn-primary btn-sm mt-3"
		disabled={!canManage ||
			busy ||
			status?.job.running ||
			!status?.storage ||
			!status.settings_valid ||
			![name, distribution, release, variant].every(validName)}
		onclick={() => run(() => api.create(name, { distribution, release, variant }))}
		data-testid="lxc-create">{t('lxc.create')}</button
	>
</Section>

{#if section}
	<Section title={t('lxc.settings')} description={t('lxc.settings_help')}>
		<TextField
			label={t('lxc.repository')}
			uci={`lxc.${section['.name']}.url`}
			validate={(v) => (validServer(v) ? null : 'lxc.invalid_server')}
			testid="lxc-repository"
		/>
		<TextField
			label={t('lxc.space')}
			uci={`lxc.${section['.name']}.min_space`}
			validate={(v) => (validThreshold(v) ? null : 'lxc.invalid_threshold')}
		/>
		<TextField
			label={t('lxc.temp')}
			uci={`lxc.${section['.name']}.min_temp`}
			validate={(v) => (validThreshold(v) ? null : 'lxc.invalid_threshold')}
		/>
	</Section>
{/if}

<Modal bind:open={confirmOpen} title={t('lxc.confirm')} testid="lxc-confirm">
	{#if pending}<p>
			{t(pending.action === 'destroy' ? 'lxc.confirm_destroy' : 'lxc.confirm_reboot', {
				name: pending.name,
			})}
		</p>{/if}
	{#snippet actions()}
		<button type="button" class="btn" onclick={() => (confirmOpen = false)}
			>{t('lxc.cancel')}</button
		>
		<button
			type="button"
			class="btn btn-primary"
			onclick={confirm}
			data-testid="lxc-confirm-action">{t('lxc.confirm')}</button
		>
	{/snippet}
</Modal>

<Modal bind:open={editOpen} title={t('lxc.edit')} testid="lxc-config">
	{#if editOpen}
		<p>{t('lxc.config_help')}</p>
		{#if error}<p role="alert" class="text-error">{error}</p>{/if}
		<label class="fieldset"
			><span class="fieldset-legend">{editName}</span>
			<textarea
				class="textarea w-full font-mono"
				rows="14"
				bind:value={configText}
				data-testid="lxc-config-text"></textarea>
		</label>
	{/if}
	{#snippet actions()}
		<button type="button" class="btn" onclick={() => (editOpen = false)}
			>{t('lxc.cancel')}</button
		>
		<button
			type="button"
			class="btn btn-primary"
			disabled={busy ||
				!configText.trim() ||
				new TextEncoder().encode(configText).length > 8192}
			onclick={saveConfig}
			data-testid="lxc-config-save">{t('lxc.save')}</button
		>
	{/snippet}
</Modal>
