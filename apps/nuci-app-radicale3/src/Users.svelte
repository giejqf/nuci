<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Radicale's users (uci sections of type "user"). The password is hashed on the
	router (nuci.radicale3 encrypt); only the hash is staged.
-->
<script lang="ts">
	import { Pencil, Plus, Trash2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
		Badge,
		Button,
		DataTable,
		Fields,
		Form,
		getNuciContext,
		Modal,
		Section,
		Select,
		TextField,
	} from '@nuci/ui';
	import type { HashMethod, Radicale3EncryptResult } from './api';
	import { username } from './validate';

	interface Props {
		methods: HashMethod[];
		writable: boolean;
		encrypt: (method: HashMethod, password: string) => Promise<Radicale3EncryptResult>;
	}
	let { methods, writable, encrypt }: Props = $props();
	const uci = getNuciContext().uci;

	let open = $state(false);
	let editing = $state<string | null>(null);
	let name = $state('');
	let method = $state<string>('sha512');
	let password = $state('');
	let confirmation = $state('');
	let error = $state('');
	let saving = $state(false);
	let form = $state<{ reveal(): boolean }>();

	const users = $derived(
		uci.sections('radicale3', 'user').map((s) => ({
			id: s['.name'],
			name: asString(s.name as string | undefined),
			hasPassword: !!s.password,
		})),
	);
	const encryption = $derived(asString(uci.get('radicale3', 'auth', 'htpasswd_encryption')));
	const keepsPassword = $derived(users.some((u) => u.id === editing && u.hasPassword));

	const validPassword = (v: string) => {
		if (v === '') return keepsPassword ? null : 'app.radicale3.err.passRequired';
		return new TextEncoder().encode(v).length > 1024 ? 'app.radicale3.err.passLong' : null;
	};
	const matches = (v: string) => (v === password ? null : 'app.radicale3.err.passMismatch');

	function edit(id: string | null) {
		editing = id;
		name = users.find((u) => u.id === id)?.name ?? '';
		method = methods.find((m) => m === encryption && m !== 'plain') ?? 'sha512';
		password = confirmation = error = '';
		open = true;
	}

	function close() {
		open = false;
		password = confirmation = '';
	}

	async function done() {
		if (!form?.reveal()) return;
		const values: Record<string, string> = { name };
		if (password) {
			saving = true;
			error = '';
			try {
				values.password = (
					await encrypt(method as HashMethod, password)
				).encrypted_password;
			} catch (e) {
				error = String((e as Error).message ?? e);
				return;
			} finally {
				saving = false;
			}
			// Radicale compares with this one method (unset: plain text), so a hash
			// of another kind would never match.
			if (encryption !== method)
				uci.set('radicale3', 'auth', 'htpasswd_encryption', 'autodetect');
		}
		if (editing)
			for (const [option, value] of Object.entries(values))
				uci.set('radicale3', editing, option, value);
		else uci.add('radicale3', 'user', undefined, values);
		close();
	}
</script>

<Section title={t('app.radicale3.users.title')} description={t('app.radicale3.users.help')}>
	<DataTable
		testid="radicale3-users"
		columns={[
			{ key: 'name', label: t('app.radicale3.users.username') },
			{ key: 'password', label: t('app.radicale3.users.password') },
			...(writable ? [{ key: 'actions', label: '', align: 'right' as const }] : []),
		]}
		rows={users}
		rowKey={(u) => u.id}
		rowTestid={(u) => `radicale3-user-row-${u.name}`}
		empty={t('app.radicale3.users.empty')}
	>
		{#snippet cell(u, column)}
			{#if column.key === 'name'}
				<span class="font-medium">{u.name || '—'}</span>
			{:else if column.key === 'password'}
				<Badge kind={u.hasPassword ? 'neutral' : 'warning'}
					>{t(
						u.hasPassword
							? 'app.radicale3.users.passwordSet'
							: 'app.radicale3.users.passwordMissing',
					)}</Badge
				>
			{:else}
				<Button
					kind="ghost"
					size="xs"
					icon={Pencil}
					label={t('ui.edit_entry', { name: u.name })}
					onclick={() => edit(u.id)}
				/>
				<Button
					kind="ghost-danger"
					size="xs"
					icon={Trash2}
					label={t('ui.delete_entry', { name: u.name })}
					onclick={() => uci.remove('radicale3', u.id)}
				/>
			{/if}
		{/snippet}
	</DataTable>
	{#if writable}
		<div>
			<Button icon={Plus} onclick={() => edit(null)} testid="radicale3-user-add"
				>{t('app.radicale3.users.add')}</Button
			>
		</div>
	{/if}
</Section>

<Modal
	bind:open
	title={t(editing ? 'app.radicale3.users.edit' : 'app.radicale3.users.add')}
	onclose={close}
	locked={saving}
	testid="radicale3-user-dialog"
>
	{#if open}
		<Form bind:this={form} onsubmit={done}>
			{#if error}<Alert kind="error" testid="radicale3-user-error">{error}</Alert>{/if}
			<Fields>
				<TextField
					label={t('app.radicale3.users.username')}
					bind:value={name}
					validate={username(users.filter((u) => u.id !== editing).map((u) => u.name))}
					autocomplete="off"
					testid="radicale3-user-name"
				/>
				<Select
					label={t('app.radicale3.users.hashMethod')}
					bind:value={method}
					options={methods.map((m) => ({
						value: m,
						label: t(`app.radicale3.method.${m}`),
					}))}
					testid="radicale3-user-method"
				/>
				<TextField
					label={t('app.radicale3.users.password')}
					type="password"
					bind:value={password}
					validate={validPassword}
					description={keepsPassword ? t('app.radicale3.users.keep') : undefined}
					autocomplete="new-password"
					testid="radicale3-user-pass"
				/>
				<TextField
					label={t('app.radicale3.users.confirm')}
					type="password"
					bind:value={confirmation}
					validate={matches}
					autocomplete="new-password"
					testid="radicale3-user-confirm"
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={close} disabled={saving}>{t('ui.cancel')}</Button>
		<Button kind="primary" busy={saving} onclick={done} testid="radicale3-user-save"
			>{t('ui.done')}</Button
		>
	{/snippet}
</Modal>
