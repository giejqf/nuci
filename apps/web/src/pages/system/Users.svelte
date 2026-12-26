<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Users: NuCI logins besides root (ADR-0006). Users are created,
	changed and removed immediately by nuci.users (a system account without a
	shell plus an rpcd login); they are not uci edits and need no apply.
-->
<script lang="ts">
	import { KeyRound, Pencil, Plus, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { type NuciUser } from '@nuci/rpc';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		errorText,
		Fields,
		Form,
		ListField,
		Loading,
		Modal,
		Page,
		Section,
		Select,
		TextField,
		toasts,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { grantsFor, roleOf, ROLES, assignable, type Role } from '../../lib/roles';
	import { rpc } from '../../lib/services';
	import { session } from '../../lib/session.svelte';

	let users = $state<NuciUser[]>([]);
	let loaded = $state(false);
	let groups = $state<Record<string, string>>({});
	let error = $state('');
	let busy = $state(false);

	// Add / edit permissions
	let editing = $state<{ username: string; isNew: boolean } | null>(null);
	let username = $state('');
	let password = $state('');
	let password2 = $state('');
	let role = $state<Role>('readonly');
	let customRead = $state<string[]>([]);
	let customWrite = $state<string[]>([]);
	// Password / delete
	let pwUser = $state<string | null>(null);
	let deleting = $state<string | null>(null);

	const writable = $derived(session.acl.canCall('nuci.users', 'create'));
	const options = $derived(assignable(groups).map((g) => ({ value: g, label: g })));
	const nameRule = validators.all(validators.required, (v) =>
		!/^[a-z_][a-z0-9_-]{0,31}$/.test(v)
			? 'users.name_invalid'
			: users.some((u) => u.username === v)
				? 'users.name_exists'
				: null,
	);
	const pwRule = validators.all(validators.required, (v) =>
		v.length < 8 ? 'users.password_short' : null,
	);
	const repeatRule = $derived((v: string) => (v === password ? null : 'users.password_mismatch'));
	let editForm = $state<{ reveal(): boolean }>();
	let pwForm = $state<{ reveal(): boolean }>();
	const grants = $derived(
		role === 'custom' ? { read: customRead, write: customWrite } : grantsFor(role, groups),
	);
	const fail = (e: unknown) => toasts.error(errorText(e));

	async function refresh() {
		try {
			[users, groups] = await Promise.all([rpc.nuci.users.list(), rpc.nuci.users.groups()]);
			error = '';
		} catch (e) {
			error = errorText(e);
		} finally {
			loaded = true;
		}
	}
	onMount(refresh);

	function openAdd() {
		editing = { username: '', isNew: true };
		username = password = password2 = '';
		role = 'readonly';
		customRead = [];
		customWrite = [];
	}

	function openEdit(u: NuciUser) {
		editing = { username: u.username, isNew: false };
		role = roleOf(u, groups);
		customRead = [...u.read];
		customWrite = [...u.write];
	}

	async function save() {
		if (!editing || busy || !editForm?.reveal()) return;
		busy = true;
		try {
			if (editing.isNew) {
				await rpc.nuci.users.create({ username, password, ...grants });
				toasts.success(t('users.created', { name: username }));
			} else {
				await rpc.nuci.users.update({ username: editing.username, ...grants });
				toasts.success(t('users.updated', { name: editing.username }));
			}
			editing = null;
			await refresh();
		} catch (e) {
			fail(e);
		} finally {
			busy = false;
		}
	}

	async function savePassword() {
		if (!pwUser || busy || !pwForm?.reveal()) return;
		busy = true;
		try {
			await rpc.nuci.users.setPassword(pwUser, password);
			toasts.success(t('users.password_set', { name: pwUser }));
			pwUser = null;
		} catch (e) {
			fail(e);
		} finally {
			busy = false;
		}
	}

	async function remove() {
		if (!deleting) return;
		busy = true;
		try {
			await rpc.nuci.users.delete(deleting);
			toasts.success(t('users.deleted', { name: deleting }));
			deleting = null;
			await refresh();
		} catch (e) {
			fail(e);
		} finally {
			busy = false;
		}
	}
</script>

{#snippet newPassword(id: string, id2: string)}
	<TextField
		label={t('users.password')}
		type="password"
		autocomplete="new-password"
		bind:value={password}
		validate={pwRule}
		testid={id}
	/>
	<TextField
		label={t('users.password_repeat')}
		type="password"
		autocomplete="new-password"
		bind:value={password2}
		validate={repeatRule}
		testid={id2}
	/>
{/snippet}

<Page title={t('users.title')} description={t('users.help')} readonly={!writable}>
	{#snippet actions()}
		{#if writable}
			<Button icon={Plus} onclick={openAdd} testid="users-add">{t('users.add')}</Button>
		{/if}
	{/snippet}
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	<Section>
		{#if !loaded}<Loading />{:else}
			<DataTable
				testid="users"
				rows={users}
				rowKey={(u) => u.username}
				columns={[
					{ key: 'username', label: t('users.username'), sortable: true },
					{ key: 'role', label: t('users.role') },
					...(writable ? [{ key: 'actions', label: '', align: 'right' as const }] : []),
				]}
			>
				{#snippet cell(u, c)}
					{#if c.key === 'username'}
						<span class="font-medium">{u.username}</span>
					{:else if c.key === 'role'}
						{#if u.builtin}
							<Badge>{t('users.builtin')}</Badge>
						{:else}
							{t(`users.role.${roleOf(u, groups)}`)}
						{/if}
					{:else if c.key === 'actions' && writable && !u.builtin}
						<div class="flex justify-end gap-1">
							<Button
								kind="ghost"
								size="xs"
								icon={Pencil}
								label={t('users.edit_of', { name: u.username })}
								onclick={() => openEdit(u)}
							/>
							{#if u.managed}
								<Button
									kind="ghost"
									size="xs"
									icon={KeyRound}
									label={t('users.password_of', { name: u.username })}
									onclick={() => (
										(pwUser = u.username),
										(password = password2 = '')
									)}
								/>
							{/if}
							<Button
								kind="ghost-danger"
								size="xs"
								icon={Trash2}
								label={t('ui.delete_entry', { name: u.username })}
								onclick={() => (deleting = u.username)}
							/>
						</div>
					{/if}
				{/snippet}
			</DataTable>
		{/if}
	</Section>
</Page>

<Modal
	open={editing !== null}
	title={editing?.isNew ? t('users.add') : t('users.edit_of', { name: editing?.username ?? '' })}
	onclose={() => (editing = null)}
	testid="users-modal"
>
	{#if editing}
		<Form bind:this={editForm} onsubmit={save}>
			<Fields>
				{#if editing.isNew}
					<TextField
						label={t('users.username')}
						bind:value={username}
						autocomplete="off"
						validate={nameRule}
						testid="user-name"
					/>
				{/if}
				<Select
					label={t('users.role')}
					bind:value={role}
					options={ROLES.map((r) => ({ value: r, label: t(`users.role.${r}`) }))}
					description={t(`users.role_help.${role}`)}
					testid="user-role"
				/>
				{#if editing.isNew}{@render newPassword('user-password', 'user-password2')}{/if}
				{#if role === 'custom'}
					<ListField
						label={t('users.read_groups')}
						{options}
						bind:values={customRead}
						validate={(v) => (v.length ? null : 'validate.required')}
						testid="user-read"
					/>
					<ListField
						label={t('users.write_groups')}
						{options}
						bind:values={customWrite}
						testid="user-write"
					/>
				{/if}
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (editing = null)}>{t('ui.cancel')}</Button>
		<Button kind="primary" {busy} onclick={save} testid="user-save">{t('users.save')}</Button>
	{/snippet}
</Modal>

<Modal
	open={pwUser !== null}
	title={t('users.password_of', { name: pwUser ?? '' })}
	onclose={() => (pwUser = null)}
>
	{#if pwUser !== null}
		<Form bind:this={pwForm} onsubmit={savePassword}>
			<Fields>{@render newPassword('user-newpw', 'user-newpw2')}</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (pwUser = null)}>{t('ui.cancel')}</Button>
		<Button kind="primary" {busy} onclick={savePassword} testid="user-newpw-save"
			>{t('users.save')}</Button
		>
	{/snippet}
</Modal>

<Modal open={deleting !== null} title={t('users.delete')} onclose={() => (deleting = null)}>
	<p>{t('users.delete_confirm', { name: deleting ?? '' })}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (deleting = null)}>{t('ui.cancel')}</Button>
		<Button kind="danger" {busy} onclick={remove} testid="user-delete-confirm"
			>{t('ui.delete')}</Button
		>
	{/snippet}
</Modal>
