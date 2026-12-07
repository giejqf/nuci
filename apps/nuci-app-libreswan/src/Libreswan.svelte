<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Section,
		TextField,
		Select,
		Toggle,
		ListField,
		Modal,
		Tabs,
		getNuciContext,
		poll,
	} from '@nuci/ui';
	import { libreswanApi, type Status, type Action } from './api';
	import {
		schema,
		listKinds,
		words,
		valueOf,
		rowOf,
		validate,
		type Group,
		type Row,
	} from './validate';
	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci,
		api = $derived(libreswanApi(host)),
		writable = $derived(host.uci.canWrite('libreswan')),
		canRun = $derived(host.hasAccess('nuci-app-libreswan', 'write'));
	let st = $state<Status | null>(null),
		error = $state(''),
		busy = $state(false),
		active = $state('status'),
		open = $state(false),
		kind = $state<Group>('tunnel'),
		editing = $state<string | null>(null),
		id = $state(''),
		values = $state<Record<string, string>>({}),
		dialogError = $state('');
	const working = $derived(busy || uci.busy || !!st?.job.running),
		tunnels = $derived(uci.sections('libreswan', 'tunnel')),
		proposals = $derived(uci.sections('libreswan', 'crypto_proposal'));
	const n = (v: number) =>
		new Intl.NumberFormat(host.locale, { maximumFractionDigits: 0 }).format(v);
	async function refresh() {
		try {
			st = await api.status();
		} catch (e) {
			error = String(e);
		}
	}
	onMount(() => {
		void host.uci.load('libreswan').catch((e) => (error = String(e)));
		return poll(refresh, 2000);
	});
	async function action(a: Action) {
		busy = true;
		error = '';
		try {
			await api.service(a);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function connection(id: string, a: 'up' | 'down') {
		busy = true;
		error = '';
		try {
			await api.tunnel(id, a);
			await refresh();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	function edit(group: Group, section: string | null) {
		kind = group;
		editing = section;
		id = group === 'globals' ? 'globals' : (section ?? '');
		const row = section ? uci.getSection('libreswan', section) : null;
		values = Object.fromEntries(
			schema.filter((f) => f.group === group).map((f) => [f.key, valueOf(f, row?.[f.key])]),
		);
		dialogError = '';
		open = true;
	}
	function stagedRows(): Row[] {
		return uci.sections('libreswan').flatMap((r) => {
			const group =
				r['.type'] === 'libreswan' && r['.name'] === 'globals' ? 'globals' : r['.type'];
			if (!['globals', 'crypto_proposal', 'tunnel'].includes(group)) return [];
			return [
				rowOf(
					r['.name'],
					group,
					Object.fromEntries(
						schema
							.filter((f) => f.group === group)
							.map((f) => [f.key, valueOf(f, r[f.key])]),
					),
				),
			];
		});
	}
	function done() {
		if (!writable) return;
		const rows = stagedRows(),
			invalid = validate(id, kind, values, rows, st?.bindings.map((b) => b.name) ?? []);
		if (invalid) {
			dialogError = t('lswan.invalid', { field: t(`lswan.field_${invalid}`) });
			return;
		}
		if (!editing && uci.getSection('libreswan', id)) {
			dialogError = t('lswan.duplicate');
			return;
		}
		if (
			!editing &&
			((kind === 'tunnel' && tunnels.length >= 32) ||
				(kind === 'crypto_proposal' && proposals.length >= 64))
		) {
			dialogError = t('lswan.limit');
			return;
		}
		const options = Object.fromEntries(
			schema
				.filter((f) => f.group === kind)
				.map((f) => [
					f.key,
					listKinds.includes(f.kind) ? words(values[f.key] ?? '') : values[f.key] || null,
				]),
		);
		if (!editing) {
			const additions: Record<string, string | string[]> = {};
			for (const [key, value] of Object.entries(options))
				if (value !== null && (!Array.isArray(value) || value.length))
					additions[key] = value;
			uci.add('libreswan', kind === 'globals' ? 'libreswan' : kind, id, additions);
		} else
			for (const [key, value] of Object.entries(options))
				if (
					JSON.stringify(uci.get('libreswan', editing, key) ?? null) !==
					JSON.stringify(value)
				)
					uci.set('libreswan', editing, key, value);
		open = false;
	}
	function remove(group: Group, section: string) {
		if (
			group === 'crypto_proposal' &&
			tunnels.some((r) =>
				[r.ike, r.phase2alg].some((v) =>
					(Array.isArray(v) ? v : words(String(v ?? ''))).includes(section),
				),
			)
		) {
			error = t('lswan.in_use');
			return;
		}
		uci.remove('libreswan', section);
	}
</script>

<Section title={t('lswan.nav')} description={t('lswan.help')}>
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('lswan.read_only')}</p>{/if}
	{#if st}<p data-testid="lswan-ready">
			{t(st.running ? 'lswan.running' : 'lswan.stopped')} · {t(
				st.boot ? 'lswan.boot_on' : 'lswan.boot_off',
			)}
		</p>
		<div class="flex flex-wrap gap-2 my-3">
			{#each ['start', 'stop', 'restart', 'enable', 'disable'] as a (a)}<button
					type="button"
					class="btn btn-sm"
					disabled={!canRun ||
						working ||
						(['start', 'restart'].includes(a) && st.issues.length > 0)}
					onclick={() => action(a as Action)}
					data-testid={`lswan-${a}`}>{t(`lswan.${a}`)}</button
				>{/each}
		</div>
		{#if st.job.rc}<p role="alert" class="text-error">
				{t('lswan.failed', { code: st.job.rc })}
			</p>{/if}
		{#each st.issues as issue, i (i)}<p role="alert" class="text-error">
				{issue.id}: {t('lswan.invalid', { field: t(`lswan.field_${issue.field}`) })}
				{t(`lswan.issue_${issue.code}`)}
			</p>{/each}
		{#if st.truncated}<p>{t('lswan.truncated')}</p>{/if}{/if}
</Section>
<Tabs
	bind:active
	tabs={['status', 'tunnels', 'proposals', 'globals'].map((id) => ({
		id,
		label: t(`lswan.tab_${id}`),
	}))}
>
	{#snippet children(tab)}
		{#if tab === 'status'}<Section
				title={t('lswan.tab_status')}
				description={t('lswan.runtime_help')}
			>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="overflow-x-auto"
					role="region"
					aria-label={t('lswan.tab_status')}
					tabindex="0"
				>
					<table class="table" data-testid="lswan-status-table">
						<thead
							><tr
								>{#each ['name', 'remote', 'subnets', 'tx', 'rx', 'phase1', 'phase2', 'state', 'uptime'] as key (key)}<th
										scope="col">{t(`lswan.column_${key}`)}</th
									>{/each}</tr
							></thead
						><tbody
							>{#each st?.tunnels ?? [] as row (row.name)}<tr
									><th scope="row">{row.name}</th><td>{row.right}</td><td
										>{row.leftsubnets.join(', ')} → {row.rightsubnets.join(
											', ',
										)}</td
									><td>{n(row.tx)}</td><td>{n(row.rx)}</td><td
										>{t(row.phase1 ? 'lswan.up' : 'lswan.down')}</td
									><td>{t(row.phase2 ? 'lswan.up' : 'lswan.down')}</td><td
										>{t(row.connected ? 'lswan.up' : 'lswan.down')}</td
									><td>{t('lswan.seconds', { seconds: n(row.uptime) })}</td></tr
								>{:else}<tr><td colspan="9">{t('lswan.empty')}</td></tr
								>{/each}</tbody
						>
					</table>
				</div>
			</Section>
		{:else if tab === 'globals'}<Section title={t('lswan.tab_globals')}
				><button
					type="button"
					class="btn btn-sm my-3"
					disabled={working || !uci.isLoaded('libreswan')}
					onclick={() =>
						edit('globals', uci.getSection('libreswan', 'globals') ? 'globals' : null)}
					data-testid="lswan-edit-globals"
					>{t(writable ? 'lswan.edit' : 'lswan.view')}</button
				></Section
			>
		{:else}{@const group = tab === 'proposals' ? 'crypto_proposal' : 'tunnel'}{@const rows =
				group === 'tunnel' ? tunnels : proposals}<Section
				title={t(`lswan.tab_${tab}`)}
				description={t(group === 'tunnel' ? 'lswan.tunnels_help' : 'lswan.proposals_help')}
			>
				<button
					type="button"
					class="btn btn-sm my-3"
					disabled={!writable || working || !uci.isLoaded('libreswan')}
					onclick={() => edit(group, null)}
					data-testid={`lswan-add-${group}`}>{t('lswan.add')}</button
				>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="overflow-x-auto"
					role="region"
					aria-label={t(`lswan.tab_${tab}`)}
					tabindex="0"
				>
					<table class="table">
						<thead
							><tr
								><th scope="col">{t('lswan.field_id')}</th><th scope="col"
									>{t('lswan.details')}</th
								><th scope="col">{t('lswan.actions')}</th></tr
							></thead
						><tbody
							>{#each rows as row (row['.name'])}<tr
									data-testid={`lswan-row-${row['.name']}`}
									><th scope="row">{row['.name']}</th><td
										>{#if group === 'tunnel'}{row.left_interface || row.left} → {row.right}
											({row.auto ?? 'add'}){:else}{[
												row.encryption_algorithm,
												row.hash_algorithm,
												row.dh_group,
											]
												.map((v) =>
													Array.isArray(v) ? v.join(', ') : (v ?? ''),
												)
												.join(' / ')}{/if}</td
									><td class="space-x-2"
										><button
											type="button"
											class="btn btn-ghost btn-sm"
											disabled={working}
											onclick={() => edit(group, row['.name'])}
											data-testid={`lswan-edit-${row['.name']}`}
											>{t(writable ? 'lswan.edit' : 'lswan.view')}</button
										><button
											type="button"
											class="btn btn-ghost btn-sm"
											disabled={!writable || working}
											onclick={() => remove(group, row['.name'])}
											data-testid={`lswan-remove-${row['.name']}`}
											>{t('lswan.remove')}</button
										>{#if group === 'tunnel'}{#each ['up', 'down'] as a (a)}<button
													type="button"
													class="btn btn-ghost btn-sm"
													disabled={!canRun ||
														working ||
														!st?.running ||
														st.issues.length > 0}
													onclick={() =>
														connection(
															row['.name'],
															a as 'up' | 'down',
														)}
													data-testid={`lswan-${a}-${row['.name']}`}
													>{t(`lswan.${a}`)}</button
												>{/each}{/if}</td
									></tr
								>{:else}<tr><td colspan="3">{t('lswan.empty')}</td></tr
								>{/each}</tbody
						>
					</table>
				</div>
			</Section>{/if}
	{/snippet}
</Tabs>
<Modal bind:open title={t(`lswan.editor_${kind}`)} testid="lswan-editor">
	{#if open}{#if dialogError}<p role="alert" class="text-error">{dialogError}</p>{/if}
		{#if kind !== 'globals'}<TextField
				label={t('lswan.field_id')}
				bind:value={id}
				readonly={!writable || !!editing}
				description={t('lswan.id_help')}
				testid="lswan-id"
			/>{/if}
		{#each schema.filter((f) => f.group === kind) as f (f.key)}
			{#if f.key !== 'psk' || values.authby === 'secret'}
				{#if f.kind === 'flag'}<Toggle
						label={t(`lswan.field_${f.key}`)}
						checked={values[f.key] === '1'}
						onchange={(checked) => (values[f.key] = checked ? '1' : '0')}
						readonly={!writable}
						testid={`lswan-field-${f.key}`}
					/>
				{:else if f.kind === 'choices' || f.kind === 'references'}<ListField
						label={t(`lswan.field_${f.key}`)}
						values={words(values[f.key] ?? '')}
						onchange={(v) => (values[f.key] = v.join('\n'))}
						options={[
							...new Set([
								...(f.kind === 'references'
									? proposals.map((p) => p['.name'])
									: (f.options ?? [])),
								...words(values[f.key] ?? ''),
							]),
						].map((value) => ({ value, label: value }))}
						readonly={!writable}
						description={t(
							f.kind === 'references'
								? 'lswan.references_help'
								: 'lswan.algorithm_help',
						)}
						testid={`lswan-field-${f.key}`}
					/>
				{:else if f.kind === 'enum' || f.kind === 'interface' || f.kind === 'binding'}<Select
						label={t(`lswan.field_${f.key}`)}
						bind:value={values[f.key]}
						options={[
							...new Set([
								...(f.kind === 'enum'
									? (f.options ?? [])
									: f.kind === 'binding'
										? (st?.bindings ?? []).map((b) => b.name)
										: (st?.networks ?? [])),
								values[f.key] ?? '',
								...(f.kind === 'enum' ? [] : ['']),
							]),
						].map((value) => ({
							value,
							label:
								value === ''
									? t('lswan.unset')
									: f.kind === 'enum' &&
										  ['auto', 'authby', 'debug', 'dpdaction'].includes(f.key)
										? t(`lswan.option_${value}`)
										: value,
						}))}
						readonly={!writable}
						testid={`lswan-field-${f.key}`}
					/>
				{:else if listKinds.includes(f.kind)}<fieldset class="fieldset">
						<label class="fieldset-legend" for={`lswan-input-${f.key}`}
							>{t(`lswan.field_${f.key}`)}</label
						><textarea
							class="textarea w-full"
							id={`lswan-input-${f.key}`}
							bind:value={values[f.key]}
							readonly={!writable}
							rows="3"
							data-testid={`lswan-field-${f.key}`}></textarea>
						<p class="text-sm">{t('lswan.list_help')}</p>
					</fieldset>
				{:else}<TextField
						label={t(`lswan.field_${f.key}`)}
						bind:value={values[f.key]}
						type={f.kind === 'secret' ? 'password' : 'text'}
						readonly={!writable}
						testid={`lswan-field-${f.key}`}
					/>{/if}
			{/if}
		{/each}
		<div class="modal-action">
			<button
				type="button"
				class="btn"
				onclick={() => (open = false)}
				data-testid="lswan-cancel">{t('lswan.cancel')}</button
			><button
				type="button"
				class="btn btn-primary"
				disabled={!writable}
				onclick={done}
				data-testid="lswan-done">{t('lswan.done')}</button
			>
		</div>
	{/if}
</Modal>
