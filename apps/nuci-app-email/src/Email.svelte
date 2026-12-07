<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, TextField, Toggle, Select, getNuciContext, poll } from '@nuci/ui';
	import {
		emailApi,
		bytesBase64,
		fileRoles,
		type FileRole,
		type Status,
		type Action,
	} from './api';
	import { fields, groups, modes, lines, argumentsList, validate } from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(emailApi(host)),
		canRun = $derived(host.hasAccess('nuci-app-email', 'write')),
		canUpload = $derived(host.hasAccess('nuci-email-files', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		confirmPrune = $state(false);
	const sections = $derived(uci.sections('emailrelay', 'emailrelay')),
		working = $derived(busy || uci.busy || !!st?.job.running);
	const dirtyFiles = $derived(
		sections.some((s) =>
			fileRoles.some(
				(key) =>
					uci.get('emailrelay', s['.name'], key) !==
					uci.getBase('emailrelay', s['.name'], key),
			),
		),
	);
	async function refresh() {
		try {
			st = await api.status();
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void uci.load('emailrelay').catch((e) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function run(action: Action) {
		busy = true;
		error = '';
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function upload(section: string, role: string, file: File | null) {
		if (!file) return;
		busy = true;
		error = '';
		try {
			if (file.size < 1 || file.size > 32768) throw new Error(t('email.file_limit'));
			const result = await api.upload(
				section,
				role as FileRole,
				bytesBase64(new Uint8Array(await file.arrayBuffer())),
			);
			uci.set('emailrelay', section, role, result.path);
			host.notify('success', t('email.uploaded'));
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function prune() {
		busy = true;
		error = '';
		try {
			const result = await api.prune();
			host.notify('success', t('email.pruned', { count: result.removed }));
			confirmPrune = false;
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function add() {
		let i = 1;
		while (uci.getSection('emailrelay', `instance${i}`)) i++;
		const name = `instance${i}`;
		uci.add('emailrelay', 'emailrelay', name, {
			enabled: '0',
			mode: 'server',
			port: String(2525 + i),
			smtp_server_interface: ['127.0.0.1'],
			spool_dir: `/var/spool/emailrelay-${name}`,
			delivery_dir: `/var/spool/emailrelay-${name}/in`,
		});
	}
	function arrayValue(name: string, key: string): string {
		const value = uci.get('emailrelay', name, key);
		return (key === 'extra_cmdline' ? argumentsList(value) : lines(value)).join('\n');
	}
	function setArray(name: string, key: string, value: string) {
		const rows = value
			.split('\n')
			.map((v) => v.trim())
			.filter(Boolean);
		uci.set('emailrelay', name, key, rows.length ? rows : null);
	}
	const number = (value: number | null) =>
		value == null ? '—' : new Intl.NumberFormat(host.locale).format(value);
</script>

<Section title={t('email.nav')} description={t('email.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !host.uci.canWrite('emailrelay')}<p>{t('email.read_only')}</p>{/if}
	{#if st}
		<p data-testid="email-running">
			{t(st.running ? 'email.running' : 'email.stopped')} · {st.version} · {t(
				st.tls ? 'email.tls_available' : 'email.tls_unavailable',
			)}
		</p>
		<p data-testid="email-boot">{t(st.boot ? 'email.boot_on' : 'email.boot_off')}</p>
		{#if !st.config_valid}<p role="status">{t('email.invalid_config')}</p>{/if}
		<div class="flex flex-wrap gap-2">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					class="btn btn-sm"
					data-testid="email-{action}"
					disabled={!canRun || working}
					onclick={() => run(action as Action)}>{t(`email.${action}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert">{t('email.failed', { code: st.job.rc })}</p>{/if}
	{:else}<span role="status" aria-label={t('email.loading')} class="loading loading-spinner"
		></span>{/if}
</Section>
{#each st?.instances ?? [] as instance (instance.name)}
	<Section title={instance.name} description={t(`email.mode.${instance.mode}`)}>
		<p data-testid="email-{instance.name}-state">
			{t(
				instance.running
					? 'email.running'
					: instance.enabled
						? 'email.not_running'
						: 'email.disabled',
			)}
		</p>
		{#if !instance.config_valid}<p>{t('email.invalid_config')}</p>{/if}
		{#if instance.exit_code !== null}<p>{t('email.exit', { code: instance.exit_code })}</p>{/if}
		<dl class="grid grid-cols-2 gap-2" data-testid="email-{instance.name}-queue">
			{#each ['queued', 'failed', 'busy', 'bytes'] as key (key)}<dt>
					{t(`email.queue.${key}`)}
				</dt>
				<dd>
					{number(instance.queue[key as 'queued' | 'failed' | 'busy' | 'bytes'])}
				</dd>{/each}
		</dl>
		{#if instance.queue.truncated}<p role="status">{t('email.truncated')}</p>{/if}
	</Section>
{/each}
<Section title={t('email.settings')} description={t('email.settings_help')}>
	<p>{t('email.storage_help')}</p>
	<p>{t('email.privileged_help')}</p>
	<button class="btn btn-sm" disabled={!host.uci.canWrite('emailrelay') || working} onclick={add}
		>{t('email.add')}</button
	>
	{#each sections as section (section['.name'])}
		{@const name = section['.name']}
		<fieldset class="fieldset border border-base-300 rounded-box p-3 my-3">
			<legend>{name}</legend>
			{#each groups as group (group)}<details open={group === 'main'}>
					<summary>{t(`email.group.${group}`)}</summary>
					{#if group === 'advanced'}<p>{t('email.extra_help')}</p>{/if}
					{#if group === 'server'}<p>{t('email.bind_help')}</p>{/if}
					{#if group === 'client'}<p>{t('email.verify_help')}</p>{/if}
					{#each fields.filter((f) => f.group === group) as field (field.key)}
						{#if field.kind === 'bool'}<Toggle
								label={t(`email.field.${field.key}`)}
								uci={`emailrelay.${name}.${field.key}`}
							/>
						{:else if field.kind === 'mode'}<Select
								label={t(`email.field.${field.key}`)}
								uci={`emailrelay.${name}.${field.key}`}
								options={modes.map((value) => ({
									value,
									label: t(`email.mode.${value}`),
								}))}
							/>
						{:else if ['ips', 'programs', 'list', 'argv'].includes(field.kind)}<label
								class="block my-3"
								><span class="label">{t(`email.field.${field.key}`)}</span><textarea
									class="textarea w-full"
									data-testid={`email-${name}-${field.key}`}
									disabled={!host.uci.canWrite('emailrelay') || working}
									value={arrayValue(name, field.key)}
									oninput={(e) =>
										setArray(name, field.key, e.currentTarget.value)}
								></textarea></label
							>
						{:else}<TextField
								label={t(`email.field.${field.key}`)}
								uci={`emailrelay.${name}.${field.key}`}
								validate={(v) =>
									uci.get('emailrelay', name, 'enabled') === '1'
										? validate(field, v)
										: null}
								testid={`email-${name}-${field.key}`}
							/>{/if}
						{#if fileRoles.includes(field.key as FileRole)}
							{@const info = st?.instances.find((i) => i.name === name)?.files[
								field.key as FileRole
							]}
							{#if info?.present}<p class="text-sm">
									{t('email.file_present', {
										size: number(info.size),
									})}{#if (field.key.includes('_auth') || field.key.endsWith('_key')) && !info.private}
										· {t('email.file_not_private')}{/if}
								</p>{/if}
							<label class="block my-2"
								><span class="label"
									>{t('email.upload_label', {
										name: t(`email.field.${field.key}`),
									})}</span
								><input
									class="file-input w-full"
									type="file"
									data-testid={`email-${name}-upload-${field.key}`}
									disabled={!canUpload ||
										!host.uci.canWrite('emailrelay') ||
										working}
									onchange={(e) => {
										void upload(
											name,
											field.key,
											e.currentTarget.files?.[0] ?? null,
										);
										e.currentTarget.value = '';
									}}
								/></label
							>
						{/if}
					{/each}
				</details>{/each}
			<button
				class="btn btn-sm"
				disabled={!host.uci.canWrite('emailrelay') || working}
				onclick={() => uci.remove('emailrelay', name)}>{t('email.remove')}</button
			>
		</fieldset>
	{/each}
</Section>
{#if canUpload}<Section title={t('email.uploads')} description={t('email.upload_help')}>
		<p>{t('email.file_count', { count: st?.managed_files ?? 0 })}</p>
		<label class="flex gap-2 my-3"
			><input
				class="checkbox"
				type="checkbox"
				bind:checked={confirmPrune}
				disabled={working || dirtyFiles}
			/>{t('email.prune_confirm')}</label
		>
		<button class="btn" disabled={!confirmPrune || working || dirtyFiles} onclick={prune}
			>{t('email.prune')}</button
		>
	</Section>{/if}
