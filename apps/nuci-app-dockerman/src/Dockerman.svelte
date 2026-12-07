<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Section, getNuciContext, poll } from '@nuci/ui';
	import {
		dockerApi,
		encodeBytes,
		decodeBytes,
		type Status,
		type Resource,
		type Job,
	} from './api';
	import { operations, values, parameters, daemonFields, type Operation } from './operations';
	import { prepareDocker } from './prepare';
	import { Terminal, terminalKey } from './terminal';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(dockerApi(host));
	const manage = $derived(host.hasAccess('nuci-dockerman-manage', 'write'));
	const configure = $derived(host.hasAccess('nuci-dockerman-config', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		tab = $state('containers');
	let selected = $state('container.create'),
		form = $state<Record<string, string | boolean>>(values(operations[0]!));
	const operation = $derived(operations.find((o) => o.id === selected)!);
	let confirmation = $state(false),
		file = $state<File | null>(null),
		jobId = $state(''),
		result = $state(''),
		progress = $state('');
	let consoleId = $state(''),
		consoleRunning = $state(false),
		consoleText = $state(''),
		consoleOffset = 0,
		consoleBusy = false;
	let terminal = new Terminal(),
		decoder = new TextDecoder();
	let authName = $state(''),
		firewallName = $state('');
	const work = $derived(busy || uci.busy || !!st?.action.running);
	const auths = $derived(uci.sections('dockerd', 'auth'));
	const firewalls = $derived(uci.sections('dockerd', 'firewall'));
	async function refresh() {
		try {
			st = await api.status();
		} catch (e) {
			error = String(e);
		}
	}
	async function renew() {
		try {
			await api.refresh();
			await refresh();
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void renew();
		if (host.uci.canWrite('dockerd'))
			void uci.load('dockerd', 'nuci_docker').catch((e) => (error = String(e)));
		if (host.uci.canWrite('network') && host.uci.canWrite('firewall'))
			void uci.load('network', 'firewall').catch((e) => (error = String(e)));
		let last = 0;
		return poll(async () => {
			await refresh();
			if (Date.now() - last > 10000 && !st?.refresh.running) {
				last = Date.now();
				await api.refresh();
			}
			await readConsole();
		}, 1000);
	});
	onDestroy(() => {
		if (consoleId) void api.consoleClose(consoleId).catch(() => {});
	});
	function choose(id: string, row?: Resource) {
		selected = id;
		form = values(operations.find((o) => o.id === id)!);
		confirmation = false;
		file = null;
		result = '';
		if (row)
			form.id = id.startsWith('image.')
				? (row.tags?.find((v) => v !== '<none>:<none>') ?? row.id)
				: row.id;
	}
	const label = (op: string) => t(`dockerman.op.${op}`);
	function rowActions(kind: string): Operation[] {
		return operations.filter(
			(o) => o.id.startsWith(kind + '.') && o.fields.some((f) => f.key === 'id'),
		);
	}
	async function upload(input: File): Promise<string> {
		if (input.size < 1 || input.size > 268435456) throw new Error(t('dockerman.file_limit'));
		const transfer = await api.uploadBegin(input.size);
		try {
			for (let offset = 0; offset < input.size;) {
				const bytes = new Uint8Array(
					await input.slice(offset, offset + 32768).arrayBuffer(),
				);
				const out = await api.uploadChunk(transfer.id, offset, encodeBytes(bytes));
				if (out.offset !== offset + bytes.length)
					throw new Error(t('dockerman.transfer_failed'));
				offset = out.offset;
				progress = t('dockerman.progress', { done: offset, total: input.size });
			}
			return transfer.id;
		} catch (e) {
			await api.transferRemove(transfer.id).catch(() => {});
			throw e;
		}
	}
	async function download(id: string) {
		const parts: ArrayBuffer[] = [];
		let offset = 0;
		try {
			for (;;) {
				const chunk = await api.transferRead(id, offset);
				if (chunk.offset <= offset && !chunk.done)
					throw new Error(t('dockerman.transfer_failed'));
				parts.push(decodeBytes(chunk.data).buffer as ArrayBuffer);
				offset = chunk.offset;
				progress = t('dockerman.progress', { done: offset, total: chunk.size });
				if (chunk.done) break;
			}
			const url = URL.createObjectURL(new Blob(parts, { type: 'application/x-tar' })),
				link = document.createElement('a');
			link.href = url;
			link.download = `nuci-docker-${selected.replace('.', '-')}.tar`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} finally {
			await api.transferRemove(id);
		}
	}
	async function execute() {
		if (!manage || work || (operation.destructive && !confirmation)) return;
		busy = true;
		error = '';
		result = '';
		progress = '';
		let uploaded = '';
		try {
			const params = parameters(operation, form);
			if (operation.upload) {
				if (!file) throw new Error(t('dockerman.choose_file'));
				uploaded = await upload(file);
				params.upload = uploaded;
			}
			if (selected === 'container.console') {
				if (consoleId) await api.consoleClose(consoleId);
				const out = await api.consoleBegin(params);
				consoleId = out.id;
				consoleOffset = 0;
				terminal = new Terminal();
				decoder = new TextDecoder();
				consoleText = '';
				consoleRunning = true;
			} else {
				const job = await api.request(selected, params);
				jobId = job.id;
				let out: Job;
				for (;;) {
					out = await api.job(job.id);
					if (!out.running && (out.ok !== undefined || out.error)) break;
					await new Promise((resolve) => setTimeout(resolve, 300));
				}
				const data = out.data;
				if (!out.ok) throw new Error(out.error ?? t('dockerman.request_failed'));
				if (
					data &&
					typeof data === 'object' &&
					!Array.isArray(data) &&
					typeof data.download === 'string'
				)
					await download(data.download);
				else if (
					data &&
					typeof data === 'object' &&
					!Array.isArray(data) &&
					typeof data.output_b64 === 'string'
				)
					result =
						new TextDecoder().decode(decodeBytes(data.output_b64)) +
						('exit_code' in data
							? '\n' + t('dockerman.exit', { code: String(data.exit_code) })
							: '');
				else result = JSON.stringify(data ?? { ok: true }, null, 2);
				await renew();
			}
		} catch (e) {
			error = String(e);
		} finally {
			if (jobId) {
				await api.jobRemove(jobId).catch(() => {});
				jobId = '';
			}
			if (uploaded) await api.transferRemove(uploaded).catch(() => {});
			busy = false;
			progress = '';
		}
	}
	async function readConsole() {
		if (!consoleId || !consoleRunning || consoleBusy) return;
		consoleBusy = true;
		try {
			const s = await api.consoleStatus(consoleId, consoleOffset);
			consoleOffset = s.offset;
			consoleText = terminal.write(decoder.decode(decodeBytes(s.data), { stream: true }));
			consoleRunning = s.running;
			if (s.error) error = s.error;
			if (s.truncated) error = t('dockerman.console_truncated');
		} catch (e) {
			error = String(e);
			consoleRunning = false;
		} finally {
			consoleBusy = false;
		}
	}
	let sends = Promise.resolve();
	function send(text: string) {
		if (!consoleId || !consoleRunning) return;
		const id = consoleId,
			bytes = new TextEncoder().encode(text);
		sends = sends
			.then(async () => {
				for (let i = 0; i < bytes.length; i += 4096)
					await api.consoleWrite(id, encodeBytes(bytes.slice(i, i + 4096)));
			})
			.catch((e) => {
				error = String(e);
			});
	}
	function key(event: KeyboardEvent) {
		const text = terminalKey(event);
		if (text !== null) {
			event.preventDefault();
			send(text);
		}
	}
	async function closeConsole() {
		if (consoleId) await api.consoleClose(consoleId);
		consoleRunning = false;
	}
	async function service(action: string) {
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
	function setField(config: string, section: string, key: string, value: string, type: string) {
		if (!uci.getSection(config, section)) uci.add(config, section, section);
		uci.set(
			config,
			section,
			key,
			value === ''
				? null
				: type === 'list'
					? value
							.split('\n')
							.map((v) => v.trim())
							.filter(Boolean)
					: value,
		);
	}
	function fieldValue(config: string, section: string, key: string) {
		const v = uci.get(config, section, key);
		return Array.isArray(v) ? v.join('\n') : (v ?? '');
	}
	function addSection(kind: 'auth' | 'firewall', name: string) {
		if (!/^[A-Za-z0-9_]{1,64}$/.test(name) || uci.getSection('dockerd', name)) {
			error = t('dockerman.invalid_name');
			return;
		}
		uci.add('dockerd', kind, name);
		authName = '';
		firewallName = '';
	}
	function prepare() {
		const e = prepareDocker(uci, (c) => host.uci.canWrite(c));
		if (e) error = t(e);
		else host.notify('success', t('dockerman.prepared'));
	}
	function duplicate(row: Resource) {
		choose('container.inspect', row);
		void (async () => {
			busy = true;
			try {
				const j = await api.request('container.inspect', { id: row.id });
				let out: Job;
				do {
					await new Promise((r) => setTimeout(r, 250));
					out = await api.job(j.id);
				} while (out.running);
				await api.jobRemove(j.id);
				if (!out.ok) throw new Error(out.error);
				const d = out.data;
				if (!d || typeof d !== 'object' || Array.isArray(d))
					throw new Error(t('dockerman.request_failed'));
				const config = d.Config;
				if (!config || typeof config !== 'object' || Array.isArray(config))
					throw new Error(t('dockerman.request_failed'));
				choose('container.create');
				form.name = (row.name ?? 'container') + '-copy';
				form.spec = JSON.stringify({ ...config, HostConfig: d.HostConfig }, null, 2);
			} catch (e) {
				error = String(e);
			} finally {
				busy = false;
			}
		})();
	}
</script>

<Section title={t('dockerman.nav')} description={t('dockerman.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !manage}<p>{t('dockerman.read_only')}</p>{/if}
	{#if st}
		<p data-testid="docker-connection">
			{t(st.connected ? 'dockerman.connected' : 'dockerman.disconnected')} · {st.version ??
				''} · {st.api ?? ''}
		</p>
		<p>{t(st.boot ? 'dockerman.boot_on' : 'dockerman.boot_off')}</p>
		{#if st.truncated?.length}<p role="status">
				{t('dockerman.inventory_truncated', { names: st.truncated.join(', ') })}
			</p>{/if}
		{#if Object.keys(st.errors ?? {}).length}<p role="status">
				{t('dockerman.partial', { names: Object.keys(st.errors ?? {}).join(', ') })}
			</p>{/if}
	{/if}
	<div class="flex flex-wrap gap-2">
		<button class="btn btn-sm" disabled={!!st?.refresh.running} onclick={renew}
			>{t('dockerman.refresh')}</button
		>
		{#if configure}{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}<button
					class="btn btn-sm"
					disabled={work || !!st?.service.running}
					onclick={() => service(action)}>{t(`dockerman.${action}`)}</button
				>{/each}{/if}
	</div>
	{#if st?.service.rc}<p role="alert">{t('dockerman.exit', { code: st.service.rc })}</p>{/if}
</Section>
<nav class="flex flex-wrap gap-2" aria-label={t('dockerman.views')}>
	{#each ['overview', 'containers', 'images', 'networks', 'volumes', 'events', 'actions', 'settings'] as item (item)}<button
			class:btn-active={tab === item}
			class="btn btn-sm"
			onclick={() => (tab = item)}>{t(`dockerman.${item}`)}</button
		>{/each}
</nav>
{#if tab === 'overview'}
	<Section title={t('dockerman.overview')}
		><dl class="grid grid-cols-2 gap-2">
			{#each Object.entries(st?.info ?? {}) as [key, value] (key)}<dt>{key}</dt>
				<dd>
					{typeof value === 'number'
						? new Intl.NumberFormat(host.locale).format(value)
						: value}
				</dd>{/each}
		</dl></Section
	>
{:else if ['containers', 'images', 'networks', 'volumes'].includes(tab)}
	{@const kind = tab.slice(0, -1)}
	{@const rows = st?.[tab as 'containers' | 'images' | 'networks' | 'volumes'] ?? []}
	<Section title={t(`dockerman.${tab}`)}>
		<button
			class="btn btn-sm"
			disabled={!manage || work}
			onclick={() => {
				choose(kind === 'image' ? 'image.pull' : kind + '.create');
				tab = 'actions';
			}}>{t('dockerman.create')}</button
		>
		<div class="overflow-x-auto">
			<table class="table">
				<thead
					><tr
						><th>{t('dockerman.name')}</th><th>{t('dockerman.details')}</th><th
							>{t('dockerman.actions')}</th
						></tr
					></thead
				><tbody>
					{#each rows as row (row.id)}<tr
							><td>{row.name ?? row.tags?.join(', ') ?? row.id}</td><td
								>{row.state ?? row.driver ?? row.image ?? ''}{row.size !== undefined
									? ' · ' + new Intl.NumberFormat(host.locale).format(row.size)
									: ''}</td
							><td>
								<select
									class="select select-sm"
									aria-label={t('dockerman.actions_for', {
										name: row.name ?? row.id,
									})}
									disabled={!manage || work}
									value=""
									onchange={(e) => {
										if (e.currentTarget.value) {
											choose(e.currentTarget.value, row);
											tab = 'actions';
										}
									}}
								>
									<option value="">{t('dockerman.select_action')}</option
									>{#each rowActions(kind) as op (op.id)}<option value={op.id}
											>{label(op.id)}</option
										>{/each}
								</select>
								{#if kind === 'container'}<button
										class="btn btn-sm"
										disabled={!manage || work}
										onclick={() => {
											duplicate(row);
											tab = 'actions';
										}}>{t('dockerman.duplicate')}</button
									>{/if}
							</td></tr
						>{:else}<tr><td colspan="3">{t('dockerman.empty')}</td></tr>{/each}
				</tbody>
			</table>
		</div>
	</Section>
{:else if tab === 'events'}
	<Section title={t('dockerman.events')} description={t('dockerman.events_help')}
		><pre class="overflow-auto whitespace-pre-wrap">{JSON.stringify(
				st?.events ?? [],
				null,
				2,
			)}</pre></Section
	>
{:else if tab === 'settings'}
	<Section title={t('dockerman.settings')} description={t('dockerman.settings_help')}>
		{#if !configure}<p>{t('dockerman.config_denied')}</p>{:else}
			<p>{t('dockerman.remote_help')}</p>
			{#each daemonFields as [config, section, key, type] (config + section + key)}
				<label class="form-control block my-3"
					><span class="label">{t(`dockerman.setting.${key}`)}</span>
					{#if type === 'bool' || type === 'optional_bool'}<select
							class="select w-full"
							disabled={uci.busy}
							value={fieldValue(config, section, key)}
							onchange={(e) =>
								setField(config, section, key, e.currentTarget.value, type)}
							><option value="">{t('dockerman.default')}</option><option value="1"
								>{t('dockerman.yes')}</option
							><option value="0">{t('dockerman.no')}</option></select
						>
					{:else if type === 'list'}<textarea
							class="textarea w-full"
							disabled={uci.busy}
							value={fieldValue(config, section, key)}
							oninput={(e) =>
								setField(config, section, key, e.currentTarget.value, type)}
						></textarea>
					{:else}<input
							class="input w-full"
							disabled={uci.busy}
							value={fieldValue(config, section, key)}
							oninput={(e) =>
								setField(config, section, key, e.currentTarget.value, type)}
						/>{/if}
				</label>
			{/each}
			<p>{t('dockerman.prepare_help')}</p>
			<button
				class="btn"
				disabled={uci.busy ||
					!host.uci.canWrite('network') ||
					!host.uci.canWrite('firewall')}
				onclick={prepare}>{t('dockerman.prepare')}</button
			>
		{/if}
	</Section>
	{#if configure}
		<Section title={t('dockerman.registries')}>
			{#each auths as section (section['.name'])}<fieldset
					disabled={uci.busy}
					class="fieldset border border-base-300 rounded-box p-3"
				>
					<legend>{section['.name']}</legend>
					{#each ['username', 'password', 'serveraddress', 'token'] as key (key)}<label
							class="block"
							><span class="label">{t(`dockerman.setting.${key}`)}</span><input
								class="input w-full"
								type={key === 'password' || key === 'token' ? 'password' : 'text'}
								autocomplete="off"
								value={fieldValue('dockerd', section['.name'], key)}
								oninput={(e) =>
									setField(
										'dockerd',
										section['.name'],
										key,
										e.currentTarget.value,
										'text',
									)}
							/></label
						>{/each}
					<button
						class="btn btn-sm"
						onclick={() => uci.remove('dockerd', section['.name'])}
						>{t('dockerman.remove')}</button
					>
				</fieldset>{/each}
			<label
				><span class="label">{t('dockerman.profile_name')}</span><input
					class="input"
					bind:value={authName}
				/></label
			><button class="btn" disabled={uci.busy} onclick={() => addSection('auth', authName)}
				>{t('dockerman.add')}</button
			>
		</Section>
		<Section title={t('dockerman.firewall_settings')}>
			{#each firewalls as section (section['.name'])}<fieldset
					class="fieldset border border-base-300 rounded-box p-3"
					disabled={uci.busy}
				>
					<legend>{section['.name']}</legend>
					{#each ['device', 'blocked_interfaces', 'extra_iptables_args'] as key (key)}<label
							><span class="label">{t(`dockerman.setting.${key}`)}</span><textarea
								class="textarea w-full"
								value={fieldValue('dockerd', section['.name'], key)}
								oninput={(e) =>
									setField(
										'dockerd',
										section['.name'],
										key,
										e.currentTarget.value,
										key === 'blocked_interfaces' ? 'list' : 'text',
									)}></textarea></label
						>{/each}
					<button
						class="btn btn-sm"
						onclick={() => uci.remove('dockerd', section['.name'])}
						>{t('dockerman.remove')}</button
					>
				</fieldset>{/each}
			<label
				><span class="label">{t('dockerman.profile_name')}</span><input
					class="input"
					bind:value={firewallName}
				/></label
			><button
				class="btn"
				disabled={uci.busy}
				onclick={() => addSection('firewall', firewallName)}>{t('dockerman.add')}</button
			>
		</Section>
	{/if}
{:else if tab === 'actions'}
	<Section title={t('dockerman.actions')} description={t('dockerman.actions_help')}>
		<label class="block"
			><span class="label">{t('dockerman.operation')}</span><select
				aria-label={t('dockerman.operation')}
				class="select w-full"
				disabled={!manage || work}
				value={selected}
				onchange={(e) => choose(e.currentTarget.value)}
				>{#each operations as op (op.id)}<option value={op.id}>{label(op.id)}</option
					>{/each}</select
			></label
		>
		{#each operation.fields as field (field.key)}
			<label class="block my-3"
				><span class="label">{t(`dockerman.field.${field.key}`)}</span>
				{#if field.type === 'check'}<input
						class="checkbox"
						type="checkbox"
						disabled={!manage || work}
						checked={!!form[field.key]}
						onchange={(e) => (form[field.key] = e.currentTarget.checked)}
					/>
				{:else if field.type === 'json'}<textarea
						class="textarea w-full font-mono"
						rows="6"
						disabled={!manage || work}
						value={String(form[field.key] ?? '')}
						oninput={(e) => (form[field.key] = e.currentTarget.value)}></textarea>
				{:else}<input
						class="input w-full"
						disabled={!manage || work}
						value={String(form[field.key] ?? '')}
						oninput={(e) => (form[field.key] = e.currentTarget.value)}
					/>{/if}
			</label>
		{/each}
		{#if operation.upload}<label class="block"
				><span class="label">{t('dockerman.archive')}</span><input
					class="file-input"
					type="file"
					disabled={!manage || work}
					onchange={(e) => (file = e.currentTarget.files?.[0] ?? null)}
				/></label
			>
			<p>{t('dockerman.file_limit')}</p>{/if}
		{#if operation.destructive}<label class="flex gap-2 my-3"
				><input
					class="checkbox"
					type="checkbox"
					bind:checked={confirmation}
					disabled={!manage || work}
				/>{t('dockerman.confirm')}</label
			>{/if}
		<button
			class="btn btn-primary"
			data-testid="docker-execute"
			disabled={!manage || work || (operation.destructive && !confirmation)}
			onclick={execute}>{t('dockerman.execute')}</button
		>
		{#if jobId}<button class="btn" onclick={() => api.cancel(jobId)}
				>{t('dockerman.cancel')}</button
			>{/if}
		{#if progress}<p role="status">{progress}</p>{/if}
		{#if result}<pre
				class="overflow-auto whitespace-pre-wrap max-h-96"
				data-testid="docker-result">{result}</pre>{/if}
	</Section>
{/if}
{#if consoleId}
	<Section title={t('dockerman.terminal')} description={t('dockerman.console_help')}>
		<textarea
			class="textarea w-full font-mono"
			rows="24"
			cols="80"
			spellcheck="false"
			aria-label={t('dockerman.terminal')}
			readonly
			value={consoleText}
			onkeydown={key}
			onpaste={(e) => {
				e.preventDefault();
				send(e.clipboardData?.getData('text') ?? '');
			}}></textarea>
		<p role="status">
			{t(consoleRunning ? 'dockerman.console_open' : 'dockerman.console_closed')}
		</p>
		<button class="btn" disabled={!consoleRunning} onclick={closeConsole}
			>{t('dockerman.close_console')}</button
		>
	</Section>
{/if}
