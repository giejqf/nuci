<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → File manager: a directory view, an editor for one file at a time
	and layout settings that are kept in this browser.
-->
<script lang="ts">
	import { RotateCcw } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Button, Fields, Section, Tabs, TextField, toasts, Toggle, validators } from '@nuci/ui';
	import Browser from './Browser.svelte';
	import { bounds, defaults, layout, SIZES } from './editor';
	import Editor from './Editor.svelte';

	let { host }: { host: HostContext } = $props();
	const STORE = 'nuci.filemanager.layout';

	let prefs = $state(stored());
	let active = $state('browser');
	let file = $state('');
	let dirty = $state(false);
	let browser: Browser | undefined = $state();

	const tabs = $derived(
		['browser', ...(file ? ['editor'] : []), 'layout'].map((id) => ({
			id,
			label: t(`filemanager.${id}`),
		})),
	);

	function stored() {
		try {
			return layout(JSON.parse(localStorage.getItem(STORE) ?? 'null'));
		} catch {
			return { ...defaults };
		}
	}
	$effect(() => {
		const value = JSON.stringify(prefs);
		try {
			localStorage.setItem(STORE, value);
		} catch {
			// Preferences are optional: browser storage may be unavailable.
		}
	});

	function edit(path: string) {
		if (dirty && path !== file) {
			toasts.warning(t('filemanager.unsaved', { name: file }));
			return;
		}
		file = path;
		active = 'editor';
	}
	function close() {
		file = '';
		dirty = false;
		active = 'browser';
	}
	const shown = (tab: string) => (active === tab ? 'contents' : 'hidden');
</script>

<Tabs {tabs} bind:active>
	<!-- Hidden, not removed: the directory and unsaved text survive a change of tabs. -->
	<div class={shown('browser')}>
		<Browser bind:this={browser} {host} bind:prefs onedit={edit} />
	</div>
	<div class={shown('editor')}>
		{#if file}
			{#key file}
				<Editor
					{host}
					{file}
					bind:prefs
					bind:dirty
					onclose={close}
					onsaved={() => browser?.reload()}
				/>
			{/key}
		{/if}
	</div>
	<div class={shown('layout')}>
		<Section title={t('filemanager.layout')} description={t('filemanager.layout_help')}>
			{#snippet actions()}
				<Button icon={RotateCcw} onclick={() => (prefs = { ...defaults })}
					>{t('filemanager.reset_layout')}</Button
				>
			{/snippet}
			<Fields>
				{#each SIZES as key (key)}
					{@const [min, max] = bounds(key)}
					{@const check = validators.integer(min, max)}
					<TextField
						label={t(`filemanager.layout.${key}`)}
						value={String(prefs[key])}
						validate={check}
						onchange={(v) => {
							if (v && !check(v)) prefs[key] = Number(v);
						}}
						testid={`filemanager-layout-${key}`}
					/>
				{/each}
				<Toggle label={t('filemanager.line_numbers')} bind:checked={prefs.lineNumbers} />
			</Fields>
		</Section>
	</div>
</Tabs>
