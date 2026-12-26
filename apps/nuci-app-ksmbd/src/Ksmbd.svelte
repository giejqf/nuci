<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Network shares: the ksmbd SMB server, its shares and settings
	(uci ksmbd, staged in the host; an apply restarts a running server and
	disconnects its clients) and the template its init script fills in, which
	is saved directly.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		Fields,
		getNuciContext,
		ListField,
		Loading,
		poll,
		Section,
		SectionList,
		ServiceControls,
		Stat,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { ksmbdApi, type Action, type Info, type Status, type Template } from './api';
	import {
		defaults,
		description,
		mask,
		MAX_SHARES,
		shareName,
		sharePath,
		templateText,
		users,
		workgroup,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(ksmbdApi(host));

	let st = $state<Status | null>(null);
	let info = $state<Info | null>(null);
	let error = $state('');
	let busy = $state(false);
	let template = $state<Template | null>(null);
	let text = $state('');

	const writable = $derived(host.uci.canWrite('ksmbd'));
	const canControl = $derived(host.hasAccess('nuci-app-ksmbd', 'write'));
	const message = (e: unknown) => String((e as Error)?.message ?? e);
	const loaded = $derived(uci.isLoaded('ksmbd'));
	const globals = $derived(loaded ? uci.sections('ksmbd', 'globals')[0]?.['.name'] : undefined);

	// One option with the networks separated by spaces.
	const networks = $derived.by(() => {
		const v = globals ? uci.get('ksmbd', globals, 'interface') : undefined;
		return Array.isArray(v)
			? v
			: String(v ?? '')
					.split(/\s+/)
					.filter(Boolean);
	});
	const DATA_FS = /^(ext[234]|vfat|exfat|ntfs3?|btrfs|xfs|f2fs|fuseblk|nfs4?|cifs|hfsplus)$/;
	const storage = $derived(
		(info?.mounts ?? [])
			.filter((m) => DATA_FS.test(m.type) && !['/rom', '/overlay', '/boot'].includes(m.path))
			.map((m) => m.path),
	);
	const missing = $derived((st?.shares ?? []).filter((s) => s.path && !s.exists));
	const moduleMismatch = $derived(
		!!info?.kernel && !!info.module_version && info.kernel !== info.module_version,
	);
	const shareOf = (id: string) => String(uci.get('ksmbd', id, 'name') ?? id);

	const uniqueName = (id: string) => (v: string) => {
		const others = uci.sections('ksmbd', 'share').filter((s) => s['.name'] !== id);
		if (others.some((s) => String(s.name ?? '').toLowerCase() === v.toLowerCase()))
			return 'ksmbd.duplicate';
		return others.length >= MAX_SHARES ? 'ksmbd.share_limit' : null;
	};

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('ksmbd').catch((e: unknown) => (error = message(e)));
		api.info()
			.then((v) => (info = v))
			.catch((e: unknown) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function act(call: () => Promise<unknown>) {
		busy = true;
		try {
			await call();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction) =>
		act(async () => {
			await api.service(action as Action);
			await refresh();
		});
	const loadTemplate = () =>
		act(async () => {
			template = await api.templateGet();
			text = template.text;
		});
	const saveTemplate = () =>
		act(async () => {
			template = await api.templateSet(text, template!.revision);
			text = template.text;
			toasts.success(t('ksmbd.saved'));
		});
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('ksmbd.help')}>
	{#if st}
		<ServiceControls
			testid="ksmbd"
			running={st.running}
			enabled={st.boot}
			{canControl}
			busy={busy || uci.busy || st.job.running}
			blocked={st.errors.length > 0}
			rc={st.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if info?.version}<Badge mono>ksmbd {info.version}</Badge>{/if}
			{/snippet}
		</ServiceControls>
		{#if st.custom}<Alert kind="warning" testid="ksmbd-custom">{t('ksmbd.custom')}</Alert>{/if}
		{#if moduleMismatch}
			<Alert kind="warning"
				>{t('ksmbd.module_mismatch', {
					kernel: info!.kernel,
					module: info!.module_version,
				})}</Alert
			>
		{/if}
		{#each st.errors as issue, i (i)}
			<Alert kind="error" testid="ksmbd-issue"
				>{issue.id ? `${shareOf(issue.id)}: ` : ''}{t('ksmbd.invalid', {
					field: t(`ksmbd.field_${issue.field}`),
				})}</Alert
			>
		{/each}
		{#each missing as s (s.id)}
			<Alert kind="warning" testid="ksmbd-missing"
				>{t('ksmbd.missing', { name: s.name, path: s.path })}</Alert
			>
		{/each}
		<dl>
			<Stat
				label={t('ksmbd.module')}
				value={t(st.module_loaded ? 'ksmbd.module_loaded' : 'ksmbd.module_unloaded')}
			/>
			<Stat
				label={t('ksmbd.accounts')}
				value={st.accounts.join(', ') || t('ksmbd.no_accounts')}
				testid="ksmbd-accounts"
			/>
		</dl>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded}
	<Section title={t('ksmbd.shares')} description={t('ksmbd.shares_help')}>
		<SectionList
			config="ksmbd"
			type="share"
			testid="ksmbd-shares"
			addLabel={t('ksmbd.add')}
			editTitle={t('ksmbd.share')}
			empty={t('ksmbd.no_shares')}
			{defaults}
			columns={[
				{ option: 'name', label: t('ksmbd.field_name') },
				{ option: 'path', label: t('ksmbd.field_path'), mono: true },
				{
					option: 'read_only',
					label: t('ksmbd.access'),
					format: (v, s) =>
						t(
							(v ?? (uci.get('ksmbd', s, 'writeable') === 'yes' ? 'no' : 'yes')) ===
								'no'
								? 'ksmbd.access_write'
								: 'ksmbd.access_read',
						),
				},
				{
					option: 'guest_ok',
					label: t('ksmbd.guests'),
					format: (v) => t(v === 'yes' ? 'ksmbd.yes' : 'ksmbd.no'),
				},
			]}
			editor={share}
		/>
	</Section>

	<Section title={t('ksmbd.general')} description={t('ksmbd.apply_help')}>
		{#if globals}
			<Fields>
				<ListField
					label={t('ksmbd.field_interface')}
					options={(st?.networks ?? []).map((n) => ({ value: n, label: n }))}
					values={networks}
					readonly={!writable || uci.busy}
					onchange={(v) =>
						uci.set('ksmbd', globals, 'interface', v.length ? v.join(' ') : null)}
					description={t('ksmbd.interface_help')}
					testid="ksmbd-networks"
				/>
				<TextField
					label={t('ksmbd.field_workgroup')}
					uci="ksmbd.{globals}.workgroup"
					placeholder="WORKGROUP"
					validate={workgroup}
					testid="ksmbd-workgroup"
				/>
				<TextField
					label={t('ksmbd.field_description')}
					uci="ksmbd.{globals}.description"
					placeholder="Ksmbd on OpenWrt"
					validate={description}
					testid="ksmbd-description"
				/>
				<Toggle
					label={t('ksmbd.field_allow_guest_ipc')}
					uci="ksmbd.{globals}.allow_guest_ipc"
					description={t('ksmbd.guest_ipc_help')}
					testid="ksmbd-guest-ipc"
				/>
				<Toggle
					label={t('ksmbd.field_allow_legacy_protocols')}
					uci="ksmbd.{globals}.allow_legacy_protocols"
					description={t('ksmbd.legacy_help')}
					testid="ksmbd-legacy"
				/>
			</Fields>
		{:else}
			<p class="text-sm">{t('ksmbd.no_globals')}</p>
			{#if writable}
				<div>
					<Button
						disabled={uci.busy}
						onclick={() =>
							uci.add('ksmbd', 'globals', undefined, { workgroup: 'WORKGROUP' })}
						testid="ksmbd-initialize">{t('ksmbd.initialize')}</Button
					>
				</div>
			{/if}
		{/if}
	</Section>
{/if}

<Section title={t('ksmbd.template')} description={t('ksmbd.template_help')}>
	{#if template}
		<TextArea
			label="/etc/ksmbd/ksmbd.conf.template"
			bind:value={text}
			rows={14}
			wrap={false}
			validate={templateText}
			readonly={!canControl}
			testid="ksmbd-template-text"
		/>
	{/if}
	<div class="flex flex-wrap gap-2">
		{#if template && canControl}
			<Button
				kind="primary"
				disabled={busy || text === template.text || !!templateText(text)}
				onclick={saveTemplate}
				testid="ksmbd-template-save">{t('ksmbd.template_save')}</Button
			>
		{/if}
		<Button
			kind={template ? 'ghost' : 'default'}
			disabled={busy}
			onclick={loadTemplate}
			testid="ksmbd-template-load"
			>{t(template ? 'ksmbd.template_reload' : 'ksmbd.template_load')}</Button
		>
	</div>
</Section>

{#snippet share(id: string)}
	{@const at = `ksmbd.${id}`}
	{@const asRoot = uci.get('ksmbd', id, 'force_root') === '1'}
	<Fields>
		<TextField
			label={t('ksmbd.field_name')}
			uci="{at}.name"
			validate={validators.all(validators.required, shareName, uniqueName(id))}
			testid="ksmbd-field-name"
		/>
		<TextField
			label={t('ksmbd.field_path')}
			uci="{at}.path"
			validate={validators.all(validators.required, sharePath)}
			placeholder="/mnt/sda1/share"
			description={storage.length
				? t('ksmbd.path_storage', { paths: storage.join(', ') })
				: t('ksmbd.path_help')}
			testid="ksmbd-field-path"
		/>
		<Toggle
			label={t('ksmbd.field_read_only')}
			uci="{at}.read_only"
			on="yes"
			off="no"
			default={true}
			testid="ksmbd-field-read_only"
		/>
		<Toggle
			label={t('ksmbd.field_browseable')}
			uci="{at}.browseable"
			on="yes"
			off="no"
			default={true}
			description={t('ksmbd.browseable_help')}
			testid="ksmbd-field-browseable"
		/>
		<Toggle
			label={t('ksmbd.field_guest_ok')}
			uci="{at}.guest_ok"
			on="yes"
			off="no"
			description={t('ksmbd.guest_help')}
			testid="ksmbd-field-guest_ok"
		/>
		<Toggle
			label={t('ksmbd.field_force_root')}
			uci="{at}.force_root"
			description={t('ksmbd.root_help')}
			testid="ksmbd-field-force_root"
		/>
		<!-- The init script leaves the user list out while it forces root. -->
		{#if !asRoot}
			<TextField
				label={t('ksmbd.field_users')}
				uci="{at}.users"
				validate={users}
				placeholder="alice bob"
				description={t('ksmbd.users_help')}
				testid="ksmbd-field-users"
			/>
		{/if}
		<TextField
			label={t('ksmbd.field_create_mask')}
			uci="{at}.create_mask"
			validate={mask}
			placeholder="0744"
			description={t('ksmbd.mask_help')}
			testid="ksmbd-field-create_mask"
		/>
		<TextField
			label={t('ksmbd.field_dir_mask')}
			uci="{at}.dir_mask"
			validate={mask}
			placeholder="0755"
			description={t('ksmbd.mask_help')}
			testid="ksmbd-field-dir_mask"
		/>
		<Toggle
			label={t('ksmbd.field_inherit_owner')}
			uci="{at}.inherit_owner"
			on="yes"
			off="no"
			description={t('ksmbd.owner_help')}
			testid="ksmbd-field-inherit_owner"
		/>
		<Toggle
			label={t('ksmbd.field_hide_dot_files')}
			uci="{at}.hide_dot_files"
			on="yes"
			off="no"
			default={true}
			testid="ksmbd-field-hide_dot_files"
		/>
	</Fields>
{/snippet}
