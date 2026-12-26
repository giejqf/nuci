<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Firewall → General: fw4 defaults and a preview of the generated ruleset. -->
<script lang="ts">
	import { Eye } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		errorText,
		Fields,
		Form,
		Loading,
		Modal,
		Output,
		Page,
		Section,
		Select,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { rpc, uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import { policyOptions } from './options';

	let error = $state('');
	let preview = $state<{ title: string; text: string; truncated: boolean } | null>(null);
	let loading = $state(false);
	const d = '@defaults[0]';

	onMount(() => {
		uci.load('firewall').catch((e) => (error = errorText(e)));
	});

	async function show(kind: 'preview' | 'ruleset') {
		loading = true;
		try {
			const r = await rpc.nuci.firewall[kind]();
			preview = { title: t(`firewall.${kind}_title`), ...r };
		} catch (e) {
			error = errorText(e);
		} finally {
			loading = false;
		}
	}
</script>

<Page
	title={t('firewall.general_title')}
	description={t('firewall.general_help')}
	readonly={!session.canWriteUci('firewall')}
>
	{#snippet actions()}
		<Button icon={Eye} disabled={loading} onclick={() => show('preview')} testid="fw-preview"
			>{t('firewall.preview')}</Button
		>
		<Button icon={Eye} disabled={loading} onclick={() => show('ruleset')} testid="fw-ruleset"
			>{t('firewall.ruleset')}</Button
		>
	{/snippet}
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if uci.isLoaded('firewall')}
		<Form class="flex flex-col gap-5">
			<Section title={t('firewall.defaults')}>
				<Fields columns={3}>
					<Select
						label={t('firewall.input')}
						uci="firewall.{d}.input"
						options={policyOptions()}
						testid="fw-input"
					/>
					<Select
						label={t('firewall.output')}
						uci="firewall.{d}.output"
						options={policyOptions()}
					/>
					<Select
						label={t('firewall.forward')}
						uci="firewall.{d}.forward"
						options={policyOptions()}
						testid="fw-forward"
					/>
					<Toggle
						label={t('firewall.syn_flood')}
						uci="firewall.{d}.syn_flood"
						default={false}
					/>
					<Toggle
						label={t('firewall.drop_invalid')}
						uci="firewall.{d}.drop_invalid"
						default={false}
					/>
				</Fields>
			</Section>
			<Section title={t('firewall.offloading')} description={t('firewall.offloading_help')}>
				<Fields>
					<Toggle
						label={t('firewall.flow_offloading')}
						uci="firewall.{d}.flow_offloading"
						default={false}
					/>
					{#if uci.get('firewall', d, 'flow_offloading') === '1'}
						<Toggle
							label={t('firewall.flow_offloading_hw')}
							uci="firewall.{d}.flow_offloading_hw"
							default={false}
						/>
					{/if}
				</Fields>
			</Section>
		</Form>
	{:else if !error}
		<Loading />
	{/if}
</Page>

<Modal
	open={preview !== null}
	title={preview?.title ?? ''}
	onclose={() => (preview = null)}
	testid="fw-preview-modal"
>
	{#if preview}
		{#if preview.truncated}<Alert kind="warning">{t('firewall.truncated')}</Alert>{/if}
		<Output text={preview.text} label={preview.title} testid="fw-preview-text" />
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (preview = null)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>
