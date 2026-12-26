<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Editor of SmartDNS's own list files. They are written at once, not staged. -->
<script lang="ts">
	import { Save } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Alert, Button, Loading, Section, Select, TextArea, toasts } from '@nuci/ui';
	import { SvelteMap } from 'svelte/reactivity';
	import { FILES, smartdnsApi, type SmartdnsFile, type SmartdnsFileName } from './api';

	let { host }: { host: HostContext } = $props();
	const api = $derived(smartdnsApi(host));
	const canWrite = $derived(host.hasAccess('nuci-app-smartdns', 'write'));

	const PATHS: Record<SmartdnsFileName, string> = {
		custom: '/etc/smartdns/custom.conf',
		address: '/etc/smartdns/address.conf',
		blacklist: '/etc/smartdns/blacklist-ip.conf',
		forwarding: '/etc/smartdns/domain-forwarding.list',
		block: '/etc/smartdns/domain-block.list',
	};

	let name = $state<SmartdnsFileName>('custom');
	const files = new SvelteMap<string, SmartdnsFile>();
	/** Edited text by file, so choosing another file loses nothing. */
	const drafts = new SvelteMap<string, string>();
	let saving = $state(false);
	let error = $state('');

	const file = $derived(files.get(name));
	const text = $derived(drafts.get(name) ?? file?.content ?? '');
	const dirty = $derived(!!file && text !== file.content);

	async function load(which: SmartdnsFileName) {
		try {
			files.set(which, await api.getFile(which));
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	$effect(() => {
		if (!files.has(name)) void load(name);
	});

	async function save() {
		const which = name;
		saving = true;
		try {
			await api.writeFile(which, text);
			await load(which);
			drafts.delete(which);
			toasts.success(t('app.smartdns.files.saved'));
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			saving = false;
		}
	}

	/** One /ubus request carries at most 64 KiB, JSON escapes included. */
	const fits = (value: string) =>
		new TextEncoder().encode(JSON.stringify(value)).length <= 60 * 1024
			? null
			: 'app.smartdns.err.file_size';
</script>

<Section title={t('app.smartdns.files.title')} description={t('app.smartdns.files.help')}>
	<Select
		label={t('app.smartdns.files.file')}
		description={t(`app.smartdns.files.${name}`)}
		bind:value={() => name, (v) => (name = v as SmartdnsFileName)}
		options={FILES.map((id) => ({ value: id, label: PATHS[id] }))}
		testid="smartdns-file"
	/>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if file}
		{#if file.truncated}
			<Alert kind="warning">{t('app.smartdns.files.truncated')}</Alert>
		{/if}
		<TextArea
			label={t('app.smartdns.files.content')}
			bind:value={() => text, (v) => drafts.set(name, v)}
			rows={16}
			wrap={false}
			readonly={!canWrite || file.truncated || saving}
			validate={file.truncated ? undefined : fits}
			testid="smartdns-file-editor"
		/>
		{#if canWrite}
			<div class="flex flex-wrap justify-end gap-2">
				<Button kind="ghost" disabled={!dirty || saving} onclick={() => drafts.delete(name)}
					>{t('app.smartdns.files.discard')}</Button
				>
				<Button
					kind="primary"
					icon={Save}
					busy={saving}
					disabled={!dirty || !!fits(text)}
					onclick={() => void save()}
					testid="smartdns-file-save">{t('app.smartdns.files.save')}</Button
				>
			</div>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>
