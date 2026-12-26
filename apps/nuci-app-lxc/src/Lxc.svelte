<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → LXC containers: the router's native LXC tools and image downloads (uci lxc). -->
<script lang="ts">
	import {
		CirclePause,
		CirclePlay,
		Pencil,
		Play,
		Plus,
		RefreshCw,
		RotateCw,
		Square,
		Trash2,
	} from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Fields,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		Select,
		TextArea,
		TextField,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import {
		lxcApi,
		type Action,
		type Catalog,
		type Configuration,
		type Job,
		type Status,
	} from './api';
	import {
		actions,
		configText,
		containerName,
		imageKey,
		imagePart,
		server,
		threshold,
	} from './model';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(lxcApi(host));

	const ICONS = {
		start: Play,
		stop: Square,
		reboot: RotateCw,
		freeze: CirclePause,
		unfreeze: CirclePlay,
		destroy: Trash2,
	};

	let status = $state<Status | null>(null);
	/** Only root gets these: they show that containers can be managed. */
	let job = $state<Job | null>(null);
	let catalog = $state<Catalog | null>(null);
	let error = $state('');
	let busy = $state(false);

	let name = $state('');
	let distribution = $state('');
	let release = $state('');
	let variant = $state('default');

	let deleting = $state('');
	let confirmOpen = $state(false);

	let editing = $state('');
	let editorOpen = $state(false);
	let configuration = $state<Configuration | null>(null);
	let text = $state('');
	let editorError = $state('');

	const writable = $derived(host.uci.canWrite('lxc'));
	const canManage = $derived(writable && job !== null);
	const working = $derived(busy || !!status?.job.running);
	const section = $derived(uci.sections('lxc', 'lxc')[0]?.['.name']);
	const names = $derived((status?.containers ?? []).map((c) => c.name));
	const images = $derived(catalog?.images ?? []);
	const chosen = $derived(imageKey({ distribution, release, variant }));
	const complete = $derived(
		!!name &&
			!containerName(names)(name) &&
			[distribution, release, variant].every((v) => v && !imagePart(v)),
	);

	const message = (e: unknown) => String((e as Error).message ?? e);

	/** Null for an account that is not root. */
	async function details() {
		if (!writable) return null;
		try {
			return await api.details();
		} catch (e) {
			if ((e as { isPermissionDenied?: boolean }).isPermissionDenied) return null;
			throw e;
		}
	}

	async function refresh() {
		try {
			const [next, more] = await Promise.all([api.status(), details()]);
			status = next;
			job = more?.job ?? null;
			catalog = more?.catalog ?? null;
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('lxc').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function run(operation: () => Promise<unknown>) {
		busy = true;
		try {
			await operation();
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	function choose(key: string) {
		const image = images.find((i) => imageKey(i) === key);
		if (image) ({ distribution, release, variant } = image);
	}

	const create = () =>
		run(async () => {
			await api.create(name, { distribution, release, variant });
			name = '';
		});

	function destroy() {
		confirmOpen = false;
		void run(() => api.action(deleting, 'destroy'));
	}

	const edit = (container: string) =>
		run(async () => {
			configuration = await api.configGet(container);
			text = configuration.text;
			editing = container;
			editorError = '';
			editorOpen = true;
		});

	async function save() {
		if (!configuration) return;
		busy = true;
		try {
			await api.configSet(editing, text, configuration.revision);
			editorOpen = false;
			toasts.success(t('lxc.config_saved', { name: editing }));
		} catch (e) {
			// The dialog stays open: the text would be lost.
			editorError = message(e);
		} finally {
			busy = false;
		}
	}

	const kind = (state: string) =>
		state === 'RUNNING' ? 'success' : state === 'STOPPED' ? 'neutral' : 'info';
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>
{:else if status && !canManage}<Alert testid="lxc-root-only">{t('lxc.root_only')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('lxc.containers')} description={t('lxc.help')}>
	{#if status}
		{#if !status.storage}
			<Alert kind="warning" testid="lxc-no-storage">{t('lxc.no_storage')}</Alert>
		{/if}
		<DataTable
			testid="lxc-containers"
			rows={status.containers}
			rowKey={(c) => c.name}
			rowTestid={(c) => `lxc-row-${c.name}`}
			columns={[
				{ key: 'name', label: t('lxc.name') },
				{ key: 'state', label: t('lxc.state') },
				{ key: 'actions', label: '', align: 'right' },
			]}
			empty={t('lxc.empty')}
		>
			{#snippet cell(c, column)}
				{#if column.key === 'name'}{c.name}
				{:else if column.key === 'state'}
					<Badge kind={kind(c.state)}>{t(`lxc.state_${c.state}`)}</Badge>
				{:else if canManage}
					<div class="flex justify-end gap-1">
						{#each actions(c.state) as action (action)}
							<Button
								kind="ghost"
								size="xs"
								icon={ICONS[action]}
								label={t(`lxc.${action}`, { name: c.name })}
								disabled={working}
								onclick={() => run(() => api.action(c.name, action as Action))}
								testid="lxc-{action}-{c.name}"
							/>
						{/each}
						{#if c.state === 'STOPPED'}
							<Button
								kind="ghost"
								size="xs"
								icon={Pencil}
								label={t('ui.edit_entry', { name: c.name })}
								disabled={working}
								onclick={() => edit(c.name)}
								testid="lxc-edit-{c.name}"
							/>
							<Button
								kind="ghost-danger"
								size="xs"
								icon={Trash2}
								label={t('ui.delete_entry', { name: c.name })}
								disabled={working}
								onclick={() => {
									deleting = c.name;
									confirmOpen = true;
								}}
								testid="lxc-destroy-{c.name}"
							/>
						{/if}
					</div>
				{/if}
			{/snippet}
		</DataTable>
		{#if status.storage}
			<p class="text-base-content/70 text-sm">
				{t('lxc.storage')} <span class="font-mono wrap-anywhere">{status.storage}</span>
			</p>
		{/if}
		{#if status.job.running}<Alert testid="lxc-working">{t('lxc.working')}</Alert>
		{:else if status.job.rc}
			<Alert kind="error" testid="lxc-failed"
				>{t('lxc.failed', { code: status.job.rc })}</Alert
			>
		{/if}
		{#if job?.log}
			<Output text={job.log} label={t('lxc.output')} testid="lxc-output" />
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if canManage}
	<Section title={t('lxc.create')} description={t('lxc.create_help')}>
		{#if status && !status.settings_valid}
			<Alert kind="warning" testid="lxc-invalid">{t('lxc.settings_invalid')}</Alert>
		{/if}
		{#if catalog?.rc}
			<Alert kind="error" testid="lxc-catalog-failed">{t('lxc.catalog_failed')}</Alert>
			{#if catalog.log}<Output text={catalog.log} label={t('lxc.output')} />{/if}
		{/if}
		<Fields>
			<TextField
				label={t('lxc.name')}
				bind:value={name}
				placeholder="web"
				validate={containerName(names)}
				testid="lxc-name"
			/>
			<Select
				label={t('lxc.image')}
				value={images.some((i) => imageKey(i) === chosen) ? chosen : ''}
				options={images.map((i) => ({ value: imageKey(i), label: imageKey(i) }))}
				placeholder={t(images.length ? 'lxc.choose_image' : 'lxc.no_images')}
				readonly={!images.length}
				description={t('lxc.image_help')}
				onchange={choose}
				testid="lxc-image"
			/>
		</Fields>
		<Fields columns={3}>
			<TextField
				label={t('lxc.distribution')}
				bind:value={distribution}
				placeholder="alpine"
				validate={imagePart}
				testid="lxc-distribution"
			/>
			<TextField
				label={t('lxc.release')}
				bind:value={release}
				placeholder="3.22"
				validate={imagePart}
				testid="lxc-release"
			/>
			<TextField
				label={t('lxc.variant')}
				bind:value={variant}
				placeholder="default"
				validate={imagePart}
				testid="lxc-variant"
			/>
		</Fields>
		<div class="flex flex-wrap justify-end gap-2">
			<Button
				icon={RefreshCw}
				busy={catalog?.running}
				disabled={busy || !status?.settings_valid}
				onclick={() => run(() => api.catalog())}
				testid="lxc-catalog">{t('lxc.catalog')}</Button
			>
			<Button
				kind="primary"
				icon={Plus}
				disabled={working || !complete || !status?.storage || !status.settings_valid}
				onclick={create}
				testid="lxc-create">{t('lxc.create')}</Button
			>
		</div>
	</Section>
{/if}

{#if section}
	<Section title={t('lxc.settings')} description={t('lxc.settings_help')}>
		<TextField
			label={t('lxc.repository')}
			uci="lxc.{section}.url"
			placeholder="images.linuxcontainers.org"
			description={t('lxc.repository_help')}
			validate={server}
			testid="lxc-repository"
		/>
		<Fields>
			<TextField
				label={t('lxc.space')}
				uci="lxc.{section}.min_space"
				placeholder="100000"
				validate={threshold}
				testid="lxc-space"
			/>
			<TextField
				label={t('lxc.temp')}
				uci="lxc.{section}.min_temp"
				placeholder="100000"
				validate={threshold}
				testid="lxc-temp"
			/>
		</Fields>
	</Section>
{/if}

<Modal bind:open={confirmOpen} title={t('lxc.delete_title')} testid="lxc-confirm">
	<p>{t('lxc.delete_help', { name: deleting })}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirmOpen = false)} testid="lxc-confirm-cancel"
			>{t('ui.cancel')}</Button
		>
		<Button kind="danger" onclick={destroy} testid="lxc-confirm-action">{t('ui.delete')}</Button
		>
	{/snippet}
</Modal>

<Modal bind:open={editorOpen} title={t('lxc.config_title', { name: editing })} testid="lxc-config">
	<p>{t('lxc.config_help')}</p>
	{#if editorError}<Alert kind="error" testid="lxc-config-error">{editorError}</Alert>{/if}
	<TextArea
		label={t('lxc.config')}
		bind:value={text}
		rows={16}
		validate={configText}
		testid="lxc-config-text"
	/>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (editorOpen = false)}>{t('ui.cancel')}</Button>
		<Button
			kind="primary"
			{busy}
			disabled={configText(text) !== null || text === configuration?.text}
			onclick={save}
			testid="lxc-config-save">{t('lxc.save')}</Button
		>
	{/snippet}
</Modal>
