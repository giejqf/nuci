<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		getNuciContext,
		Section,
		TextField,
		Toggle,
		Select,
		DynamicList,
		Tabs,
	} from '@nuci/ui';
	import { exampleApi, type Sample, type Entry } from './api';
	import { count, text } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(exampleApi(host));
	let active = $state('form'),
		error = $state(''),
		sample = $state<Sample | null>(null),
		entries = $state<Entry[]>([]),
		busy = $state(false),
		echoInput = $state(''),
		echoResult = $state(''),
		echoError = $state('');
	const tabs = $derived(
		['form', 'view', 'rpc', 'table', 'sections'].map((id) => ({
			id,
			label: t(`example.tab.${id}`),
		})),
	);
	async function refresh() {
		busy = true;
		try {
			const [s, d] = await Promise.all([api.sample(), api.dataset()]);
			sample = s;
			entries = d.entries;
			error = '';
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	onMount(() => {
		void host.uci.load('nuci_example').catch((e: unknown) => (error = String(e)));
		void refresh();
	});
	async function echo() {
		busy = true;
		try {
			const result = await api.echo(echoInput);
			echoResult = result.text;
			echoError = '';
		} catch (e) {
			echoError = String(e);
		} finally {
			busy = false;
		}
	}
	async function demonstrateError() {
		busy = true;
		try {
			await api.echo('x'.repeat(161));
		} catch (e) {
			echoError = String(e);
		} finally {
			busy = false;
		}
	}
	const number = (v: number | null) =>
		v === null ? t('example.missing') : new Intl.NumberFormat(host.locale).format(v);
	function committed(section: string, option: string) {
		const v = uci.getBase('nuci_example', section, option);
		return typeof v === 'string' ? v : t('example.missing');
	}
</script>

<Section title={t('example.nav')} description={t('example.help')}>
	<p data-testid="example-ready">{t('example.isolated')}</p>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !host.uci.canWrite('nuci_example')}<p>{t('example.read_only')}</p>{/if}
</Section>
<Tabs {tabs} bind:active>
	{#snippet children(tab)}
		{#if tab === 'form'}
			<Section title={t('example.form')} description={t('example.form_help')}>
				<TextField
					label={t('example.first')}
					uci="nuci_example.first.first_option"
					validate={text}
					testid="example-first"
				/>
				<Toggle label={t('example.flag')} uci="nuci_example.second.flag" />
				<Select
					label={t('example.select')}
					uci="nuci_example.second.select"
					options={['key1', 'key2'].map((value) => ({
						value,
						label: t(`example.choice.${value}`),
					}))}
				/>
				<TextField
					label={t('example.custom_select')}
					uci="nuci_example.second.select"
					validate={text}
					testid="example-select-custom"
				/>
				<TextField
					label={t('example.password')}
					description={t('example.password_help')}
					uci="nuci_example.third.password_option"
					type="password"
					autocomplete="new-password"
					validate={text}
					testid="example-password"
				/>
				<DynamicList
					label={t('example.list')}
					uci="nuci_example.third.list_option"
					validate={text}
					testid="example-list"
				/>
				{#each ['cats', 'dogs', 'parakeets'] as animal (animal)}<TextField
						label={t(`example.${animal}`)}
						uci={`nuci_example.animals.num_${animal}`}
						validate={count}
						testid={`example-${animal}`}
					/>{/each}
			</Section>
		{:else if tab === 'view'}
			<Section title={t('example.view')} description={t('example.view_help')}
				><dl class="grid grid-cols-2 gap-2" data-testid="example-view">
					<dt>{t('example.first')}</dt>
					<dd>{committed('first', 'first_option')}</dd>
					<dt>{t('example.flag')}</dt>
					<dd>{t(committed('second', 'flag') === '1' ? 'example.yes' : 'example.no')}</dd>
					<dt>{t('example.select')}</dt>
					<dd>{committed('second', 'select')}</dd>
				</dl></Section
			>
		{:else if tab === 'rpc'}
			<Section title={t('example.rpc')} description={t('example.rpc_help')}>
				<button class="btn btn-sm" disabled={busy} onclick={refresh}
					>{t('example.refresh')}</button
				>
				{#if sample}<dl class="grid grid-cols-2 gap-2" data-testid="example-sample">
						{#each ['cats', 'dogs', 'parakeets'] as animal (animal)}<dt>
								{t(`example.${animal}`)}
							</dt>
							<dd data-testid={`example-rpc-${animal}`}>
								{number(sample.counts[animal as keyof Sample['counts']])}
							</dd>{/each}
						<dt>{t('example.synthetic')}</dt>
						<dd>{t(sample.synthetic ? 'example.yes' : 'example.no')}</dd>
						<dt>{t('example.null')}</dt>
						<dd>{t('example.missing')}</dd>
					</dl>{/if}
				<TextField
					label={t('example.echo_input')}
					bind:value={echoInput}
					validate={text}
					testid="example-echo-input"
				/>
				<button class="btn btn-sm" disabled={busy || !!text(echoInput)} onclick={echo}
					>{t('example.echo')}</button
				>
				<p data-testid="example-echo-result">{echoResult}</p>
				<button class="btn btn-sm" disabled={busy} onclick={demonstrateError}
					>{t('example.error_demo')}</button
				>
				{#if echoError}<p role="status" data-testid="example-echo-error">
						{t('example.error', { message: echoError })}
					</p>{/if}
			</Section>
		{:else if tab === 'table'}
			<Section title={t('example.table')} description={t('example.dataset_help')}>
				<!-- Scrollable table: focusable so keyboard users can scroll it. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					role="region"
					aria-label={t('ui.table.region')}
					tabindex="0"
					class="overflow-x-auto"
				>
					<table class="table" data-testid="example-table">
						<caption class="sr-only">{t('example.table')}</caption><thead
							><tr
								><th scope="col">{t('example.kind')}</th><th scope="col"
									>{t('example.value')}</th
								><th scope="col">{t('example.items')}</th></tr
							></thead
						><tbody
							>{#each entries as entry (entry.id)}<tr
									><th scope="row">{t(`example.dataset.${entry.id}`)}</th><td
										>{entry.value}</td
									><td>{entry.items.join(', ')}</td></tr
								>{/each}</tbody
						>
					</table>
				</div>
			</Section>
		{:else}
			<Section title={t('example.sections')} description={t('example.dataset_help')}>
				{#each entries as entry (entry.id)}<fieldset
						class="fieldset border border-base-300 rounded-box p-3 my-3"
					>
						<legend>{t(`example.dataset.${entry.id}`)}</legend>
						<dl class="grid grid-cols-2 gap-2">
							<dt>{t('example.value')}</dt>
							<dd>{entry.value}</dd>
							<dt>{t('example.items')}</dt>
							<dd>{entry.items.join(', ')}</dd>
						</dl>
					</fieldset>{/each}
			</Section>
		{/if}
	{/snippet}
</Tabs>
