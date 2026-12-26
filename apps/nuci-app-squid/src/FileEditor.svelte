<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	One file of /etc/squid. Files are saved directly, not staged; `draft` lives
	in the page, so switching tabs does not lose what was typed.
-->
<script lang="ts">
	import { Save, Undo2 } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { Alert, Button, Loading, Section, TextArea, toasts } from '@nuci/ui';
	import type { SquidFileTarget, squidApi } from './api';
	import { fitsRequest, type Draft } from './squid';

	interface Props {
		target: SquidFileTarget;
		/** The path the router uses now. */
		path: string;
		draft: Draft | undefined;
		api: ReturnType<typeof squidApi>;
		canWrite: boolean;
		description: string;
	}
	let { target, path, draft = $bindable(), api, canWrite, description }: Props = $props();

	let error = $state('');
	let saving = $state(false);
	const text = (e: unknown) => String((e as Error)?.message ?? e);
	const dirty = $derived(!!draft && draft.text !== draft.saved);

	async function load() {
		try {
			const file = await api.getFile(target);
			draft = {
				path: file.path,
				saved: file.content,
				text: file.content,
				truncated: file.truncated,
			};
			error = '';
		} catch (e) {
			error = text(e);
		}
	}
	$effect(() => {
		if (draft?.path !== path) void load();
	});

	async function save() {
		if (!draft) return;
		saving = true;
		try {
			const result = await api.writeFile(target, draft.text);
			await load();
			toasts.success(t('squid.saved', { path: result.path }));
		} catch (e) {
			toasts.error(text(e));
		} finally {
			saving = false;
		}
	}
</script>

<Section title={path} {description}>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if draft}
		{#if draft.truncated}<Alert kind="warning">{t('squid.truncated')}</Alert>{/if}
		<TextArea
			label={t('squid.content')}
			bind:value={draft.text}
			rows={18}
			wrap={false}
			readonly={!canWrite || draft.truncated}
			validate={fitsRequest}
			testid="squid-file-editor"
		/>
		{#if canWrite && !draft.truncated}
			<div class="flex flex-wrap justify-end gap-2">
				<Button
					kind="ghost"
					icon={Undo2}
					disabled={!dirty || saving}
					onclick={() => draft && (draft.text = draft.saved)}
					testid="squid-file-discard">{t('squid.discard')}</Button
				>
				<Button
					kind="primary"
					icon={Save}
					disabled={!dirty || !!fitsRequest(draft.text)}
					busy={saving}
					onclick={save}
					testid="squid-file-save">{t('squid.save')}</Button
				>
			</div>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>
