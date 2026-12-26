<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Network shares: Samba 4 server state, global settings, shared
	folders (uci samba4) and the template the stock init script fills in.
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
		Tabs,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { samba4Api, type SambaStatus, type SambaTemplate } from './api';
	import { globalText, mask, modules, shareName, sharePath, users } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(samba4Api(host));

	let status = $state<SambaStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let template = $state<SambaTemplate | null>(null);
	let draft = $state('');
	let saving = $state(false);

	const canControl = $derived(host.hasAccess('nuci-app-samba4', 'write'));
	const id = $derived(uci.sections('samba4', 'samba')[0]?.['.name']);
	const at = $derived(`samba4.${id}`);
	const setting = (section: string, option: string) =>
		String(uci.get('samba4', section, option) ?? '');
	const macos = $derived(!!id && setting(id, 'macos') === '1');
	const legacy = $derived(!!id && setting(id, 'allow_legacy_protocols') === '1');

	const nameOf = (section: string) =>
		shareName(() =>
			uci
				.sections('samba4', 'sambashare')
				.filter((s) => s['.name'] !== section)
				.map((s) => String(s.name ?? '')),
		);
	/** Samba's own defaults: read-only, no guests. */
	const isOn = (section: string, option: string, unset: boolean) => {
		const v = setting(section, option);
		return v === '' ? unset : ['yes', '1', 'true', 'on'].includes(v);
	};

	const message = (e: unknown) => String((e as Error).message ?? e);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	async function loadTemplate() {
		template = await api.template();
		draft = template.content;
	}

	onMount(() => {
		host.uci.load('samba4').catch((e) => (error = message(e)));
		loadTemplate().catch(() => (template = null));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	async function saveTemplate() {
		saving = true;
		try {
			await api.writeTemplate(draft);
			await loadTemplate();
			toasts.success(
				t(status?.running ? 'app.samba4.template_reload' : 'app.samba4.template_saved'),
			);
		} catch (e) {
			toasts.error(message(e));
		} finally {
			saving = false;
		}
	}
</script>

{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if !host.uci.canWrite('samba4')}<Alert>{t('ui.readonly')}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.samba4.subtitle')}>
	{#if status}
		<ServiceControls
			testid="samba4"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || uci.busy || !!status.job.running}
			rc={status.job.rc}
			reload
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.version}<Badge>{status.version}</Badge>{/if}
				{#if status?.pid}<Badge mono>PID {status.pid}</Badge>{/if}
			{/snippet}
		</ServiceControls>
		{#if status.custom_smb_conf}
			<Alert kind="warning" testid="samba4-custom">{t('app.samba4.custom_conf')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if id}
	<Tabs
		tabs={[
			{ id: 'shares', label: t('app.samba4.tab_shares') },
			{ id: 'general', label: t('app.samba4.tab_general') },
			{ id: 'template', label: t('app.samba4.tab_template') },
		]}
	>
		{#snippet children(tab)}
			{#if tab === 'shares'}
				{@render shares()}
			{:else if tab === 'general'}
				{@render general()}
			{:else}
				{@render editor()}
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet shares()}
	<Section title={t('app.samba4.shares')} description={t('app.samba4.shares_help')}>
		<SectionList
			config="samba4"
			type="sambashare"
			columns={[
				{ option: 'name', label: t('app.samba4.name') },
				{ option: 'path', label: t('app.samba4.path'), mono: true },
				{ option: 'read_only', label: t('app.samba4.access') },
				{ option: 'users', label: t('app.samba4.users') },
			]}
			defaults={{
				browseable: 'yes',
				read_only: 'no',
				guest_ok: 'yes',
				create_mask: '0666',
				dir_mask: '0777',
			}}
			addLabel={t('app.samba4.add')}
			editTitle={t('app.samba4.edit')}
			empty={t('app.samba4.empty')}
			testid="samba4-share"
		>
			{#snippet cell(column, section)}
				{#if column.option === 'read_only'}
					<span class="flex flex-wrap gap-1">
						<Badge>
							{isOn(section, 'read_only', true)
								? t('app.samba4.read_only')
								: t('app.samba4.read_write')}
						</Badge>
						{#if isOn(section, 'guest_ok', false)}
							<Badge kind="warning">{t('app.samba4.guests')}</Badge>
						{/if}
					</span>
				{:else}
					{setting(section, column.option) || '—'}
				{/if}
			{/snippet}
			{#snippet editor(section)}
				{@const s = `samba4.${section}`}
				<Fields>
					<TextField
						label={t('app.samba4.name')}
						uci="{s}.name"
						validate={nameOf(section)}
						placeholder="media"
						testid="samba4-share-name"
					/>
					<TextField
						label={t('app.samba4.path')}
						uci="{s}.path"
						validate={sharePath}
						placeholder="/mnt/usb/media"
						testid="samba4-share-path"
					/>
					<Toggle
						label={t('app.samba4.read_only')}
						uci="{s}.read_only"
						on="yes"
						off="no"
						default
						testid="samba4-share-readonly"
					/>
					<Toggle
						label={t('app.samba4.browseable')}
						uci="{s}.browseable"
						on="yes"
						off="no"
						default
					/>
					<Toggle
						label={t('app.samba4.guest_ok')}
						uci="{s}.guest_ok"
						on="yes"
						off="no"
						testid="samba4-share-guests"
					/>
					<Toggle
						label={t('app.samba4.guest_only')}
						uci="{s}.guest_only"
						on="yes"
						off="no"
					/>
					<TextField
						label={t('app.samba4.users')}
						description={t('app.samba4.users_help')}
						uci="{s}.users"
						validate={users}
						placeholder="anna ben @family"
					/>
					<TextField
						label={t('app.samba4.modules')}
						description={t('app.samba4.modules_help')}
						uci="{s}.vfs_objects"
						validate={modules}
						placeholder="recycle"
					/>
					<TextField
						label={t('app.samba4.create_mask')}
						uci="{s}.create_mask"
						validate={mask}
						placeholder="0744"
					/>
					<TextField
						label={t('app.samba4.dir_mask')}
						uci="{s}.dir_mask"
						validate={mask}
						placeholder="0755"
					/>
					<Toggle
						label={t('app.samba4.force_root')}
						description={t('app.samba4.force_root_help')}
						uci="{s}.force_root"
					/>
					<Toggle
						label={t('app.samba4.inherit_owner')}
						uci="{s}.inherit_owner"
						on="yes"
						off="no"
					/>
					<Toggle
						label={t('app.samba4.timemachine')}
						description={macos ? undefined : t('app.samba4.timemachine_help')}
						uci="{s}.timemachine"
					/>
					<TextField
						label={t('app.samba4.timemachine_max')}
						uci="{s}.timemachine_maxsize"
						validate={validators.integer(1, 1_000_000)}
						placeholder={t('app.samba4.unlimited')}
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>
{/snippet}

{#snippet general()}
	<Section title={t('app.samba4.server')}>
		<Fields>
			<TextField
				label={t('app.samba4.workgroup')}
				uci="{at}.workgroup"
				validate={globalText}
				placeholder="WORKGROUP"
				testid="samba4-workgroup"
			/>
			<TextField
				label={t('app.samba4.description')}
				uci="{at}.description"
				validate={globalText}
				placeholder="Samba on OpenWrt"
				testid="samba4-description"
			/>
			<TextField
				label={t('app.samba4.charset')}
				uci="{at}.charset"
				validate={globalText}
				placeholder="UTF-8"
			/>
			<ListField
				label={t('app.samba4.interfaces')}
				description={t('app.samba4.interfaces_help')}
				uci="{at}.interface"
				options={(status?.networks ?? []).map((n) => ({ value: n, label: n }))}
				testid="samba4-interfaces"
			/>
		</Fields>
	</Section>
	<Section title={t('app.samba4.compat')}>
		<Fields>
			<Toggle
				label={t('app.samba4.macos')}
				description={t('app.samba4.macos_help')}
				uci="{at}.macos"
			/>
			<Toggle
				label={t('app.samba4.netbios')}
				description={t('app.samba4.netbios_help')}
				uci="{at}.disable_netbios"
			/>
			<Toggle
				label={t('app.samba4.tuning')}
				description={t('app.samba4.tuning_help')}
				uci="{at}.enable_extra_tuning"
			/>
			<Toggle
				label={t('app.samba4.sync_io')}
				description={t('app.samba4.sync_io_help')}
				uci="{at}.disable_async_io"
			/>
			<Toggle
				label={t('app.samba4.legacy')}
				description={t('app.samba4.legacy_help')}
				uci="{at}.allow_legacy_protocols"
				testid="samba4-legacy"
			/>
			{#if status?.has_ad_dc}
				<Toggle label={t('app.samba4.ad_dc')} uci="{at}.disable_ad_dc" />
			{/if}
			{#if status?.has_winbind}
				<Toggle label={t('app.samba4.winbind')} uci="{at}.disable_winbind" />
			{/if}
		</Fields>
		{#if legacy}<Alert kind="warning">{t('app.samba4.legacy_warning')}</Alert>{/if}
	</Section>
{/snippet}

{#snippet editor()}
	<Section title={t('app.samba4.template')} description={t('app.samba4.template_help')}>
		{#if template}
			{#if template.truncated}
				<Alert kind="warning">{t('app.samba4.template_truncated')}</Alert>
			{/if}
			<TextArea
				label={template.path}
				bind:value={draft}
				rows={22}
				wrap={false}
				readonly={!canControl || template.truncated}
				testid="samba4-template-editor"
			/>
			{#if canControl && !template.truncated}
				<div class="flex flex-wrap justify-end gap-2">
					<Button
						kind="ghost"
						disabled={draft === template.content || saving}
						onclick={() => (draft = template?.content ?? '')}
						testid="samba4-template-undo">{t('app.samba4.template_undo')}</Button
					>
					<Button
						kind="primary"
						busy={saving}
						disabled={draft === template.content || !draft.trim()}
						onclick={saveTemplate}
						testid="samba4-template-save">{t('app.samba4.template_save')}</Button
					>
				</div>
			{/if}
		{:else}
			<Alert>{t('app.samba4.template_missing')}</Alert>
		{/if}
	</Section>
{/snippet}
