<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- One Engine operation: its form or confirmation, progress and result. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		DynamicList,
		Fields,
		FileField,
		Form,
		formatBytes,
		formatDateTime,
		formatDuration,
		Loading,
		Meter,
		Modal,
		Output,
		Select,
		Stat,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
		type Validator,
	} from '@nuci/ui';
	import type { Json, Resource, Status } from './api';
	import { FILE_LIMIT, type Jobs } from './jobs.svelte';
	import {
		builtin,
		parameters,
		values,
		type Input,
		type Model,
		type Operation,
	} from './operations';
	import { present, type Cell, type Format, type Result, type TableResult } from './results';
	import { nameOf, referenceOf } from './resources';

	interface Props {
		jobs: Jobs;
		inventory: Status | null;
		/** A finished operation, to bring the inventory up to date. */
		ondone: () => void;
		onconsole: (row: Resource, command: string[], user: string) => void;
	}
	let { jobs, inventory, ondone, onconsole }: Props = $props();

	let op = $state<Operation | null>(null);
	let row = $state<Resource | null>(null);
	let open = $state(false);
	let model = $state<Model>({});
	let file = $state<File | null>(null);
	let fileError = $state<string | null>(null);
	let error = $state('');
	let result = $state<Result | null>(null);
	let exit = $state<number | null>(null);
	let shortened = $state(false);
	let form = $state<{ reveal(): boolean }>();

	const label = $derived(op ? t(`dockerman.op.${op.id}`) : '');
	const title = $derived(
		row ? t('dockerman.title', { action: label, name: nameOf(row) }) : label,
	);
	const text = (key: string) => String(model[key] ?? '');

	/** Opens the dialog; operations that only show something start at once. */
	export function show(next: Operation, target: Resource | null = null, initial?: Model) {
		op = next;
		row = target;
		model = initial ?? values(next);
		file = null;
		fileError = null;
		error = '';
		result = null;
		exit = null;
		open = true;
		if (next.run === 'view') void run();
	}

	async function run() {
		if (!op || jobs.busy) return;
		const current = op;
		if (form && !form.reveal()) return;
		if (current.upload) {
			fileError = !file
				? t('dockerman.file_missing')
				: !file.size || file.size > FILE_LIMIT
					? t('dockerman.file_limit')
					: null;
			if (fileError) return;
		}
		const params = parameters(current, model, row ? referenceOf(current, row) : undefined);
		if (current.id === 'container.console') {
			open = false;
			onconsole(row!, params.command as string[], text('user'));
			return;
		}
		error = '';
		try {
			const data = await jobs.run(current.id, params, file);
			if (current.id === 'container.create' && model.start) await start(data);
			finish(current, data);
		} catch (e) {
			error = (e as Error).message;
			if (!open) toasts.error(error);
		} finally {
			ondone();
		}
	}

	async function start(created: Json | undefined) {
		try {
			await jobs.run('container.start', { id: (created as { Id: string }).Id });
		} catch (e) {
			throw new Error(t('dockerman.not_started', { error: (e as Error).message }), {
				cause: e,
			});
		}
	}

	function finish(done: Operation, data: Json | undefined) {
		const info = (data ?? {}) as Record<string, Json>;
		result = present(done.id, data);
		exit = typeof info.exit_code === 'number' ? info.exit_code : null;
		shortened = info.truncated === true;
		if (result && open) return;
		open = false;
		toasts.success(
			typeof info.SpaceReclaimed === 'number'
				? t('dockerman.pruned', { size: formatBytes(info.SpaceReclaimed) })
				: t('dockerman.done', { action: title || t(`dockerman.op.${done.id}`) }),
		);
	}

	const help = (f: Input) =>
		f.help ? t(`dockerman.help.${f.help === true ? f.key : f.help}`) : undefined;
	const validate = (f: Input): Validator => {
		const own = f.check ? validators[f.check] : f.validate;
		return f.required
			? validators.all(validators.required, own ?? (() => null))
			: (own ?? (() => null));
	};
	const listed =
		(f: Input): Validator =>
		(v) =>
			v === '' ? null : validate(f)(v);
	function choices(f: Input) {
		const names = (rows: Resource[] | undefined) =>
			(rows ?? []).map((r) => ({ value: nameOf(r), label: nameOf(r) }));
		if (f.type === 'container') return names(inventory?.containers);
		if (f.type === 'network')
			return names(inventory?.networks).map((o) =>
				builtin({ id: '', name: o.value })
					? { ...o, label: t(`dockerman.network.${o.value}`) }
					: o,
			);
		if (f.type === 'image')
			return (inventory?.images ?? []).flatMap((r) =>
				(r.tags?.length ? r.tags : [r.id]).map((value) => ({ value, label: value })),
			);
		if (f.type === 'profile')
			return [
				{ value: '', label: t('dockerman.no_profile') },
				...(inventory?.auth_profiles ?? []).map((value) => ({ value, label: value })),
			];
		return (f.options ?? []).map((value) => ({
			value,
			label: t(`dockerman.${f.key}.${value || 'keep'}`),
		}));
	}
	const figure = (value: number, format: Format) =>
		format === 'bytes'
			? formatBytes(value)
			: format === 'seconds'
				? formatDuration(value)
				: new Intl.NumberFormat(document.documentElement.lang).format(value);
	function cellText(column: TableResult['columns'][number], value: Cell | undefined) {
		if (column.key === 'kind' || column.key === 'change')
			return t(`dockerman.${column.key}.${value}`);
		if (typeof value !== 'number') return value ?? '';
		if (column.format === 'time') return value ? formatDateTime(value) : '—';
		return figure(value, column.format ?? 'number');
	}
	const fields = $derived(op?.fields.filter((f) => f.type !== 'check') ?? []);
	const checks = $derived(op?.fields.filter((f) => f.type === 'check') ?? []);
</script>

<Modal bind:open {title} locked={jobs.busy} testid="docker-dialog">
	{#if op && open}
		<div class="flex flex-col gap-4">
			{#if op.destructive}
				<p class="text-sm" data-testid="docker-warning">
					{t(`dockerman.confirm.${op.id}`)}
				</p>
			{/if}
			{#if op.fields.length || op.upload}
				<Form bind:this={form} class="flex flex-col gap-4" onsubmit={run}>
					{#if op.upload}
						<FileField
							label={t(`dockerman.archive.${op.id}`)}
							description={t('dockerman.file_limit')}
							accept=".tar"
							error={fileError}
							disabled={jobs.busy}
							onfiles={(files) => {
								file = files[0] ?? null;
								fileError = null;
							}}
							testid="docker-file"
						/>
					{/if}
					{#if fields.length}
						<Fields>
							{#each fields as f (f.key)}
								{@const shared = {
									label: t(`dockerman.field.${f.key}`),
									description: help(f),
									readonly: jobs.busy,
									testid: `docker-field-${f.key}`,
								}}
								{#if f.type === 'list'}
									<DynamicList
										{...shared}
										placeholder={f.placeholder}
										validate={listed(f)}
										bind:values={
											() => model[f.key] as string[],
											(v) => (model[f.key] = v)
										}
									/>
								{:else if f.type === 'json'}
									<TextArea
										{...shared}
										rows={6}
										validate={validate(f)}
										bind:value={() => text(f.key), (v) => (model[f.key] = v)}
									/>
								{:else if f.type === 'text' || f.type === 'words'}
									<TextField
										{...shared}
										placeholder={f.placeholder}
										validate={validate(f)}
										autocomplete="off"
										bind:value={() => text(f.key), (v) => (model[f.key] = v)}
									/>
								{:else}
									<Select
										{...shared}
										options={choices(f)}
										placeholder={f.required ? t('dockerman.choose') : undefined}
										validate={validate(f)}
										bind:value={() => text(f.key), (v) => (model[f.key] = v)}
									/>
								{/if}
							{/each}
						</Fields>
					{/if}
					{#each checks as f (f.key)}
						<Toggle
							label={t(`dockerman.field.${f.key}`)}
							description={help(f)}
							readonly={jobs.busy}
							bind:checked={() => !!model[f.key], (v) => (model[f.key] = v)}
							testid={`docker-field-${f.key}`}
						/>
					{/each}
				</Form>
			{/if}
			{#if error}<Alert kind="error" testid="docker-error">{error}</Alert>{/if}
			{#if jobs.moved}
				<dl>
					<Meter
						label={t(op.upload ? 'dockerman.uploading' : 'dockerman.downloading')}
						value={jobs.moved.total ? jobs.moved.done / jobs.moved.total : null}
						text={t('dockerman.progress', {
							done: formatBytes(jobs.moved.done),
							total: formatBytes(jobs.moved.total),
						})}
					/>
				</dl>
			{:else if jobs.busy && !result}
				<Loading label={t('dockerman.working')} />
			{/if}
			{#if exit !== null}
				<Alert kind={exit ? 'warning' : 'success'} testid="docker-exit"
					>{t('dockerman.exit', { code: exit })}</Alert
				>
			{/if}
			{#if result?.kind === 'text'}
				<Output
					text={result.text}
					{label}
					empty={t('dockerman.no_output')}
					wrap={op?.id !== 'container.exec'}
					testid="docker-result"
				/>
				{#if shortened}<p class="text-base-content/70 text-sm">
						{t('dockerman.shortened')}
					</p>{/if}
			{:else if result?.kind === 'figures'}
				<dl data-testid="docker-result">
					{#each result.rows as r (r.key)}
						<Stat
							label={t(`dockerman.figure.${r.key}`)}
							value={r.of
								? t('dockerman.of', {
										value: figure(r.value, r.format),
										total: figure(r.of, r.format),
									})
								: figure(r.value, r.format)}
						/>
					{/each}
				</dl>
			{:else if result?.kind === 'table'}
				{@const table = result}
				<DataTable
					rows={table.rows.map((r, index) => ({ ...r, index }))}
					rowKey={(r) => r.index}
					columns={table.columns.map((c) => ({
						key: c.key,
						label: c.literal ? c.key : t(`dockerman.col.${c.key}`),
						mono: c.mono,
						align: c.format === 'bytes' || c.key === 'count' ? 'right' : undefined,
					}))}
					filter={table.rows.length > 10}
					caption={label}
					testid="docker-result"
				>
					{#snippet cell(r, column)}
						{cellText(
							table.columns.find((c) => c.key === column.key)!,
							(r as Record<string, Cell>)[column.key],
						)}
					{/snippet}
				</DataTable>
			{/if}
		</div>
	{/if}
	{#snippet actions()}
		{#if op}
			{#if jobs.busy}
				<Button kind="ghost" onclick={() => jobs.cancel()} testid="docker-cancel"
					>{t('dockerman.abort')}</Button
				>
			{:else}
				<Button kind="ghost" onclick={() => (open = false)} testid="docker-close"
					>{t(result || op.run === 'view' ? 'ui.close' : 'ui.cancel')}</Button
				>
			{/if}
			<Button
				kind={op.destructive ? 'danger' : op.run === 'view' ? 'default' : 'primary'}
				busy={jobs.busy}
				onclick={run}
				testid="docker-execute"
				>{op.run === 'view'
					? t('dockerman.again')
					: t(
							op.id === 'container.exec' ? 'dockerman.run' : `dockerman.op.${op.id}`,
						)}</Button
			>
		{/if}
	{/snippet}
</Modal>
