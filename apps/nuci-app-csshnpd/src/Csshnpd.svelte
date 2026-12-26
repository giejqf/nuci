<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → NoPorts: the sshnpd daemon, one uci section per device, and its enrollment. -->
<script lang="ts">
	import type { HostContext, UciSection } from '@nuci/app-sdk';
	import { KeyRound } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		Fields,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { csshnpdApi, type Status } from './api';
	import { args, atsign, device, managers, otp, path, user } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(csshnpdApi(host));
	const canRun = $derived(host.hasAccess('nuci-app-csshnpd', 'write'));
	const writable = $derived(host.uci.canWrite('sshnpd'));
	const loaded = $derived(uci.isLoaded('sshnpd'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);
	/** The device whose enrollment dialog is open. */
	let enrolling = $state<string | null>(null);

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const someEnabled = $derived(!!st?.instances.some((i) => i.enabled));
	const instance = (id: string) => st?.instances.find((i) => i.name === id);
	const target = $derived(enrolling ? instance(enrolling) : undefined);
	const enrollment = $derived(
		st && enrolling && st.enrollment.section === enrolling ? st.enrollment : null,
	);

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('sshnpd').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function act(call: Promise<unknown>) {
		busy = true;
		try {
			await call;
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction) => act(api.service(action));
	const name = (id: string) =>
		String(uci.get('sshnpd', id, 'device') || uci.get('sshnpd', id, 'atsign') || id);
	/** Enrollment reads the applied settings. */
	const pending = (id: string) =>
		(['atsign', 'device', 'otp', 'user', 'home', 'args'] as (keyof UciSection & string)[]).some(
			(o) => uci.get('sshnpd', id, o) !== uci.getBase('sshnpd', id, o),
		);
</script>

{#if loaded && !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('csshnpd.help')}>
	{#if st}
		<ServiceControls
			testid="cssh"
			running={st.instances.some((i) => i.running)}
			enabled={st.boot}
			canControl={canRun}
			busy={working}
			blocked={!someEnabled || !st.config_valid}
			rc={st.job.rc}
			onaction={run}
		/>
		{#if !someEnabled}
			<Alert testid="cssh-none">{t('csshnpd.none_enabled')}</Alert>
		{:else if !st.config_valid}
			<Alert kind="warning" testid="cssh-invalid">{t('csshnpd.config_invalid')}</Alert>
		{:else if st.restart_needed && !working}
			<Alert kind="warning" testid="cssh-stale">{t('csshnpd.restart_needed')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded}
	<Section title={t('csshnpd.devices')} description={t('csshnpd.devices_help')}>
		<SectionList
			config="sshnpd"
			type="sshnpd"
			testid="cssh-devices"
			addLabel={t('csshnpd.add')}
			editTitle={t('csshnpd.edit')}
			empty={t('csshnpd.empty')}
			defaults={{ enabled: '1' }}
			columns={[
				{ option: 'device', label: t('csshnpd.device') },
				{ option: 'atsign', label: t('csshnpd.atsign') },
				{ option: 'manager', label: t('csshnpd.manager') },
				{ option: 'enabled', label: t('csshnpd.state') },
			]}
		>
			{#snippet cell(column, id, text)}
				{#if column.option === 'enabled'}
					{@const i = instance(id)}
					<span class="flex flex-wrap gap-1">
						{#if i?.running}<Badge kind="success" testid="cssh-state"
								>{t('csshnpd.running')}</Badge
							>
						{:else}<Badge testid="cssh-state"
								>{t(i?.enabled ? 'csshnpd.stopped' : 'csshnpd.off')}</Badge
							>{/if}
						{#if i && !i.has_keys}<Badge kind="warning" testid="cssh-keys"
								>{t('csshnpd.no_keys')}</Badge
							>{/if}
					</span>
				{:else}
					{text}
				{/if}
			{/snippet}
			{#snippet rowActions(id)}
				{#if canRun}
					<Button
						kind="ghost"
						size="xs"
						icon={KeyRound}
						label={t('csshnpd.enroll_entry', { name: name(id) })}
						testid="cssh-enroll-open"
						onclick={() => (enrolling = id)}
					/>
				{/if}
			{/snippet}
			{#snippet editor(id)}
				{@const at = `sshnpd.${id}`}
				<Fields>
					<Toggle
						label={t('csshnpd.enabled')}
						uci="{at}.enabled"
						default={true}
						testid="cssh-enabled"
					/>
					<TextField
						label={t('csshnpd.device')}
						uci="{at}.device"
						placeholder="router"
						validate={device}
						testid="cssh-device"
					/>
					<TextField
						label={t('csshnpd.atsign')}
						uci="{at}.atsign"
						placeholder="@router"
						validate={atsign}
						testid="cssh-atsign"
					/>
					<TextField
						label={t('csshnpd.manager')}
						uci="{at}.manager"
						placeholder="@alice,@bob"
						description={t('csshnpd.manager_help')}
						validate={managers}
						testid="cssh-manager"
					/>
					<TextField
						label={t('csshnpd.otp')}
						uci="{at}.otp"
						type="password"
						autocomplete="new-password"
						description={t('csshnpd.otp_help')}
						validate={otp}
						testid="cssh-otp"
					/>
					<TextField
						label={t('csshnpd.user')}
						uci="{at}.user"
						placeholder="root"
						description={t('csshnpd.user_help')}
						validate={user}
						testid="cssh-user"
					/>
					<TextField
						label={t('csshnpd.home')}
						uci="{at}.home"
						placeholder="/root"
						description={t('csshnpd.home_help')}
						validate={path}
						testid="cssh-home"
					/>
					<TextField
						label={t('csshnpd.pidfile')}
						uci="{at}.pidfile"
						validate={path}
						testid="cssh-pidfile"
					/>
				</Fields>
				<TextField
					label={t('csshnpd.args')}
					uci="{at}.args"
					description={t('csshnpd.args_help')}
					validate={args}
					testid="cssh-args"
				/>
			{/snippet}
		</SectionList>
	</Section>
{/if}

<Modal
	bind:open={() => enrolling !== null, (open) => !open && (enrolling = null)}
	title={t('csshnpd.enroll_title')}
	testid="cssh-enroll-dialog"
>
	{#if target && enrolling}
		{#if target.has_keys}
			<Alert kind="success">{t('csshnpd.enroll_has_keys')}</Alert>
		{:else if !target.enroll_ready || pending(enrolling)}
			<Alert testid="cssh-not-ready">{t('csshnpd.enroll_not_ready')}</Alert>
		{:else}
			<div class="flex flex-col gap-3">
				<p class="text-sm">{t('csshnpd.enroll_help')}</p>
				<Output
					label={t('csshnpd.enroll_command')}
					text="at_activate approve -a {target.atsign} --arx noports --drx {target.device}"
					testid="cssh-approve"
				/>
			</div>
		{/if}
		{#if enrollment?.running}
			<div class="mt-3"><Alert>{t('csshnpd.enroll_running')}</Alert></div>
		{:else if enrollment?.rc != null && !busy}
			<div class="mt-3">
				{#if enrollment.rc === 0}
					<Alert kind="success" testid="cssh-enrollment-result"
						>{t('csshnpd.enroll_done')}</Alert
					>
				{:else if !target.has_keys}
					<Alert kind="error" testid="cssh-enrollment-result"
						>{t('csshnpd.enroll_failed', { code: enrollment.rc })}</Alert
					>
				{/if}
			</div>
		{/if}
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (enrolling = null)}>{t('ui.close')}</Button>
		<Button
			kind="primary"
			testid="cssh-enroll"
			busy={busy || !!st?.enrollment.running}
			disabled={!target?.enroll_ready || !enrolling || pending(enrolling)}
			onclick={() => enrolling && act(api.enroll(enrolling))}>{t('csshnpd.enroll')}</Button
		>
	{/snippet}
</Modal>
