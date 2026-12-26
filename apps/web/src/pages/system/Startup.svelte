<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- System → Startup: init scripts (rc) and /etc/rc.local. -->
<script lang="ts">
	import { Play, Power, PowerOff, RotateCw, Square } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { type InitScript, isRpcError, type ProcdService, UbusStatus } from '@nuci/rpc';
	import {
		Alert,
		Badge,
		Button,
		DataTable,
		errorText,
		Loading,
		Modal,
		Page,
		Section,
		TextArea,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { rpc } from '../../lib/services';
	import { session } from '../../lib/session.svelte';

	type Action = 'start' | 'stop' | 'restart' | 'enable' | 'disable';
	type Row = InitScript & { name: string };

	let scripts = $state<Row[]>([]);
	let loading = $state(true);
	let busy = $state<string | null>(null);
	let asking = $state<{ name: string; action: Action } | null>(null);
	let rcLocal = $state('');
	let rcLoaded = $state(false);
	let rcBusy = $state(false);
	let rcError = $state('');
	let error = $state('');

	const ICONS = {
		start: Play,
		stop: Square,
		restart: RotateCw,
		enable: Power,
		disable: PowerOff,
	};
	/** Without these the router, or this page, cannot be reached. */
	const VITAL = ['boot', 'dnsmasq', 'dropbear', 'firewall', 'network', 'rpcd', 'uhttpd', 'wpad'];

	const canInit = $derived(session.acl.canCall('rc', 'init'));

	async function load() {
		try {
			// Fast path: no per-script running check; procd knows what runs.
			const [list, procd] = await Promise.all([
				rpc.rc.list(true),
				rpc.service.list().catch(() => ({}) as Record<string, ProcdService>),
			]);
			scripts = Object.entries(list)
				.map(([name, s]) => {
					const svc = procd[name];
					const running = svc
						? Object.values(svc.instances ?? {}).some((i) => i.running)
						: undefined;
					return { ...s, running, name };
				})
				.sort((a, b) => (a.start ?? 99) - (b.start ?? 99) || a.name.localeCompare(b.name));
			error = '';
		} catch (e) {
			error = errorText(e);
		} finally {
			loading = false;
		}
	}

	function ask(name: string, action: Action) {
		if (VITAL.includes(name) && ['stop', 'restart', 'disable'].includes(action))
			asking = { name, action };
		else void act(name, action);
	}

	async function act(name: string, action: Action) {
		asking = null;
		busy = `${name}:${action}`;
		try {
			await rpc.rc.init(name, action);
			toasts.success(t('startup.done', { name, action: t(`startup.action.${action}`) }));
		} catch (e) {
			toasts.error(errorText(e));
		} finally {
			busy = null;
			await load();
		}
	}

	async function saveRcLocal() {
		rcBusy = true;
		try {
			const text = rcLocal.endsWith('\n') ? rcLocal : `${rcLocal}\n`;
			await rpc.file.write('/etc/rc.local', text, { mode: 0o755 });
			toasts.success(t('startup.rclocal_saved'));
		} catch (e) {
			toasts.error(errorText(e));
		} finally {
			rcBusy = false;
		}
	}

	onMount(() => {
		void load();
		rpc.file
			.read('/etc/rc.local')
			.catch((e) => {
				if (isRpcError(e) && e.isNotFound) return '';
				throw e;
			})
			.then((s) => {
				rcLocal = s;
				rcLoaded = true;
			})
			.catch(
				(e) =>
					// rpcd answers NOT_SUPPORTED for files of 256 KiB and more.
					(rcError =
						isRpcError(e) && e.kind === 'ubus' && e.code === UbusStatus.NOT_SUPPORTED
							? t('startup.rclocal_too_large')
							: errorText(e)),
			);
	});
</script>

<Page title={t('startup.title')} description={t('startup.description')} readonly={!canInit}>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	<Section title={t('startup.scripts')}>
		{#if loading}
			<Loading />
		{:else}
			<DataTable
				testid="init-scripts"
				rows={scripts}
				rowKey={(r) => r.name}
				filter
				columns={[
					{ key: 'name', label: t('startup.col.name'), sortable: true },
					{
						key: 'start',
						label: t('startup.col.priority'),
						align: 'right',
						sortable: true,
						value: (r) => r.start ?? 999,
					},
					{ key: 'enabled', label: t('startup.col.boot') },
					{ key: 'running', label: t('startup.col.status') },
					...(canInit
						? [
								{
									key: 'actions',
									label: '',
									align: 'right' as const,
								},
							]
						: []),
				]}
			>
				{#snippet cell(r, col)}
					{#if col.key === 'start'}{r.start ?? '—'}
					{:else if col.key === 'enabled'}
						<Badge kind={r.enabled ? 'success' : 'neutral'}
							>{r.enabled ? t('startup.enabled') : t('startup.disabled')}</Badge
						>
					{:else if col.key === 'running'}
						{#if r.running === undefined}—{:else}<Badge
								kind={r.running ? 'success' : 'neutral'}
								>{r.running ? t('startup.running') : t('startup.stopped')}</Badge
							>{/if}
					{:else if col.key === 'actions'}
						<div
							class="flex flex-wrap justify-end gap-1"
							role="group"
							aria-label={t('startup.actions_for', { name: r.name })}
						>
							{#each [r.enabled ? 'disable' : 'enable', 'start', 'restart', 'stop'] as Action[] as a (a)}
								<Button
									kind="ghost"
									size="xs"
									icon={ICONS[a]}
									label={t('startup.action_for', {
										action: t(`startup.action.${a}`),
										name: r.name,
									})}
									busy={busy === `${r.name}:${a}`}
									disabled={busy !== null}
									onclick={() => ask(r.name, a)}
									testid="init-{r.name}-{a}"
								/>
							{/each}
						</div>
					{:else}<span class="font-medium">{r.name}</span>{/if}
				{/snippet}
			</DataTable>
		{/if}
	</Section>

	<Section title={t('startup.rclocal')} description={t('startup.rclocal_help')}>
		{#if rcError}<Alert kind="error">{rcError}</Alert>
		{:else if !rcLoaded}<Loading />
		{:else}
			<TextArea
				label="/etc/rc.local"
				bind:value={rcLocal}
				wrap={false}
				readonly={!canInit}
				testid="rc-local"
			/>
			{#if canInit}
				<div>
					<Button busy={rcBusy} onclick={saveRcLocal} testid="rc-local-save"
						>{t('startup.rclocal_save')}</Button
					>
				</div>
			{/if}
		{/if}
	</Section>
</Page>

<Modal
	open={asking !== null}
	title={asking
		? t('startup.action_for', {
				action: t(`startup.action.${asking.action}`),
				name: asking.name,
			})
		: ''}
	onclose={() => (asking = null)}
	testid="init-confirm"
>
	{#if asking}<p>{t(`startup.confirm.${asking.action}`, { name: asking.name })}</p>{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (asking = null)}>{t('ui.cancel')}</Button>
		<Button
			kind="danger"
			onclick={() => asking && act(asking.name, asking.action)}
			testid="init-confirm-go">{asking ? t(`startup.action.${asking.action}`) : ''}</Button
		>
	{/snippet}
</Modal>
