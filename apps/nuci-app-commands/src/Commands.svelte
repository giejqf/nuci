<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, TextField, Toggle, Modal, poll } from '@nuci/ui';
	import { onMount } from 'svelte';
	import { commandsApi, type Job } from './api';
	import { idOk, pathOk, parseArgs } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(commandsApi(host)),
		canEdit = $derived(host.uci.canWrite('nuci_commands')),
		canRun = $derived(host.hasAccess('nuci-commands-run', 'write'));
	let error = $state(''),
		busy = $state(false),
		open = $state(false),
		editing = $state<string | null>(null),
		id = $state(''),
		name = $state(''),
		executable = $state(''),
		args = $state('[]'),
		param = $state(false),
		timeout = $state('30'),
		dialogError = $state(''),
		extra = $state('[]'),
		selected = $state(''),
		job = $state<Job | null>(null);
	const working = $derived(busy || uci.busy || !!job?.running);
	const pending = $derived(
		uci
			.sections('nuci_commands', 'command')
			.some((s) =>
				['name', 'executable', 'args', 'param', 'timeout'].some(
					(k) =>
						JSON.stringify(uci.get('nuci_commands', s['.name'], k)) !==
						JSON.stringify(host.uci.getBase('nuci_commands', s['.name'], k)),
				),
			),
	);
	const scalar = (v: unknown) => (typeof v === 'string' ? v : '');
	async function refresh() {
		if (selected)
			try {
				job = await api.status(selected);
			} catch (e) {
				error = String(e);
			}
	}
	onMount(() => {
		void host.uci.load('nuci_commands').catch((e: unknown) => (error = String(e)));
		return poll(refresh, 1500);
	});
	function edit(key: string | null) {
		editing = key;
		const s = key ? uci.getSection('nuci_commands', key) : undefined;
		id = key ?? '';
		name = scalar(s?.name);
		executable = scalar(s?.executable);
		args = JSON.stringify(s?.args ?? []);
		param = s?.param === '1';
		timeout = scalar(s?.timeout) || '30';
		dialogError = '';
		open = true;
	}
	function done() {
		if (!canEdit) {
			open = false;
			return;
		}
		const a = parseArgs(args);
		if (
			!idOk(id) ||
			!pathOk(executable) ||
			!a ||
			!/^\d{1,3}$/.test(timeout) ||
			Number(timeout) < 1 ||
			Number(timeout) > 300 ||
			(id !== editing && uci.getSection('nuci_commands', id))
		) {
			dialogError = t('commands.invalid');
			return;
		}
		const values = { name, executable, args: a, param: param ? '1' : '0', timeout };
		if (!editing) uci.add('nuci_commands', 'command', id, values);
		else if (id !== editing) {
			const old = uci.getSection('nuci_commands', editing);
			const opts: Record<string, string | string[]> = {};
			for (const [k, v] of Object.entries(old ?? {}))
				if (!k.startsWith('.') && (typeof v === 'string' || Array.isArray(v))) opts[k] = v;
			uci.remove('nuci_commands', editing);
			uci.add('nuci_commands', 'command', id, { ...opts, ...values });
		} else for (const [k, v] of Object.entries(values)) uci.set('nuci_commands', editing, k, v);
		open = false;
	}
	async function run(key: string, allow: boolean) {
		const a = allow ? parseArgs(extra) : [];
		if (!a) {
			error = t('commands.invalid');
			return;
		}
		busy = true;
		error = '';
		try {
			selected = key;
			job = await api.run(key, a);
		} catch (e) {
			error = String(e);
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

<Section title={t('commands.nav')} description={t('commands.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !canEdit}<p>{t('commands.read_only')}</p>{/if}{#if !canRun}<p>
			{t('commands.no_run')}
		</p>{/if}
	{#if pending}<p role="status">{t('commands.apply')}</p>{/if}
	<div data-testid="cmd-config">
		<button
			type="button"
			class="btn btn-sm"
			disabled={!canEdit || working}
			onclick={() => edit(null)}
			data-testid="cmd-add">{t('commands.add')}</button
		>
		<TextField
			label={t('commands.extra')}
			bind:value={extra}
			readonly={!canRun || working}
			testid="cmd-extra"
		/>
		<div class="overflow-x-auto">
			<table class="table">
				<thead
					><tr
						><th>{t('commands.name')}</th><th>{t('commands.executable')}</th><th
							>{t('commands.run')}</th
						></tr
					></thead
				><tbody>
					{#each uci.sections('nuci_commands', 'command') as s (s['.name'])}<tr
							data-testid={`cmd-row-${s['.name']}`}
							><td>{scalar(s.name) || s['.name']}</td><td class="font-mono"
								>{scalar(s.executable)}</td
							><td
								><div class="flex flex-wrap gap-1">
									<button
										type="button"
										class="btn btn-xs"
										disabled={!canRun || working || pending}
										onclick={() => run(s['.name'], s.param === '1')}
										data-testid={`cmd-run-${s['.name']}`}
										>{t('commands.run')}</button
									><button
										type="button"
										class="btn btn-xs"
										onclick={() => edit(s['.name'])}
										data-testid={`cmd-edit-${s['.name']}`}
										>{t(canEdit ? 'commands.edit' : 'commands.view')}</button
									><button
										type="button"
										class="btn btn-xs"
										disabled={!canEdit || working}
										onclick={() => uci.remove('nuci_commands', s['.name'])}
										data-testid={`cmd-remove-${s['.name']}`}
										>{t('commands.remove')}</button
									>
								</div></td
							></tr
						>
					{:else}<tr><td colspan="3">{t('commands.empty')}</td></tr>{/each}
				</tbody>
			</table>
		</div>
	</div>
</Section>
{#if job}<Section title={t('commands.output')} description={t('commands.timeout_help')}>
		{#if job.running}<p role="status">{t('commands.working')}</p>{:else if job.rc != null}<p
				role="status"
				data-testid="cmd-exit"
			>
				{t('commands.exit', { code: job.rc })}
			</p>{/if}
		<pre
			class="max-h-96 overflow-auto whitespace-pre-wrap"
			data-testid="cmd-output">{job.output}</pre>
		{#if job.truncated}<p>{t('commands.truncated')}</p>{/if}
		<button type="button" class="btn btn-sm" onclick={download} data-testid="cmd-download"
			>{t('commands.download')}</button
		>
	</Section>{/if}
<Modal bind:open title={t('commands.editor')} testid="cmd-editor">
	{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
	<TextField label={t('commands.id')} bind:value={id} readonly={!canEdit} testid="cmd-id" />
	<TextField label={t('commands.name')} bind:value={name} readonly={!canEdit} testid="cmd-name" />
	<TextField
		label={t('commands.executable')}
		bind:value={executable}
		readonly={!canEdit}
		testid="cmd-executable"
	/>
	<TextField label={t('commands.args')} bind:value={args} readonly={!canEdit} testid="cmd-args" />
	<Toggle
		label={t('commands.param')}
		bind:checked={param}
		readonly={!canEdit}
		testid="cmd-param"
	/>
	<TextField
		label={t('commands.timeout')}
		bind:value={timeout}
		readonly={!canEdit}
		testid="cmd-timeout"
	/>
	{#snippet actions()}<button
			type="button"
			class="btn btn-ghost"
			onclick={() => (open = false)}
			data-testid="cmd-cancel">{t('commands.cancel')}</button
		><button type="button" class="btn btn-primary" onclick={done} data-testid="cmd-done"
			>{t('commands.done')}</button
		>{/snippet}
</Modal>
