<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Terminal session in a container; closing the dialog ends the command. -->
<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { t } from '@nuci/i18n';
	import { Alert, Button, Loading, Modal, poll } from '@nuci/ui';
	import { decodeBytes, encodeBytes, type dockerApi, type Resource } from './api';
	import { message } from './jobs.svelte';
	import { nameOf } from './resources';
	import { Terminal, terminalKey } from './terminal';

	let { api }: { api: ReturnType<typeof dockerApi> } = $props();

	let open = $state(false);
	let name = $state('');
	let id = $state('');
	let running = $state(false);
	let screen = $state('');
	let error = $state('');
	let lost = $state(false);
	let terminal = new Terminal();
	let decoder = new TextDecoder();
	let offset = 0;
	let sends = Promise.resolve();
	let area = $state<HTMLTextAreaElement>();

	export async function start(row: Resource, command: string[], user: string) {
		name = nameOf(row);
		id = screen = error = '';
		lost = running = false;
		open = true;
		try {
			const out = await api.consoleBegin({ id: row.id, command, ...(user && { user }) });
			terminal = new Terminal();
			decoder = new TextDecoder();
			offset = 0;
			if (!open) return void api.consoleClose(out.id);
			id = out.id;
			running = true;
			await tick();
			area?.focus();
		} catch {
			error = t('dockerman.error.console_busy');
		}
	}

	$effect(() => {
		if (running) return poll(read, 500);
	});
	async function read() {
		const session = id;
		try {
			const s = await api.consoleStatus(session, offset);
			if (session !== id) return;
			offset = s.offset;
			screen = terminal.write(decoder.decode(decodeBytes(s.data), { stream: true }));
			running = s.running;
			lost ||= s.truncated;
			if (s.error) error = message(s.error);
		} catch (e) {
			error = String((e as Error).message ?? e);
			running = false;
		}
	}

	function send(text: string) {
		const session = id;
		if (!running) return;
		const bytes = new TextEncoder().encode(text);
		sends = sends
			.then(async () => {
				for (let i = 0; i < bytes.length; i += 4096)
					await api.consoleWrite(session, encodeBytes(bytes.slice(i, i + 4096)));
			})
			.catch(() => {
				// Input after the command has ended; the next status says so.
			});
	}
	function key(event: KeyboardEvent) {
		// Shift+Tab leaves the terminal, so the keyboard is not trapped in it.
		if (event.key === 'Tab' && event.shiftKey) return;
		const text = terminalKey(event);
		if (text === null) return;
		event.preventDefault();
		event.stopPropagation();
		send(text);
	}
	function close() {
		open = running = false;
		if (id) void api.consoleClose(id).catch(() => {});
		id = '';
	}
	onDestroy(close);
</script>

<Modal
	{open}
	title={t('dockerman.title', { action: t('dockerman.terminal'), name })}
	onclose={close}
	testid="docker-console"
>
	<div class="flex flex-col gap-3">
		{#if error}<Alert kind="error">{error}</Alert>{/if}
		{#if id}
			<!-- eslint-disable nuci/no-raw-elements, nuci/no-component-classes -- a terminal takes single keys, not text -->
			<textarea
				bind:this={area}
				class="textarea w-full overflow-x-auto font-mono text-xs leading-snug"
				rows="24"
				cols="80"
				wrap="off"
				spellcheck="false"
				aria-label={t('dockerman.terminal')}
				readonly
				value={screen}
				onkeydown={key}
				onpaste={(e) => {
					e.preventDefault();
					send(e.clipboardData?.getData('text') ?? '');
				}}></textarea>
			<!-- eslint-enable -->
			<p class="text-sm" role="status" data-testid="docker-console-state">
				{t(running ? 'dockerman.console_open' : 'dockerman.console_closed')}
			</p>
			{#if lost}<Alert kind="warning">{t('dockerman.console_truncated')}</Alert>{/if}
		{:else if open && !error}
			<Loading />
		{/if}
	</div>
	{#snippet actions()}
		<Button kind="ghost" onclick={close} testid="docker-console-close"
			>{t(running ? 'dockerman.close_console' : 'ui.close')}</Button
		>
	{/snippet}
</Modal>
