<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section } from '@nuci/ui';
	import Browser from './Browser.svelte';
	import Editor from './Editor.svelte';
	import { defaults, layout, type Layout } from './editor';
	let { host }: { host: HostContext } = $props();
	let tab = $state('browser'),
		refresh = $state(0),
		dirty = $state(false),
		file = $state(''),
		asHex = $state(false),
		prefs = $state<Layout>({ ...defaults }),
		ready = $state(false);
	onMount(() => {
		try {
			prefs = layout(JSON.parse(localStorage.getItem('nuci.filemanager.layout') ?? 'null'));
		} catch {
			prefs = { ...defaults };
		}
		ready = true;
	});
	$effect(() => {
		const value = JSON.stringify(prefs);
		if (ready)
			try {
				localStorage.setItem('nuci.filemanager.layout', value);
			} catch {
				/* Preferences are optional when browser storage is unavailable. */
			}
	});
	function tabKey(e: KeyboardEvent) {
		const keys = ['browser', ...(file ? ['editor'] : []), 'settings', 'help'];
		let i = keys.indexOf(tab);
		if (e.key === 'ArrowRight') i = (i + 1) % keys.length;
		else if (e.key === 'ArrowLeft') i = (i + keys.length - 1) % keys.length;
		else if (e.key === 'Home') i = 0;
		else if (e.key === 'End') i = keys.length - 1;
		else return;
		e.preventDefault();
		tab = keys[i] ?? 'browser';
		document.getElementById('filemanager-tab-' + tab)?.focus();
	}
</script>

<div role="tablist" class="tabs tabs-border my-3">
	{#each ['browser', 'editor', 'settings', 'help'] as key (key)}<button
			role="tab"
			tabindex={tab === key ? 0 : -1}
			onkeydown={tabKey}
			class="tab {tab === key ? 'tab-active' : 'text-base-content/70'}"
			aria-selected={tab === key}
			aria-controls={`filemanager-panel-${key}`}
			id={`filemanager-tab-${key}`}
			disabled={key === 'editor' && !file}
			onclick={() => (tab = key)}>{t(`filemanager.${key}`)}</button
		>{/each}
</div>
{#if ready}
	<div
		role="tabpanel"
		id="filemanager-panel-browser"
		aria-labelledby="filemanager-tab-browser"
		hidden={tab !== 'browser'}
	>
		<Browser
			{refresh}
			{host}
			{prefs}
			onedit={(path, hex) => {
				if (dirty && path !== file) {
					host.notify('warning', t('filemanager.unsaved'));
					return;
				}
				file = path;
				asHex = hex;
				tab = 'editor';
			}}
		/>
	</div>
	<div
		role="tabpanel"
		id="filemanager-panel-editor"
		aria-labelledby="filemanager-tab-editor"
		hidden={tab !== 'editor'}
	>
		{#if file}{#key file}<Editor
					onsaved={() => refresh++}
					ondirty={(value) => (dirty = value)}
					{host}
					{file}
					{asHex}
					{prefs}
					onclose={() => {
						file = '';
						tab = 'browser';
					}}
				/>{/key}{/if}
	</div>
	<div
		hidden={tab !== 'settings'}
		role="tabpanel"
		id="filemanager-panel-settings"
		aria-labelledby="filemanager-tab-settings"
	>
		<Section title={t('filemanager.settings')} description={t('filemanager.settings_help')}>
			{#each ['height', 'editorHeight', 'nameWidth', 'sizeWidth'] as key (key)}<label
					class="block my-3"
					><span class="label text-base-content">{t(`filemanager.setting_${key}`)}</span
					><input
						class="input w-full"
						type="number"
						min={key.includes('Width') ? 80 : 160}
						max={key.includes('Width') ? 800 : 1200}
						value={prefs[key as keyof Layout] as number}
						onchange={(e) =>
							(prefs = layout({
								...prefs,
								[key]: Number(e.currentTarget.value),
							}))}
					/></label
				>{/each}
			<label class="flex gap-2 my-3"
				><input class="checkbox" type="checkbox" bind:checked={prefs.lineNumbers} />{t(
					'filemanager.line_numbers',
				)}</label
			><label class="flex gap-2 my-3"
				><input class="checkbox" type="checkbox" bind:checked={prefs.hidden} />{t(
					'filemanager.hidden',
				)}</label
			><button class="btn btn-sm" onclick={() => (prefs = { ...defaults })}
				>{t('filemanager.reset_settings')}</button
			>
		</Section>
	</div>
	<div
		hidden={tab !== 'help'}
		role="tabpanel"
		id="filemanager-panel-help"
		aria-labelledby="filemanager-tab-help"
	>
		<Section title={t('filemanager.help_title')}
			><p>{t('filemanager.help_browser')}</p>
			<p>{t('filemanager.help_editor')}</p>
			<p>{t('filemanager.help_copy')}</p>
			<p>{t('filemanager.protected')}</p>
			<p>{t('filemanager.privileged')}</p></Section
		>
	</div>
{/if}
