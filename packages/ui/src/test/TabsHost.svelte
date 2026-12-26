<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- An editor with a required field on the tab that is not shown first. -->
<script lang="ts">
	import Form from '../Form.svelte';
	import Tabs from '../Tabs.svelte';
	import TextField from '../TextField.svelte';
	import { required } from '../validators';

	let form = $state<{ reveal(): boolean }>();
	let result = $state('');
	const tabs = [
		{ id: 'one', label: 'One' },
		{ id: 'two', label: 'Two' },
	];
</script>

{#snippet panels(tab: string)}
	{#if tab === 'one'}<p>First panel</p>
	{:else}<TextField label="Server" validate={required} />{/if}
{/snippet}

<Form bind:this={form}
	><Tabs {tabs}>{#snippet children(tab)}{@render panels(tab)}{/snippet}</Tabs></Form
>
<button type="button" onclick={() => (result = String(form?.reveal()))}>Done</button>
<output>{result}</output>
<div data-testid="page">
	<Tabs {tabs}
		>{#snippet children(tab)}{@render panels(tab)}<input aria-label="Notes" />{/snippet}</Tabs
	>
</div>
