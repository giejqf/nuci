<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → E-MailRelay: the service, its instances (uci emailrelay) and the
	private files they use. Credentials and messages never reach the browser.
-->
<script lang="ts">
	import { Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		formatBytes,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		SectionList,
		ServiceControls,
		Stat,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { emailApi, fileRoles, type Action, type Status } from './api';
	import InstanceEditor from './InstanceEditor.svelte';
	import { connection, sectionName } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(emailApi(host));
	const canUpload = $derived(host.hasAccess('nuci-email-files', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let pruning = $state(false);

	const working = $derived(busy || uci.busy || !!st?.job.running);
	/** Uploads that only a staged change refers to must not be deleted. */
	const stagedFiles = $derived(
		uci
			.sections('emailrelay', 'emailrelay')
			.some((s) =>
				fileRoles.some(
					(key) =>
						uci.get('emailrelay', s['.name'], key) !==
						uci.getBase('emailrelay', s['.name'], key),
				),
			),
	);
	/** Port and folders of their own, so a new instance does not collide. */
	const next = $derived.by(() => {
		let n = 1;
		while (uci.getSection('emailrelay', `instance${n}`)) n++;
		return n;
	});

	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const infoOf = (name: string) => st?.instances.find((i) => i.name === name);
	const count = (n: number) => new Intl.NumberFormat(host.locale).format(n);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}
	onMount(() => {
		host.uci.load('emailrelay').catch((e) => (loadError = message(e)));
		return poll(refresh, 3000);
	});

	async function attempt(work: () => Promise<unknown>) {
		busy = true;
		try {
			await work();
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: Action) => attempt(() => api.service(action));
	const prune = () =>
		attempt(async () => {
			const { removed } = await api.prune();
			toasts.success(t('email.pruned', { count: count(removed) }));
			pruning = false;
		});
</script>

{#if !host.uci.canWrite('emailrelay')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error || loadError}<Alert kind="error">{error || loadError}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('email.help')}>
	{#if st}
		<ServiceControls
			testid="email"
			running={st.running}
			enabled={st.boot}
			canControl={host.hasAccess('nuci-app-email', 'write')}
			busy={working}
			blocked={!st.config_valid}
			rc={st.job.rc}
			onaction={(action) => run(action as Action)}
		>
			{#snippet badges()}
				{#if st?.version}<Badge mono>{st.version}</Badge>{/if}
			{/snippet}
		</ServiceControls>
		{#if !st.tls}<Alert kind="warning">{t('email.tls_unavailable')}</Alert>{/if}
		{#if !st.config_valid}
			<Alert kind="warning" testid="email-invalid">{t('email.invalid_config')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Section title={t('email.instances')} description={t('email.instances_help')}>
	{#if uci.isLoaded('emailrelay')}
		<SectionList
			config="emailrelay"
			type="emailrelay"
			testid="email-instances"
			columns={[
				{ option: '.name', label: t('email.name') },
				{ option: 'mode', label: t('email.field.mode') },
				{ option: 'port', label: t('email.connection'), mono: true },
				{ option: 'enabled', label: t('email.state') },
				{ option: 'spool_dir', label: t('email.messages') },
			]}
			named={{
				label: t('email.name'),
				validate: sectionName,
				suggest: () => `instance${next}`,
			}}
			defaults={{
				enabled: '0',
				mode: 'server',
				port: String(2524 + next),
				smtp_server_interface: ['127.0.0.1'],
				spool_dir: `/var/spool/emailrelay-instance${next}`,
				delivery_dir: `/var/spool/emailrelay-instance${next}/in`,
			}}
			addLabel={t('email.add')}
			editTitle={t('email.instance')}
			empty={t('email.instances_empty')}
		>
			{#snippet cell(c, name)}
				{@const get = (option: string) => uci.get('emailrelay', name, option)}
				{#if c.option === '.name'}{name}
				{:else if c.option === 'mode'}{t(`email.mode.${get('mode') ?? 'server'}`)}
				{:else if c.option === 'port'}{connection(get)}
				{:else if c.option === 'enabled'}{@render state(name)}
				{:else}{@render queue(name)}{/if}
			{/snippet}
			{#snippet editor(name)}
				<InstanceEditor
					{host}
					{name}
					files={infoOf(name)?.files}
					canUpload={canUpload && !working}
					onupload={refresh}
				/>
			{/snippet}
		</SectionList>
	{:else if !loadError}
		<Loading />
	{/if}
</Section>

{#if canUpload && st?.managed_files}
	<Section title={t('email.uploads')} description={t('email.uploads_help')}>
		<dl><Stat label={t('email.file_count')}>{count(st.managed_files)}</Stat></dl>
		<div>
			<Button
				icon={Trash2}
				disabled={working || stagedFiles}
				onclick={() => (pruning = true)}
				testid="email-prune">{t('email.prune')}</Button
			>
		</div>
		{#if stagedFiles}<Alert>{t('email.prune_staged')}</Alert>{/if}
	</Section>
{/if}

<Modal bind:open={pruning} title={t('email.prune')} locked={working} testid="email-prune-modal">
	<p class="text-sm">{t('email.prune_confirm')}</p>
	{#snippet actions()}
		<Button kind="ghost" disabled={working} onclick={() => (pruning = false)}
			>{t('ui.cancel')}</Button
		>
		<Button kind="danger" busy={working} onclick={prune} testid="email-prune-confirm"
			>{t('ui.delete')}</Button
		>
	{/snippet}
</Modal>

{#snippet state(name: string)}
	{@const i = infoOf(name)}
	{@const enabled = uci.get('emailrelay', name, 'enabled') === '1'}
	<div class="flex flex-col items-start gap-1 max-md:items-end">
		<Badge
			kind={i?.running ? 'success' : enabled ? 'warning' : 'neutral'}
			testid="email-{name}-state"
			>{t(
				i?.running
					? 'ui.service.running'
					: enabled
						? 'ui.service.stopped'
						: 'email.disabled',
			)}</Badge
		>
		{#if i?.enabled && !i.config_valid}
			<span class="text-error text-xs">{t('email.incomplete')}</span>
		{/if}
		{#if i?.enabled && i.exit_code}
			<span class="text-error text-xs">{t('email.exit', { code: i.exit_code })}</span>
		{/if}
	</div>
{/snippet}

{#snippet queue(name: string)}
	{@const cmdline = uci.get('emailrelay', name, 'mode') === 'cmdline'}
	{@const q = cmdline ? undefined : infoOf(name)?.queue}
	{#if q}
		<div
			class="flex flex-col items-start gap-1 max-md:items-end"
			data-testid="email-{name}-queue"
		>
			<span
				>{t(q.truncated ? 'email.queued_more' : 'email.queued', {
					count: count(q.queued + q.busy),
					size: formatBytes(q.bytes),
				})}</span
			>
			{#if q.failed}
				<Badge kind="error">{t('email.failed', { count: count(q.failed) })}</Badge>
			{/if}
		</div>
	{:else}—{/if}
{/snippet}
