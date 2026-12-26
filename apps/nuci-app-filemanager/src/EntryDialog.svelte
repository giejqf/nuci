<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The dialogs that create, rename, copy, change or delete entries. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, Button, Fields, Modal, TextField, validators } from '@nuci/ui';
	import { onMount } from 'svelte';
	import type { Account, Entry, filemanagerApi, Listing } from './api';
	import type { Transfer } from './transfer.svelte';
	import { join, mode, name, octal } from './validate';

	type Kind = 'mkdir' | 'newfile' | 'rename' | 'duplicate' | 'properties' | 'remove';
	interface Props {
		api: ReturnType<typeof filemanagerApi>;
		listing: Listing | null;
		transfer: Transfer;
		/** The directory changed. */
		onchanged: () => Promise<void>;
		/** A copy ended: null, or why it failed. */
		oncopied: (error: string | null) => void;
	}
	let { api, listing, transfer, onchanged, oncopied }: Props = $props();

	let open = $state(false);
	let kind = $state<Kind>('mkdir');
	let entries = $state<Entry[]>([]);
	let busy = $state(false);
	let error = $state('');
	/** Counts dialogs: each starts with fields nobody has touched yet. */
	let round = $state(0);
	let newName = $state('');
	let permissions = $state('');
	let uid = $state('');
	let gid = $state('');
	let users = $state<Account[]>([]);
	let groups = $state<Account[]>([]);

	const entry = $derived(entries[0]);
	const id = validators.integer(0, 2147483647);
	const accounts = (list: Account[]) => list.map((a) => `${a.name} ${a.id}`).join(', ');
	const invalid = $derived(
		kind === 'remove'
			? false
			: kind === 'properties'
				? !!(octal(permissions) || !uid || id(uid) || !gid || id(gid))
				: !!name(newName),
	);

	onMount(() => {
		// Only a help text; the numbers can be entered without it.
		api.accounts()
			.then((v) => {
				users = v.users;
				groups = v.groups;
			})
			.catch(() => {});
	});

	export function ask(what: Kind, about: Entry[] = []) {
		kind = what;
		entries = about;
		const first = about[0];
		newName =
			what === 'rename'
				? (first?.name ?? '')
				: what === 'duplicate'
					? `${first?.name ?? ''}.copy`
					: '';
		permissions = mode((first?.mode ?? 0) & 0o777);
		uid = String(first?.uid ?? 0);
		gid = String(first?.gid ?? 0);
		error = '';
		round++;
		open = true;
	}

	async function copy(directory: string, from: Entry) {
		open = false;
		try {
			await transfer.run(() =>
				transfer.copy(
					api,
					join(directory, from.name),
					join(directory, newName),
					from.name,
					from.version,
				),
			);
			oncopied(null);
		} catch (e) {
			oncopied(String((e as Error)?.message ?? e));
		}
		await onchanged();
	}

	async function confirm() {
		if (!listing) return;
		const directory = listing.path;
		const target = join(directory, newName);
		if (kind === 'duplicate' && entry) return copy(directory, entry);
		busy = true;
		error = '';
		try {
			if (kind === 'mkdir') await api.mkdir(target);
			else if (kind === 'newfile') {
				const { id } = await api.begin(target, 0, false, '600');
				await api.finish(id);
			} else if (kind === 'rename' && entry)
				await api.rename(join(directory, entry.name), target, entry.version);
			else if (kind === 'properties' && entry)
				await api.properties(
					join(directory, entry.name),
					entry.version,
					permissions,
					Number(uid),
					Number(gid),
				);
			else if (kind === 'remove')
				for (const e of [...entries]) {
					await api.remove(join(directory, e.name), e.version);
					entries = entries.filter((other) => other !== e);
				}
			open = false;
			await onchanged();
		} catch (e) {
			const failed = String((e as Error)?.message ?? e);
			error = kind === 'remove' && entry ? `${entry.name}: ${failed}` : failed;
			if (kind === 'remove') await onchanged();
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open locked={busy} title={t(`filemanager.${kind}_title`)} testid="filemanager-dialog">
	{#if error}<Alert kind="error" testid="filemanager-dialog-error">{error}</Alert>{/if}
	{#key round}
		{#if kind === 'remove'}
			<p>{t('filemanager.remove_help')}</p>
			<ul class="mt-2 list-disc pl-5">
				{#each entries.slice(0, 10) as e (e.name)}<li>{e.name}</li>{/each}
			</ul>
			{#if entries.length > 10}
				<p class="mt-2">{t('filemanager.more', { count: entries.length - 10 })}</p>
			{/if}
		{:else if kind === 'properties'}
			<p class="mb-4 font-medium">{entry?.name}</p>
			<Fields>
				<TextField
					label={t('filemanager.permissions')}
					bind:value={permissions}
					validate={octal}
					description={t('filemanager.permissions_help')}
					testid="filemanager-prop-mode"
				/>
				<TextField
					label={t('filemanager.uid')}
					bind:value={uid}
					validate={id}
					description={accounts(users)}
					testid="filemanager-prop-uid"
				/>
				<TextField
					label={t('filemanager.gid')}
					bind:value={gid}
					validate={id}
					description={accounts(groups)}
					testid="filemanager-prop-gid"
				/>
			</Fields>
		{:else}
			<TextField
				label={t('filemanager.new_name')}
				bind:value={newName}
				validate={name}
				description={kind === 'duplicate' ? t('filemanager.duplicate_help') : undefined}
				testid="filemanager-new-name"
			/>
		{/if}
	{/key}
	{#snippet actions()}
		<Button kind="ghost" disabled={busy} onclick={() => (open = false)}>{t('ui.cancel')}</Button
		>
		<Button
			kind={kind === 'remove' ? 'danger' : 'primary'}
			{busy}
			disabled={invalid}
			onclick={confirm}
			testid="filemanager-confirm"
			>{kind === 'properties' ? t('ui.save') : t(`filemanager.${kind}_confirm`)}</Button
		>
	{/snippet}
</Modal>
