<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	DNS provider credentials of one certificate. Write-only: which variables
	are set is shown, their values are not. What is typed is staged on top of
	the list as it was when the dialog opened.
-->
<script lang="ts">
	import { Plus } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { Alert, asList, Button, Fields, getNuciContext, TextField } from '@nuci/ui';
	import { untrack } from 'svelte';
	import type { Provider, ProviderOption } from './api';
	import {
		credentialNames,
		credentialValidator,
		nameValidator,
		withCredentials,
	} from './credentials';

	let { section, provider }: { section: string; provider: Provider | undefined } = $props();
	const uci = getNuciContext().uci;

	let stored = $state(untrack(() => asList(uci.get('acme', section, 'credentials'))));
	let typed = $state<Record<string, string>>({});
	/** For providers that do not say which variables they read. */
	let extra = $state([{ name: '', value: '' }]);
	const saved = $derived(credentialNames(stored));
	const documented = $derived((provider?.options.length ?? 0) + (provider?.alt.length ?? 0) > 0);

	function stage() {
		const next = withCredentials(stored, [
			...Object.entries(typed),
			...extra.map((e) => [e.name, e.value] as const),
		]);
		uci.set('acme', section, 'credentials', next.length ? next : null);
	}

	function clear() {
		stored = [];
		typed = {};
		extra = [{ name: '', value: '' }];
		stage();
	}
</script>

{#snippet field(o: ProviderOption)}
	<TextField
		label={o.name}
		type="password"
		autocomplete="off"
		description={o.title}
		placeholder={saved.includes(o.name) ? t('acme.cred_set') : ''}
		validate={credentialValidator}
		bind:value={
			() => typed[o.name] ?? '',
			(v) => {
				typed[o.name] = v;
				stage();
			}
		}
		testid="acme-cred-{o.name}"
	/>
{/snippet}

{#if saved.length}
	<div class="mt-2">
		<Alert testid="acme-cred-saved">
			{t('acme.cred_saved', { names: saved.join(', ') })}
			{#snippet actions()}
				<Button onclick={clear} testid="acme-cred-clear">{t('acme.cred_clear')}</Button>
			{/snippet}
		</Alert>
	</div>
{/if}
{#if provider && documented}
	{#if provider.options.length}
		<Fields
			>{#each provider.options as o (o.name)}{@render field(o)}{/each}</Fields
		>
	{/if}
	{#if provider.alt.length}
		{#if provider.options.length}<p class="mt-2 text-sm">{t('acme.cred_alt')}</p>{/if}
		<Fields
			>{#each provider.alt as o (o.name)}{@render field(o)}{/each}</Fields
		>
	{/if}
{:else if provider}
	<p class="mt-2 text-sm">{t('acme.cred_manual')}</p>
	<Fields>
		{#each extra as e, i (i)}
			<TextField
				label={t('acme.cred_name')}
				placeholder="API_KEY"
				validate={nameValidator}
				bind:value={
					() => e.name,
					(v) => {
						e.name = v;
						stage();
					}
				}
				testid="acme-cred-name-{i}"
			/>
			<TextField
				label={t('acme.cred_value')}
				type="password"
				autocomplete="off"
				validate={credentialValidator}
				bind:value={
					() => e.value,
					(v) => {
						e.value = v;
						stage();
					}
				}
				testid="acme-cred-value-{i}"
			/>
		{/each}
	</Fields>
	<div>
		<Button icon={Plus} onclick={() => extra.push({ name: '', value: '' })}
			>{t('acme.cred_add')}</Button
		>
	</div>
{/if}
