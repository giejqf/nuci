<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- /etc/qosify/00-defaults.conf: saved at once, and loaded when qosify runs. -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Form,
		getNuciContext,
		Loading,
		Section,
		TextArea,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { qosifyApi, type RulesResult } from './api';
	import { rules } from './validate';

	interface Props {
		host: HostContext;
		running: boolean;
		reload: () => Promise<void>;
	}
	let { host, running, reload }: Props = $props();
	const uci = getNuciContext().uci;
	const api = $derived(qosifyApi(host));
	const canEdit = $derived(host.hasAccess('nuci-app-qosify', 'write'));
	// Classes the router has: a new one must be applied before a rule can use it.
	const classes = $derived(uci.sections('qosify', 'class').map((s) => s['.name']));

	let file = $state<RulesResult | null>(null);
	let text = $state('');
	let error = $state('');
	let busy = $state(false);
	let form = $state<{ reveal(): boolean }>();

	async function load() {
		try {
			file = await api.rules();
			text = file.content;
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}
	onMount(load);

	async function save() {
		if (form && !form.reveal()) return;
		busy = true;
		try {
			await api.writeRules(text);
			await load();
			if (running) await reload();
			toasts.success(t('qosify.rules_saved'));
		} catch (e) {
			error = String((e as Error).message ?? e);
		} finally {
			busy = false;
		}
	}
</script>

<Section title={t('qosify.rules')} description={t('qosify.rules_help')}>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if file}
		{#if file.truncated}<Alert kind="warning">{t('qosify.rules_truncated')}</Alert>{/if}
		<Form bind:this={form}>
			<TextArea
				label={file.path}
				description={t('qosify.rules_format')}
				bind:value={text}
				rows={18}
				wrap={false}
				maxlength={65536}
				readonly={!canEdit || file.truncated}
				validate={rules(classes)}
				testid="qosify-rules-editor"
			/>
		</Form>
		{#if canEdit && !file.truncated}
			<div>
				<Button
					kind="primary"
					disabled={text === file.content}
					{busy}
					onclick={save}
					testid="qosify-rules-save">{t('qosify.rules_save')}</Button
				>
			</div>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>
