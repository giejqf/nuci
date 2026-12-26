<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		Form,
		Loading,
		Modal,
		poll,
		Section,
		ServiceControls,
		TextField,
		toasts,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { Info, Plus, Trash2 } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import {
		softEtherApi,
		type SoftEtherDetails,
		type SoftEtherResult,
		type SoftEtherStatus,
	} from './api';
	import { accountBadge, adapterName, deviceName, formatMac } from './softether';

	let { host }: { host: HostContext } = $props();
	const api = $derived(softEtherApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-softether', 'write'));

	let status = $state<SoftEtherStatus | null>(null);
	let error = $state('');
	let busy = $state(false);
	/** The account whose details are open. */
	let shown = $state('');
	let details = $state<SoftEtherDetails | null>(null);
	let adding = $state(false);
	let newName = $state('');
	let form = $state<{ reveal(): boolean }>();
	let doomed = $state('');

	const empty = $derived(
		!status?.running
			? t('app.softether.stopped')
			: !status.answered
				? t('app.softether.starting')
				: null,
	);
	const users = $derived(
		(status?.accounts ?? []).filter((a) => a.nic === doomed).map((a) => a.name),
	);
	const stateLabel = (state: string) => {
		const key = `app.softether.status.${state.toLowerCase()}`;
		const label = t(key);
		return label === key ? state : label;
	};

	async function read() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String(e);
		}
		if (shown) await readDetails();
	}

	async function readDetails() {
		const name = shown;
		try {
			const next = await api.account(name);
			if (shown === name) details = next;
		} catch (e) {
			toasts.error(String(e));
			shown = '';
		}
	}

	async function control(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
		} catch (e) {
			toasts.error(String(e));
		}
		await read();
		busy = false;
	}

	async function change(call: Promise<SoftEtherResult>, done: string) {
		busy = true;
		let ok = false;
		try {
			const { name, code } = await call;
			ok = code === 0;
			if (ok) toasts.success(t(done, { name }));
			else toasts.error(t('app.softether.failed', { code }));
		} catch (e) {
			toasts.error(String(e));
		}
		await read();
		busy = false;
		return ok;
	}

	async function add() {
		if (!form?.reveal()) return;
		if (await change(api.createNic(newName), 'app.softether.nicCreated')) adding = false;
	}

	async function remove() {
		await change(api.deleteNic(doomed), 'app.softether.nicDeleted');
		doomed = '';
	}

	function show(name: string) {
		details = null;
		shown = name;
		void readDetails();
	}

	onMount(() => poll(read, 5000));
</script>

{#if !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}
{#if status}
	<Section title={t('ui.service.title')} description={t('app.softether.subtitle')}>
		<ServiceControls
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || status.job.running}
			rc={status.job.rc}
			onaction={control}
			testid="softether"
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('app.softether.pid', { pid: status.pid })}</Badge
					>{/if}
			{/snippet}
		</ServiceControls>
	</Section>

	<Section title={t('app.softether.accountsTitle')}>
		<DataTable
			testid="softether-accounts"
			columns={[
				{ key: 'name', label: t('app.softether.colName') },
				{ key: 'status', label: t('app.softether.colStatus') },
				{ key: 'server', label: t('app.softether.colServer'), mono: true },
				{ key: 'hub', label: t('app.softether.colHub') },
				{ key: 'nic', label: t('app.softether.colNic') },
				{ key: 'actions', label: t('app.softether.actions'), align: 'right' },
			]}
			rows={status.accounts}
			rowKey={(a) => a.name}
			empty={empty ?? t('app.softether.noAccounts')}
		>
			{#snippet cell(account, column)}
				{#if column.key === 'status'}
					<Badge kind={accountBadge(account.status)}>{stateLabel(account.status)}</Badge>
				{:else if column.key === 'actions'}
					<Button
						kind="ghost"
						size="xs"
						icon={Info}
						label={t('app.softether.details', { name: account.name })}
						testid="softether-details-{account.name}"
						onclick={() => show(account.name)}
					/>
				{:else}
					{account[column.key as 'name' | 'server' | 'hub' | 'nic']}
				{/if}
			{/snippet}
		</DataTable>
	</Section>

	<Section title={t('app.softether.nicsTitle')} description={t('app.softether.nicsHelp')}>
		<DataTable
			testid="softether-nics-table"
			columns={[
				{ key: 'name', label: t('app.softether.nicName') },
				{ key: 'device', label: t('app.softether.nicDevice'), mono: true },
				{ key: 'status', label: t('app.softether.colStatus') },
				{ key: 'mac', label: t('app.softether.nicMac'), mono: true },
				{ key: 'version', label: t('app.softether.nicVersion') },
				...(canControl
					? [
							{
								key: 'actions',
								label: t('app.softether.actions'),
								align: 'right' as const,
							},
						]
					: []),
			]}
			rows={status.nics}
			rowKey={(n) => n.name}
			empty={empty ?? t('app.softether.noNics')}
		>
			{#snippet cell(nic, column)}
				{#if column.key === 'status'}
					<Badge kind={nic.status.toLowerCase() === 'enabled' ? 'success' : 'neutral'}
						>{stateLabel(nic.status)}</Badge
					>
				{:else if column.key === 'device'}
					{deviceName(nic.name)}
				{:else if column.key === 'mac'}
					{formatMac(nic.mac)}
				{:else if column.key === 'actions'}
					<Button
						kind="ghost-danger"
						size="xs"
						icon={Trash2}
						label={t('app.softether.delete', { name: nic.name })}
						disabled={busy}
						testid="softether-nic-delete-{nic.name}"
						onclick={() => (doomed = nic.name)}
					/>
				{:else}
					{nic[column.key as 'name' | 'version']}
				{/if}
			{/snippet}
		</DataTable>
		{#if canControl && status.answered}
			<div>
				<Button
					icon={Plus}
					testid="softether-nic-add"
					onclick={() => {
						newName = '';
						adding = true;
					}}>{t('app.softether.createNic')}</Button
				>
			</div>
		{/if}
	</Section>
{:else if !error}
	<Loading />
{/if}

<Modal
	bind:open={adding}
	title={t('app.softether.createNic')}
	onclose={() => (adding = false)}
	testid="softether-nic-dialog"
>
	<Form bind:this={form}>
		<TextField
			label={t('app.softether.nicName')}
			bind:value={newName}
			validate={validators.all(
				validators.required,
				adapterName((status?.nics ?? []).map((n) => n.name)),
			)}
			placeholder="vpn0"
			description={t('app.softether.nicHelp')}
			testid="softether-nic-input"
		/>
	</Form>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (adding = false)}>{t('ui.cancel')}</Button>
		<Button kind="primary" {busy} onclick={add} testid="softether-nic-create"
			>{t('app.softether.createNic')}</Button
		>
	{/snippet}
</Modal>

<Modal
	open={!!doomed}
	title={t('app.softether.deleteTitle', { name: doomed })}
	onclose={() => (doomed = '')}
>
	<div class="space-y-3">
		<p>{t('app.softether.deleteText', { device: deviceName(doomed) })}</p>
		{#if users.length}
			<Alert kind="warning"
				>{t('app.softether.deleteUsed', { names: users.join(', ') })}</Alert
			>
		{/if}
	</div>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (doomed = '')}>{t('ui.cancel')}</Button>
		<Button kind="danger" {busy} onclick={remove} testid="softether-nic-confirm"
			>{t('app.softether.deleteAction')}</Button
		>
	{/snippet}
</Modal>

<Modal
	open={!!shown}
	title={t('app.softether.details', { name: shown })}
	onclose={() => (shown = '')}
	testid="softether-details"
>
	{#if !details}
		{#if shown}<Loading />{/if}
	{:else if details.code === 37}
		<Alert>{t('app.softether.not_connected')}</Alert>
	{:else if details.code}
		<Alert kind="error">{t('app.softether.failed', { code: details.code })}</Alert>
	{:else}
		<DataTable
			columns={[
				{ key: 'key', label: t('app.softether.item') },
				{ key: 'value', label: t('app.softether.value') },
			]}
			rows={details.details}
			rowKey={(d) => d.key}
		/>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (shown = '')}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
