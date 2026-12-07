<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Section,
		TextField,
		Toggle,
		Select,
		ListField,
		Tabs,
		Modal,
		getNuciContext,
		poll,
	} from '@nuci/ui';
	import { basicstationApi, type Action, type Status, type Log, type Certificate } from './api';
	import {
		fields,
		groups,
		valueOf,
		words,
		fieldOk,
		privateKey,
		rowOf,
		validate,
		referenced,
		type Group,
	} from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(basicstationApi(host)),
		writable = $derived(host.uci.canWrite('basicstation')),
		canRun = $derived(host.hasAccess('nuci-app-lorawan-basicstation', 'write'));
	let st = $state<Status | null>(null),
		log = $state<Log | null>(null),
		error = $state(''),
		busy = $state(false),
		active = $state('status'),
		open = $state(false),
		group = $state<Group>('station'),
		editing = $state<string | null>(null),
		id = $state(''),
		values = $state<Record<string, string>>({}),
		dialogError = $state(''),
		certs = $state<Partial<Record<'trust' | 'crt', Certificate>>>({}),
		files = $state<Partial<Record<'trust' | 'crt', File>>>({});
	const working = $derived(busy || uci.busy || !!st?.job.running),
		records = $derived(
			uci
				.sections('basicstation')
				.filter((s) => groups.includes(s['.type'] as Group))
				.map((s) =>
					rowOf(
						s['.name'],
						s['.type'],
						Object.fromEntries(
							fields
								.filter((f) => f.group === s['.type'])
								.map((f) => [f.key, valueOf(f, s[f.key])]),
						),
					),
				),
		);
	async function refresh() {
		try {
			st = await api.status();
			if (active === 'logs') log = await api.log();
			error = '';
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('basicstation').catch((e) => (error = String(e)));
		for (const kind of ['trust', 'crt'] as const)
			void api
				.certificateGet(kind)
				.then((v) => (certs[kind] = v))
				.catch((e) => (error = String(e)));
		return poll(refresh, 3000);
	});
	async function run(a: Action) {
		busy = true;
		try {
			await api.service(a);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function edit(next: Group, section: string | null) {
		group = next;
		editing = section;
		id = section ?? '';
		const row = section ? uci.getSection('basicstation', section) : null;
		values = Object.fromEntries(
			fields.filter((f) => f.group === next).map((f) => [f.key, valueOf(f, row?.[f.key])]),
		);
		dialogError = '';
		open = true;
	}
	function done() {
		if (!writable) return;
		let target = editing ?? id;
		if (!target && group === 'txlut') {
			let n = 0;
			while (uci.getSection('basicstation', 'newGain' + n)) n++;
			target = 'newGain' + n;
		}
		const invalid = validate(target, group, values, records);
		if (invalid) {
			dialogError = t('bst.invalid', { field: t(`bst.field_${invalid}`) });
			return;
		}
		if (!editing && uci.getSection('basicstation', target)) {
			dialogError = t('bst.duplicate');
			return;
		}
		if (
			!editing &&
			uci.sections('basicstation', group).length >= (group === 'txlut' ? 64 : 32)
		) {
			dialogError = t('bst.limit');
			return;
		}
		const before = editing ? uci.getSection('basicstation', editing) : null,
			updates: Record<string, string | string[]> = Object.fromEntries(
				fields
					.filter((f) => f.group === group)
					.map((f) => [
						f.key,
						f.kind === 'rfrefs' ? words(values[f.key] ?? '') : (values[f.key] ?? ''),
					]),
			);
		if (!editing) {
			target = uci.add(
				'basicstation',
				group,
				group === 'txlut' ? undefined : target,
				updates,
			);
		} else
			for (const [key, v] of Object.entries(updates))
				if (JSON.stringify(before?.[key] ?? '') !== JSON.stringify(v))
					uci.set('basicstation', target, key, v || null);
		if (group === 'station') {
			const f = fields.find((f) => f.key === 'idGenIf')!;
			if (valueOf(f, before?.idGenIf) !== values.idGenIf)
				uci.set(
					'basicstation',
					target,
					'routerid',
					'/sys/class/net/' + values.idGenIf + '/address',
				);
		}
		open = false;
	}
	function flagValue(v: unknown) {
		return ['1', 'yes', 'true', 'on'].includes(String(v));
	}
	function remove(section: string) {
		if (referenced(section, records)) {
			error = t('bst.in_use');
			return;
		}
		uci.remove('basicstation', section);
	}
	async function readKey(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		try {
			if (file.size > 16384) throw Error(t('bst.file_invalid'));
			const text = await file.text();
			if (!privateKey(text)) throw Error(t('bst.file_invalid'));
			values.key = text;
			dialogError = '';
		} catch (e) {
			dialogError = String(e);
		}
	}
	async function upload(kind: 'trust' | 'crt') {
		const file = files[kind];
		if (!file || !writable || !canRun) return;
		busy = true;
		try {
			if (file.size > 16384) throw Error(t('bst.file_invalid'));
			const text = await file.text(),
				current = certs[kind] ?? (await api.certificateGet(kind)),
				saved = await api.certificateSet(kind, text, current.revision);
			certs[kind] = saved;
			if (!uci.getSection('basicstation', 'auth')) uci.add('basicstation', 'auth', 'auth');
			uci.set('basicstation', 'auth', kind, saved.path);
			host.notify('success', t('bst.uploaded'));
			error = '';
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function options(
		key: string,
		kind: string,
		choices: string[] = [],
	): { value: string; label: string }[] {
		let out =
			kind === 'device'
				? (st?.devices ?? []).map((d) => d.name)
				: kind === 'rfref' || kind === 'rfrefs'
					? records.filter((r) => r.group === 'rfconf').map((r) => r.id)
					: kind === 'rssiref'
						? records.filter((r) => r.group === 'rssitcomp').map((r) => r.id)
						: choices;
		out = [
			...new Set([
				...out,
				...(kind === 'rfrefs' ? words(values[key] ?? '') : [values[key] ?? '']),
			]),
		];
		return out
			.filter((v) => v !== '')
			.map((v) => ({ value: v, label: key === 'mode' ? t(`bst.option_${v}`) : v }));
	}
</script>

<Section title={t('bst.nav')} description={t('bst.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}{#if !writable}<p>
			{t('bst.read_only')}
		</p>{/if}
	{#if st}<p data-testid="bst-ready">
			{t(st.running ? 'bst.running' : 'bst.stopped')} · {t(
				st.boot ? 'bst.boot_on' : 'bst.boot_off',
			)}
		</p>
		{#if !st.managed}<p role="alert">{t('bst.not_managed')}</p>{/if}
		<div class="flex flex-wrap gap-2 my-3">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun ||
						working ||
						!st.managed ||
						(['start', 'restart'].includes(a) && st.issues.length > 0)}
					onclick={() => run(a as Action)}
					data-testid={`bst-${a}`}>{t(`bst.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert" class="text-error">
				{t('bst.failed', { code: st.job.rc })}
			</p>{/if}{#each st.issues as issue, i (i)}<p role="alert" class="text-error">
				{issue.id}: {t('bst.invalid', {
					field: issue.field ? t(`bst.field_${issue.field}`) : t('bst.field_id'),
				})}
				{t(`bst.issue_${issue.code}`)}
			</p>{/each}{/if}
</Section>
<Tabs
	bind:active
	tabs={['status', ...groups, 'certificates', 'logs'].map((id) => ({
		id,
		label: t(`bst.${id}`),
	}))}
>
	{#snippet children(tab)}
		{#if tab === 'status'}<Section title={t('bst.status')}
				><p>{t('bst.station_id')}: {st?.station_id || t('bst.not_generated')}</p>
				{#if !st?.radio_present}<p>{t('bst.no_radio')}</p>{/if}</Section
			>
		{:else if tab === 'logs'}<Section title={t('bst.logs')} description={t('bst.log_help')}
				>{#if log?.redacted}<p>
						{t('bst.redacted', { count: log.redacted })}
					</p>{/if}{#if log?.truncated}<p>{t('bst.truncated')}</p>{/if}
				<pre
					class="whitespace-pre-wrap break-words text-xs"
					data-testid="bst-log">{log?.text ?? ''}</pre></Section
			>
		{:else if tab === 'certificates'}<Section
				title={t('bst.certificates')}
				description={t('bst.cert_help')}
			>
				{#each ['trust', 'crt'] as kind (kind)}{@const k = kind as 'trust' | 'crt'}
					<fieldset class="fieldset border border-base-300 rounded-box p-3 my-3">
						<legend class="fieldset-legend">{t(`bst.cert_${kind}`)}</legend><label
							for={`bst-cert-${kind}`}>{t('bst.choose_certificate')}</label
						><input
							id={`bst-cert-${kind}`}
							type="file"
							class="file-input w-full"
							accept=".crt,.cer,.pem"
							disabled={!writable || !canRun || working}
							onchange={(e) => (files[k] = e.currentTarget.files?.[0])}
							data-testid={`bst-cert-${kind}`}
						/><button
							type="button"
							class="btn btn-sm"
							disabled={!files[k] || !writable || !canRun || working}
							onclick={() => upload(k)}
							data-testid={`bst-upload-${kind}`}>{t('bst.upload')}</button
						>{#if certs[k]?.text}<details>
								<summary>{t('bst.view')}</summary>
								<p>{certs[k]?.path}</p>
								<pre class="whitespace-pre-wrap break-words text-xs">{certs[k]
										?.text}</pre>
							</details>{:else}<p>{t('bst.not_uploaded')}</p>{/if}
					</fieldset>{/each}
			</Section>
		{:else}{@const selected = tab as Group}{@const rows = uci.sections(
				'basicstation',
				selected,
			)}<Section
				title={t(`bst.${selected}`)}
				description={['rfconf', 'rssitcomp', 'txlut'].includes(selected)
					? t('bst.reference_help')
					: selected === 'auth'
						? t('bst.key_help')
						: undefined}
			>
				{#if ['station', 'auth', 'sx130x'].includes(selected)}<button
						type="button"
						class="btn btn-sm my-3"
						disabled={working || !uci.isLoaded('basicstation')}
						onclick={() =>
							edit(
								selected,
								uci.getSection('basicstation', selected) ? selected : null,
							)}
						data-testid={`bst-edit-${selected}`}
						>{t(writable ? 'bst.edit' : 'bst.view')}</button
					>
				{:else}<button
						type="button"
						class="btn btn-sm my-3"
						disabled={!writable || working || !uci.isLoaded('basicstation')}
						onclick={() => edit(selected, null)}
						data-testid={`bst-add-${selected}`}>{t('bst.add')}</button
					>
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<div
						class="overflow-x-auto"
						role="region"
						aria-label={t(`bst.${selected}`)}
						tabindex="0"
					>
						<table class="table">
							<thead
								><tr
									><th scope="col">{t('bst.field_id')}</th
									>{#each fields.filter((f) => f.group === selected) as f (f.key)}<th
											scope="col">{t(`bst.field_${f.key}`)}</th
										>{/each}<th scope="col">{t('bst.edit')}</th></tr
								></thead
							><tbody
								>{#each rows as row (row['.name'])}<tr
										><th scope="row">{row['.name']}</th
										>{#each fields.filter((f) => f.group === selected) as f (f.key)}<td
												>{f.kind === 'flag'
													? t(
															flagValue(row[f.key])
																? 'bst.enabled'
																: 'bst.disabled',
														)
													: Array.isArray(row[f.key])
														? (row[f.key] as string[]).join(', ')
														: String(row[f.key] ?? '')}</td
											>{/each}<td
											><button
												type="button"
												class="btn btn-xs"
												onclick={() => edit(selected, row['.name'])}
												data-testid={`bst-edit-${row['.name']}`}
												>{t(writable ? 'bst.edit' : 'bst.view')}</button
											>
											<button
												type="button"
												class="btn btn-xs"
												disabled={!writable || working}
												onclick={() => remove(row['.name'])}
												data-testid={`bst-remove-${row['.name']}`}
												>{t('bst.remove')}</button
											></td
										></tr
									>{:else}<tr
										><td
											colspan={fields.filter((f) => f.group === selected)
												.length + 2}>{t('bst.empty')}</td
										></tr
									>{/each}</tbody
							>
						</table>
					</div>{/if}
			</Section>{/if}
	{/snippet}
</Tabs>
<Modal bind:open title={t(`bst.${group}`)} testid="bst-editor">
	{#if open}{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		{#if !editing && group !== 'txlut'}<TextField
				label={t('bst.field_id')}
				bind:value={id}
				readonly={!writable}
				testid="bst-id"
			/>{/if}
		<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
			{#each fields.filter((f) => f.group === group) as f (f.key)}
				{#if (f.key !== 'key' && f.key !== 'crt') || values.mode === 'serverAndClient'}{#if f.key !== 'token' || values.mode === 'serverAndClientToken'}{#if f.key !== 'trust' || values.mode !== 'no'}
							{#if f.kind === 'key'}<fieldset class="fieldset">
									<legend class="fieldset-legend">{t('bst.field_key')}</legend>
									<p>{t(values.key ? 'bst.key_configured' : 'bst.key_empty')}</p>
									<label for="bst-private-key">{t('bst.key_file')}</label><input
										id="bst-private-key"
										class="file-input w-full"
										type="file"
										accept=".pem,.key"
										disabled={!writable}
										onchange={readKey}
										data-testid="bst-key-file"
									/><button
										type="button"
										class="btn btn-xs"
										disabled={!writable || !values.key}
										onclick={() => (values.key = '')}
										>{t('bst.clear_key')}</button
									>
								</fieldset>
							{:else if f.kind === 'flag'}<Toggle
									label={t(`bst.field_${f.key}`)}
									checked={values[f.key] === '1'}
									onchange={(v) => (values[f.key] = v ? '1' : '0')}
									readonly={!writable}
									testid={`bst-field-${f.key}`}
								/>
							{:else if f.kind === 'rfrefs'}<ListField
									label={t(`bst.field_${f.key}`)}
									values={words(values[f.key] ?? '')}
									onchange={(v) => (values[f.key] = v.join('\n'))}
									options={options(f.key, f.kind)}
									readonly={!writable}
									testid={`bst-field-${f.key}`}
								/>
							{:else if ['enum', 'device', 'rfref', 'rssiref'].includes(f.kind)}<Select
									label={t(`bst.field_${f.key}`)}
									bind:value={values[f.key]}
									options={options(f.key, f.kind, f.options)}
									readonly={!writable}
									testid={`bst-field-${f.key}`}
								/>
							{:else}<TextField
									label={t(`bst.field_${f.key}`)}
									bind:value={values[f.key]}
									readonly={!writable}
									type={f.kind === 'token' ? 'password' : 'text'}
									autocomplete="off"
									validate={(s) => (fieldOk(f, s) ? null : 'bst.invalid_value')}
									testid={`bst-field-${f.key}`}
								/>{/if}
						{/if}{/if}{/if}{/each}
		</div>{/if}
	{#snippet actions()}<button
			type="button"
			class="btn"
			onclick={() => (open = false)}
			data-testid="bst-cancel">{t('bst.cancel')}</button
		><button
			type="button"
			class="btn btn-primary"
			disabled={!writable || working}
			onclick={done}
			data-testid="bst-done">{t('bst.done')}</button
		>{/snippet}
</Modal>
