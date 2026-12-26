<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The servers the station connects to, and the certificates for them. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Fields,
		FileField,
		getNuciContext,
		Modal,
		Output,
		Section,
		SectionList,
		toasts,
	} from '@nuci/ui';
	import { Eye, Trash2, Upload } from '@lucide/svelte';
	import type { Api, Certificate, CertificateKind } from './api';
	import Setting from './Setting.svelte';
	import { certificates, MAX_FILE, needs, privateKey } from './validate';

	let { api, canUpload }: { api: Api; canUpload: boolean } = $props();
	const { uci, canWrite } = getNuciContext();
	const KINDS: CertificateKind[] = ['trust', 'crt'];

	let saved = $state<Partial<Record<CertificateKind, Certificate>>>({});
	let files = $state<Partial<Record<CertificateKind, File>>>({});
	let failed = $state<Partial<Record<CertificateKind, string>>>({});
	let inputs = $state<Partial<Record<CertificateKind, { reset(): void }>>>({});
	let error = $state('');
	let keyError = $state<string | null>(null);
	let busy = $state(false);
	let shown = $state<CertificateKind>('trust');
	let showing = $state(false);

	const writable = $derived(canWrite?.('basicstation') ?? true);
	const text = (e: unknown) => String((e as Error).message ?? e);
	const get = (id: string, option: string) => String(uci.get('basicstation', id, option) ?? '');
	const mode = (id: string) => get(id, 'mode') || 'no';

	$effect(() => {
		for (const kind of KINDS)
			api.certificateGet(kind)
				.then((v) => (saved[kind] = v))
				.catch((e) => (error = text(e)));
	});

	async function upload(kind: CertificateKind) {
		const file = files[kind];
		if (!file) return;
		busy = true;
		delete failed[kind];
		try {
			const pem = file.size <= MAX_FILE ? await file.text() : '';
			if (!certificates(pem)) throw new Error(t('bst.err_file'));
			const current = saved[kind] ?? (await api.certificateGet(kind));
			const next = await api.certificateSet(kind, pem, current.revision);
			saved[kind] = next;
			for (const { '.name': id } of uci.sections('basicstation', 'auth'))
				if (!get(id, kind)) uci.set('basicstation', id, kind, next.path);
			inputs[kind]?.reset();
			delete files[kind];
			toasts.success(t('bst.uploaded'));
		} catch (e) {
			failed[kind] = text(e);
		} finally {
			busy = false;
		}
	}

	async function readKey(id: string, file: File | undefined) {
		keyError = null;
		if (!file) return;
		const key = file.size <= MAX_FILE ? await file.text() : '';
		if (privateKey(key)) uci.set('basicstation', id, 'key', key);
		else keyError = t('bst.err_key_file');
	}

	/** The station takes one entry per kind of server. */
	const taken = (kind: string, id?: string) =>
		uci
			.sections('basicstation', 'auth')
			.some((s) => s['.name'] !== id && String(s.cred || 'tc') === kind);
	const kindTaken = (id: string) => (v: string) => (taken(v || 'tc', id) ? 'bst.err_cred' : null);
	const keyMissing = (id: string) => (v: string) =>
		needs(v).includes('key') && !get(id, 'key') ? 'bst.err_key' : null;
</script>

{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('bst.servers')} description={t('bst.servers_help')}>
	<SectionList
		config="basicstation"
		type="auth"
		testid="bst-auth"
		columns={[
			{
				option: 'cred',
				label: t('bst.field_cred'),
				format: (v) => t(`bst.option_cred_${v || 'tc'}`),
			},
			{
				option: 'addr',
				label: t('bst.server'),
				mono: true,
				format: (v, id) => (v ? `${v}:${get(id, 'port')}` : t('bst.not_set')),
			},
			{
				option: 'mode',
				label: t('bst.field_mode'),
				format: (v) => t(`bst.option_mode_${v || 'no'}`),
			},
		]}
		defaults={{
			cred: taken('tc') ? 'cups' : 'tc',
			mode: 'server',
			...Object.fromEntries(
				KINDS.flatMap((k) => (saved[k]?.text ? [[k, saved[k].path]] : [])),
			),
		}}
		addLabel={t('bst.add_server')}
		editTitle={t('bst.server')}
		empty={t('bst.no_server')}
		editor={server}
	/>
</Section>

<Section title={t('bst.certificates')} description={t('bst.certificates_help')}>
	{#each KINDS as kind (kind)}
		<div class="flex flex-col gap-2">
			<FileField
				bind:this={inputs[kind]}
				label={t(`bst.cert_${kind}`)}
				description={saved[kind]?.text ? saved[kind].path : t('bst.no_certificate')}
				accept=".crt,.cer,.pem"
				error={failed[kind]}
				disabled={!canUpload || busy}
				onfiles={([file]) => (files[kind] = file)}
				testid="bst-cert-{kind}"
			/>
			<div class="flex flex-wrap gap-2">
				<Button
					icon={Upload}
					disabled={!files[kind] || !canUpload || busy}
					onclick={() => upload(kind)}
					testid="bst-upload-{kind}">{t('bst.upload')}</Button
				>
				{#if saved[kind]?.text}
					<Button
						kind="ghost"
						icon={Eye}
						onclick={() => {
							shown = kind;
							showing = true;
						}}
						testid="bst-show-{kind}">{t('bst.show')}</Button
					>
				{/if}
			</div>
		</div>
	{/each}
</Section>

<Modal bind:open={showing} title={t(`bst.cert_${shown}`)}>
	<Output text={saved[shown]?.text ?? ''} label={t(`bst.cert_${shown}`)} />
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (showing = false)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>

{#snippet server(id: string)}
	{@const needed = needs(mode(id))}
	<Fields>
		<Setting {id} name="cred" description={t('bst.cred_help')} validate={kindTaken(id)} />
		<Setting {id} name="mode" validate={keyMissing(id)} />
		<Setting {id} name="addr" description={t('bst.addr_help')} />
		<Setting {id} name="port" />
		{#if needed.includes('trust')}
			<Setting {id} name="trust" required description={t('bst.path_help')} />
		{/if}
		{#if needed.includes('crt')}<Setting {id} name="crt" required />{/if}
		{#if needed.includes('token')}
			<Setting {id} name="token" required description={t('bst.token_help')} />
		{/if}
		{#if needed.includes('key')}
			<div class="flex flex-col gap-2">
				<FileField
					label={t('bst.field_key')}
					description={t(get(id, 'key') ? 'bst.key_set' : 'bst.key_unset')}
					accept=".pem,.key"
					error={keyError}
					disabled={!writable}
					onfiles={([file]) => void readKey(id, file)}
					testid="bst-key-file"
				/>
				{#if writable && get(id, 'key')}
					<div>
						<Button
							kind="ghost"
							size="xs"
							icon={Trash2}
							onclick={() => uci.set('basicstation', id, 'key', null)}
							testid="bst-key-clear">{t('bst.clear_key')}</Button
						>
					</div>
				{/if}
			</div>
		{/if}
	</Fields>
{/snippet}
