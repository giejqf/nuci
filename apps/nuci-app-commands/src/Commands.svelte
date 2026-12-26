<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Custom commands (ADR-0011): definitions are uci nuci_commands (staged
	in the host), runs are bounded jobs of nuci.commands. Defining and running are
	separate permissions.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { Download, Play, ScrollText } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		Fields,
		Form,
		formatDateTime,
		getNuciContext,
		Loading,
		Modal,
		Output,
		poll,
		Section,
		SectionList,
		TextArea,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { commandsApi, type Job } from './api';
	import { argsError, commandLine, idError, pathError, toArgs } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(commandsApi(host));
	const canEdit = $derived(host.uci.canWrite('nuci_commands'));
	const canRun = $derived(host.hasAccess('nuci-commands-run', 'write'));

	let error = $state('');
	let busy = $state(false);
	/** The command whose last run is shown. */
	let selected = $state('');
	let job = $state<Job | null>(null);
	/** The command waiting for its additional arguments. */
	let asking = $state('');
	let askOpen = $state(false);
	let extra = $state('');
	let askForm = $state<{ reveal(): boolean }>();

	const ids = $derived(uci.sections('nuci_commands', 'command').map((s) => s['.name']));
	const get = (id: string, option: string) => uci.get('nuci_commands', id, option);
	const text = (v: unknown) => (typeof v === 'string' ? v : '');
	const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);
	const title = (id: string) => text(get(id, 'name')) || id;
	const lineOf = (id: string) => commandLine(text(get(id, 'executable')), list(get(id, 'args')));

	/** The router runs the applied definition, not the edited one. */
	const changed = (id: string) =>
		['executable', 'args', 'param', 'timeout'].some(
			(key) =>
				JSON.stringify(get(id, key)) !==
				JSON.stringify(host.uci.getBase('nuci_commands', id, key)),
		);
	const pending = $derived(ids.some(changed));
	const working = $derived(busy || uci.busy || !!job?.running);

	const message = (e: unknown) => String((e as Error)?.message ?? e);

	async function refresh() {
		const id = selected;
		if (!id) return;
		try {
			const state = await api.status(id);
			if (id === selected) job = state;
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('nuci_commands').catch((e: unknown) => (error = message(e)));
		// A finished job does not change any more: its output is up to 64 KiB.
		return poll(async () => (job && !job.running ? undefined : refresh()), 1500);
	});

	function show(id: string) {
		selected = id;
		job = null;
		void refresh();
	}

	function start(id: string) {
		if (get(id, 'param') !== '1') return void run(id, []);
		asking = id;
		extra = '';
		askOpen = true;
	}

	function confirmRun() {
		if (!askForm?.reveal()) return;
		askOpen = false;
		void run(asking, toArgs(extra));
	}

	async function run(id: string, args: string[]) {
		busy = true;
		error = '';
		selected = id;
		job = null;
		try {
			job = await api.run(id, args);
		} catch (e) {
			selected = '';
			error = t('commands.refused', { error: message(e) });
		} finally {
			busy = false;
		}
	}

	function download() {
		if (!job) return;
		const url = URL.createObjectURL(
			new Blob([job.output], { type: 'text/plain;charset=utf-8' }),
		);
		const a = document.createElement('a');
		a.href = url;
		a.download = `${job.id}.txt`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
</script>

{#if !canEdit && !canRun}<Alert>{t('ui.readonly')}</Alert>
{:else if !canEdit}<Alert>{t('commands.read_only')}</Alert>
{:else if !canRun}<Alert>{t('commands.no_run')}</Alert>{/if}
{#if error}<Alert kind="error" testid="cmd-error">{error}</Alert>{/if}
{#if pending && canRun}<Alert>{t('commands.apply')}</Alert>{/if}

<Section title={t('commands.list')} description={t('commands.help')} testid="cmd-config">
	{#if uci.isLoaded('nuci_commands')}
		<SectionList
			config="nuci_commands"
			type="command"
			testid="cmd"
			columns={[
				{ option: 'name', label: t('commands.name'), format: (_, id) => title(id) },
				{
					option: 'executable',
					label: t('commands.line'),
					mono: true,
					format: (_, id) => lineOf(id),
				},
				{
					option: 'timeout',
					label: t('commands.timeout'),
					format: (v) => t('commands.seconds', { n: text(v) || '30' }),
				},
			]}
			named={{
				label: t('commands.id'),
				description: t('commands.id_help'),
				placeholder: 'disk_report',
				validate: idError,
			}}
			defaults={{ param: '0', timeout: '30' }}
			addLabel={t('commands.add')}
			editTitle={t('commands.editor')}
			empty={t('commands.empty')}
			editor={definition}
			rowActions={actions}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if selected}
	<Section
		title={t('commands.output', { name: title(selected) })}
		description={t('commands.limits')}
	>
		{#snippet actions()}
			{#if job?.running}
				<Badge kind="info" testid="cmd-running">{t('commands.working')}</Badge>
			{:else if job?.rc != null}
				<Badge kind={job.rc === 0 ? 'success' : 'error'} testid="cmd-exit"
					>{t('commands.exit', { code: job.rc })}</Badge
				>
			{/if}
		{/snippet}
		{#if job && (job.running || job.rc != null)}
			{#if job.started}
				<p class="text-base-content/70 text-sm">
					{t('commands.started', { time: formatDateTime(job.started) })}
				</p>
			{/if}
			{#if !job.running && job.truncated}
				<Alert kind="warning">{t('commands.truncated')}</Alert>
			{:else if job.rc === 137}
				<Alert kind="warning">{t('commands.timed_out')}</Alert>
			{/if}
			<Output
				wrap={false}
				text={job.output}
				label={t('commands.output', { name: title(selected) })}
				empty={t('commands.no_output')}
				testid="cmd-output"
			/>
			<div>
				<Button
					icon={Download}
					disabled={job.running || !job.output}
					onclick={download}
					testid="cmd-download">{t('commands.download')}</Button
				>
			</div>
		{:else if job}
			<p class="text-base-content/70 text-sm" data-testid="cmd-never">
				{t('commands.never')}
			</p>
		{:else}
			<Loading />
		{/if}
	</Section>
{/if}

{#snippet actions(id: string)}
	<Button
		kind="ghost"
		size="xs"
		icon={ScrollText}
		label={t('commands.show', { name: title(id) })}
		onclick={() => show(id)}
		testid="cmd-show-{id}"
	/>
	{#if canRun}
		<Button
			size="xs"
			icon={Play}
			disabled={working || changed(id)}
			onclick={() => start(id)}
			testid="cmd-run-{id}">{t('commands.run')}</Button
		>
	{/if}
{/snippet}

{#snippet definition(id: string)}
	{@const at = `nuci_commands.${id}`}
	<Fields>
		<TextField label={t('commands.name')} uci="{at}.name" maxlength={120} testid="cmd-title" />
		<TextField
			label={t('commands.timeout')}
			uci="{at}.timeout"
			description={t('commands.timeout_help')}
			validate={validators.all(validators.required, validators.integer(1, 300))}
			testid="cmd-timeout"
		/>
		<TextField
			label={t('commands.executable')}
			uci="{at}.executable"
			description={t('commands.executable_help')}
			placeholder="/bin/df"
			validate={validators.all(validators.required, pathError)}
			testid="cmd-executable"
		/>
		<Toggle
			label={t('commands.param')}
			uci="{at}.param"
			default={false}
			description={t('commands.param_help')}
			testid="cmd-param"
		/>
		<TextArea
			label={t('commands.args')}
			value={list(get(id, 'args')).join('\n')}
			rows={4}
			description={t('commands.args_help')}
			validate={argsError}
			readonly={!canEdit}
			onchange={(v) => {
				const args = toArgs(v);
				if (!argsError(v)) uci.set('nuci_commands', id, 'args', args.length ? args : null);
			}}
			testid="cmd-args"
		/>
	</Fields>
{/snippet}

<Modal
	bind:open={askOpen}
	title={t('commands.run_title', { name: title(asking) })}
	testid="cmd-ask"
>
	{#if askOpen}
		<Form bind:this={askForm}>
			<TextArea
				label={t('commands.extra')}
				bind:value={extra}
				rows={4}
				description={t('commands.extra_help', { line: lineOf(asking) })}
				validate={argsError}
				testid="cmd-extra"
			/>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (askOpen = false)}>{t('ui.cancel')}</Button>
		<Button kind="primary" icon={Play} onclick={confirmRun} testid="cmd-start"
			>{t('commands.run')}</Button
		>
	{/snippet}
</Modal>
