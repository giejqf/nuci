<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import { Play, Plus, Power, RefreshCw, RotateCw, Save, Square, Trash2 } from '@lucide/svelte';
	import { onDestroy, onMount } from 'svelte';
	import { samba4Api, type SambaAction, type SambaStatus } from './api';
	import { validateMask, validatePath, validateShareName, validateUInt } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(samba4Api(host));
	const canWriteUci = $derived(host.uci.canWrite('samba4'));
	const canControl = $derived(host.hasAccess('nuci-app-samba4', 'write'));

	let status = $state<SambaStatus | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let tab = $state('general');
	let tmplLoaded = $state(false);
	let tmplContent = $state('');
	let tmplSaving = $state(false);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;

	const sambaSec = $derived(uci.sections('samba4', 'samba')[0]?.['.name'] ?? '');
	const shares = $derived(uci.sections('samba4', 'sambashare'));
	const networks = $derived(status?.networks ?? []);

	function ensureSamba(): string {
		if (sambaSec) return sambaSec;
		return uci.add('samba4', 'samba', undefined, { workgroup: 'WORKGROUP' });
	}

	function opt(sec: string, key: string, fallback = ''): string {
		if (!sec) return fallback;
		const v = uci.get('samba4', sec, key);
		return typeof v === 'string' ? v : fallback;
	}

	function optFlag(sec: string, key: string, fallback = false): boolean {
		if (!sec) return fallback;
		const v = uci.get('samba4', sec, key);
		if (v === undefined || v === null || v === '') return fallback;
		return v === '1' || v === 'true' || v === 'yes';
	}

	function setGlobal(key: string, value: string): void {
		if (!canWriteUci) return;
		const sid = ensureSamba();
		uci.set('samba4', sid, key, value === '' ? undefined : value);
	}

	function setGlobalFlag(key: string, enabled: boolean): void {
		setGlobal(key, enabled ? '1' : '0');
	}

	const selectedIfaces = $derived.by(() => {
		const raw = opt(sambaSec, 'interface', '');
		return raw
			.split(/\s+/)
			.map((s) => s.trim())
			.filter(Boolean);
	});

	function toggleInterface(net: string, checked: boolean): void {
		const cur = selectedIfaces;
		const next = checked
			? cur.includes(net)
				? cur
				: [...cur, net]
			: cur.filter((x) => x !== net);
		setGlobal('interface', next.join(' '));
	}

	function setShare(sid: string, key: string, value: string): void {
		if (!canWriteUci) return;
		uci.set('samba4', sid, key, value === '' ? undefined : value);
	}

	function setShareYesNo(sid: string, key: string, enabled: boolean): void {
		setShare(sid, key, enabled ? 'yes' : 'no');
	}

	function setShareBool(sid: string, key: string, enabled: boolean): void {
		setShare(sid, key, enabled ? '1' : '0');
	}

	function addShare(): void {
		if (!canWriteUci) return;
		uci.add('samba4', 'sambashare', undefined, {
			name: 'share',
			path: '/mnt',
			browseable: 'yes',
			read_only: 'no',
			guest_ok: 'yes',
			create_mask: '0666',
			dir_mask: '0777',
		});
	}

	function removeShare(sid: string): void {
		if (!canWriteUci) return;
		uci.remove('samba4', sid);
	}

	function clearPoll(): void {
		if (pollTimer) {
			clearTimeout(pollTimer);
			pollTimer = null;
		}
	}

	async function refresh(): Promise<void> {
		try {
			status = await api.status();
			error = null;
			if (status.job?.running) {
				clearPoll();
				pollTimer = setTimeout(() => void refresh(), 700);
			}
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function loadTemplate(): Promise<void> {
		try {
			const res = await api.template();
			tmplContent = res.content;
			tmplLoaded = true;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function saveTemplate(): Promise<void> {
		if (!canControl || tmplSaving) return;
		tmplSaving = true;
		error = null;
		try {
			await api.writeTemplate(tmplContent);
			toasts.info(t('app.samba4.template.saved'));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			toasts.error(error);
		} finally {
			tmplSaving = false;
		}
	}

	async function runAction(action: SambaAction): Promise<void> {
		if (!canControl || busy) return;
		busy = action;
		error = null;
		try {
			await api.service(action);
			for (let i = 0; i < 40; i++) {
				await new Promise((r) => setTimeout(r, 400));
				status = await api.status();
				if (!status.job?.running) break;
			}
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			toasts.error(error);
		} finally {
			busy = null;
		}
	}

	$effect(() => {
		if (tab === 'template' && !tmplLoaded) {
			void loadTemplate();
		}
	});

	onMount(async () => {
		try {
			await Promise.all([uci.load('samba4'), refresh()]);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	});

	onDestroy(clearPoll);
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-start justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold">{t('app.samba4.title')}</h1>
			<p class="mt-1 text-sm opacity-75">{t('app.samba4.subtitle')}</p>
		</div>
		<div class="flex items-center gap-2">
			{#if status?.version}
				<span class="badge badge-outline font-mono text-xs">{status.version}</span>
			{/if}
			{#if status}
				<span
					class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
					data-testid="samba4-state"
				>
					{status.running
						? `${t('app.samba4.state.running')}${status.pid ? ` (${status.pid})` : ''}`
						: t('app.samba4.state.stopped')}
				</span>
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				aria-label={t('app.samba4.action.refresh')}
				onclick={() => void refresh()}
				disabled={!!busy}
				data-testid="samba4-refresh"
			>
				<RefreshCw class="h-4 w-4" />
			</button>
		</div>
	</div>

	{#if error}
		<div class="alert alert-error text-sm" role="alert">
			<span>{error}</span>
		</div>
	{/if}

	{#if loading}
		<div class="flex justify-center py-12">
			<span class="loading loading-spinner loading-md"></span>
		</div>
	{:else if status && !status.installed}
		<div class="alert alert-warning text-sm" role="status">
			<span>{t('app.samba4.notInstalled')}</span>
		</div>
	{:else}
		{#if status?.custom_smb_conf}
			<div class="alert alert-warning text-sm" role="status">
				<span>{t('app.samba4.customConf')}</span>
			</div>
		{/if}

		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm btn-primary gap-1"
				disabled={!canControl || !!busy || status?.running}
				onclick={() => void runAction('start')}
				data-testid="samba4-start"
			>
				<Play class="h-4 w-4" />
				{t('app.samba4.action.start')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('stop')}
				data-testid="samba4-stop"
			>
				<Square class="h-4 w-4" />
				{t('app.samba4.action.stop')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy}
				onclick={() => void runAction('restart')}
				data-testid="samba4-restart"
			>
				<RotateCw class="h-4 w-4" />
				{t('app.samba4.action.restart')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('reload')}
				data-testid="samba4-reload"
			>
				<RefreshCw class="h-4 w-4" />
				{t('app.samba4.action.reload')}
			</button>
			{#if status?.enabled}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('disable')}
					data-testid="samba4-disable"
				>
					<Power class="h-4 w-4" />
					{t('app.samba4.action.disable')}
				</button>
			{:else}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('enable')}
					data-testid="samba4-enable"
				>
					<Power class="h-4 w-4" />
					{t('app.samba4.action.enable')}
				</button>
			{/if}
		</div>

		<Tabs
			bind:active={tab}
			tabs={[
				{ id: 'general', label: t('app.samba4.tab.general') },
				{ id: 'shares', label: t('app.samba4.tab.shares') },
				{ id: 'template', label: t('app.samba4.tab.template') },
			]}
		>
			{#if tab === 'general'}
				<Section title={t('app.samba4.general.title')}>
					<div class="space-y-4">
						<div>
							<p class="mb-1 text-sm font-medium">
								{t('app.samba4.general.interface')}
							</p>
							<p class="mb-2 text-xs opacity-75">
								{t('app.samba4.general.interfaceHelp')}
							</p>
							<div class="flex flex-wrap gap-3">
								{#each networks as net (net)}
									<label
										class="inline-flex cursor-pointer items-center gap-1.5 text-sm"
									>
										<input
											type="checkbox"
											class="checkbox checkbox-xs"
											checked={selectedIfaces.includes(net)}
											disabled={!canWriteUci}
											onchange={(e) =>
												toggleInterface(net, e.currentTarget.checked)}
											data-testid={`samba4-iface-${net}`}
										/>
										<span>{net}</span>
									</label>
								{/each}
							</div>
						</div>

						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="smb-wg">
									{t('app.samba4.general.workgroup')}
								</label>
								<input
									id="smb-wg"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(sambaSec, 'workgroup')}
									disabled={!canWriteUci}
									placeholder="WORKGROUP"
									oninput={(e) => setGlobal('workgroup', e.currentTarget.value)}
									data-testid="samba4-workgroup"
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="smb-desc">
									{t('app.samba4.general.description')}
								</label>
								<input
									id="smb-desc"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(sambaSec, 'description')}
									disabled={!canWriteUci}
									placeholder="Samba4 on OpenWrt"
									oninput={(e) => setGlobal('description', e.currentTarget.value)}
									data-testid="samba4-description"
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="smb-charset">
									{t('app.samba4.general.charset')}
								</label>
								<input
									id="smb-charset"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt(sambaSec, 'charset')}
									disabled={!canWriteUci}
									placeholder="UTF-8"
									oninput={(e) => setGlobal('charset', e.currentTarget.value)}
								/>
							</div>
						</div>

						<div class="grid gap-3 md:grid-cols-2">
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={optFlag(sambaSec, 'enable_extra_tuning', false)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag(
											'enable_extra_tuning',
											e.currentTarget.checked,
										)}
								/>
								<span>{t('app.samba4.general.extraTuning')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={optFlag(sambaSec, 'disable_async_io', false)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('disable_async_io', e.currentTarget.checked)}
								/>
								<span>{t('app.samba4.general.syncIo')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={optFlag(sambaSec, 'macos', false)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag('macos', e.currentTarget.checked)}
								/>
								<span>{t('app.samba4.general.macos')}</span>
							</label>
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={optFlag(sambaSec, 'allow_legacy_protocols', false)}
									disabled={!canWriteUci}
									onchange={(e) =>
										setGlobalFlag(
											'allow_legacy_protocols',
											e.currentTarget.checked,
										)}
								/>
								<span>{t('app.samba4.general.legacy')}</span>
							</label>
							{#if status?.has_nmbd}
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={optFlag(sambaSec, 'disable_netbios', false)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setGlobalFlag(
												'disable_netbios',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.samba4.general.disableNetbios')}</span>
								</label>
							{/if}
							{#if status?.has_ad_dc}
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={optFlag(sambaSec, 'disable_ad_dc', false)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setGlobalFlag('disable_ad_dc', e.currentTarget.checked)}
									/>
									<span>{t('app.samba4.general.disableAdDc')}</span>
								</label>
							{/if}
							{#if status?.has_winbind}
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="checkbox checkbox-sm"
										checked={optFlag(sambaSec, 'disable_winbind', false)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setGlobalFlag(
												'disable_winbind',
												e.currentTarget.checked,
											)}
									/>
									<span>{t('app.samba4.general.disableWinbind')}</span>
								</label>
							{/if}
						</div>
					</div>
				</Section>
			{:else if tab === 'shares'}
				<Section title={t('app.samba4.shares.title')}>
					{#if canWriteUci}
						<div class="mb-4 flex justify-end">
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								onclick={addShare}
								data-testid="samba4-share-add"
							>
								<Plus class="h-4 w-4" />
								{t('app.samba4.shares.add')}
							</button>
						</div>
					{/if}

					{#if shares.length === 0}
						<p class="text-sm opacity-75">{t('app.samba4.shares.empty')}</p>
					{:else}
						<div class="space-y-4">
							{#each shares as sec, idx (sec['.name'])}
								{@const sid = sec['.name']}
								<div
									class="rounded-box border border-base-300 p-4"
									data-testid={`samba4-share-card-${idx}`}
								>
									<div class="mb-3 flex items-center justify-between gap-2">
										<span class="font-semibold">
											{opt(sid, 'name') || `#${idx + 1}`}
										</span>
										{#if canWriteUci}
											<button
												type="button"
												class="btn btn-ghost btn-xs text-error"
												onclick={() => removeShare(sid)}
											>
												<Trash2 class="h-3.5 w-3.5" />
												{t('app.samba4.shares.delete')}
											</button>
										{/if}
									</div>

									<div class="grid gap-4 md:grid-cols-3">
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`sh-name-${sid}`}
											>
												{t('app.samba4.shares.name')}
											</label>
											<input
												id={`sh-name-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'name')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setShare(sid, 'name', e.currentTarget.value)}
												data-testid={`samba4-share-name-${idx}`}
											/>
											{#if validateShareName(opt(sid, 'name'))}
												<p class="mt-1 text-xs text-error">
													{t(validateShareName(opt(sid, 'name'))!)}
												</p>
											{/if}
										</div>

										<div class="md:col-span-2">
											<label
												class="mb-1 block text-sm font-medium"
												for={`sh-path-${sid}`}
											>
												{t('app.samba4.shares.path')}
											</label>
											<input
												id={`sh-path-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												value={opt(sid, 'path')}
												disabled={!canWriteUci}
												placeholder="/mnt/usb"
												oninput={(e) =>
													setShare(sid, 'path', e.currentTarget.value)}
												data-testid={`samba4-share-path-${idx}`}
											/>
											{#if validatePath(opt(sid, 'path'))}
												<p class="mt-1 text-xs text-error">
													{t(validatePath(opt(sid, 'path'))!)}
												</p>
											{/if}
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`sh-users-${sid}`}
											>
												{t('app.samba4.shares.users')}
											</label>
											<input
												id={`sh-users-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'users')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setShare(sid, 'users', e.currentTarget.value)}
											/>
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`sh-cmask-${sid}`}
											>
												{t('app.samba4.shares.createMask')}
											</label>
											<input
												id={`sh-cmask-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												value={opt(sid, 'create_mask')}
												disabled={!canWriteUci}
												placeholder="0666"
												maxlength="4"
												oninput={(e) =>
													setShare(
														sid,
														'create_mask',
														e.currentTarget.value,
													)}
											/>
											{#if validateMask(opt(sid, 'create_mask'))}
												<p class="mt-1 text-xs text-error">
													{t(validateMask(opt(sid, 'create_mask'))!)}
												</p>
											{/if}
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`sh-dmask-${sid}`}
											>
												{t('app.samba4.shares.dirMask')}
											</label>
											<input
												id={`sh-dmask-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												value={opt(sid, 'dir_mask')}
												disabled={!canWriteUci}
												placeholder="0777"
												maxlength="4"
												oninput={(e) =>
													setShare(
														sid,
														'dir_mask',
														e.currentTarget.value,
													)}
											/>
											{#if validateMask(opt(sid, 'dir_mask'))}
												<p class="mt-1 text-xs text-error">
													{t(validateMask(opt(sid, 'dir_mask'))!)}
												</p>
											{/if}
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`sh-vfs-${sid}`}
											>
												{t('app.samba4.shares.vfsObjects')}
											</label>
											<input
												id={`sh-vfs-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full font-mono"
												value={opt(sid, 'vfs_objects')}
												disabled={!canWriteUci}
												oninput={(e) =>
													setShare(
														sid,
														'vfs_objects',
														e.currentTarget.value,
													)}
											/>
										</div>

										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for={`sh-tmmax-${sid}`}
											>
												{t('app.samba4.shares.timemachineMax')}
											</label>
											<input
												id={`sh-tmmax-${sid}`}
												type="text"
												class="input input-bordered input-sm w-full"
												value={opt(sid, 'timemachine_maxsize')}
												disabled={!canWriteUci}
												maxlength="5"
												oninput={(e) =>
													setShare(
														sid,
														'timemachine_maxsize',
														e.currentTarget.value,
													)}
											/>
											{#if validateUInt(opt(sid, 'timemachine_maxsize'))}
												<p class="mt-1 text-xs text-error">
													{t(
														validateUInt(
															opt(sid, 'timemachine_maxsize'),
														)!,
													)}
												</p>
											{/if}
										</div>
									</div>

									<div class="mt-3 flex flex-wrap gap-4">
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optFlag(sid, 'browseable', true)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setShareYesNo(
														sid,
														'browseable',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.samba4.shares.browseable')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optFlag(sid, 'read_only', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setShareYesNo(
														sid,
														'read_only',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.samba4.shares.readOnly')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optFlag(sid, 'guest_ok', true)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setShareYesNo(
														sid,
														'guest_ok',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.samba4.shares.guestOk')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optFlag(sid, 'guest_only', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setShareYesNo(
														sid,
														'guest_only',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.samba4.shares.guestOnly')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optFlag(sid, 'inherit_owner', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setShareYesNo(
														sid,
														'inherit_owner',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.samba4.shares.inheritOwner')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optFlag(sid, 'force_root', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setShareBool(
														sid,
														'force_root',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.samba4.shares.forceRoot')}</span>
										</label>
										<label
											class="inline-flex cursor-pointer items-center gap-2 text-sm"
										>
											<input
												type="checkbox"
												class="checkbox checkbox-sm"
												checked={optFlag(sid, 'timemachine', false)}
												disabled={!canWriteUci}
												onchange={(e) =>
													setShareBool(
														sid,
														'timemachine',
														e.currentTarget.checked,
													)}
											/>
											<span>{t('app.samba4.shares.timemachine')}</span>
										</label>
									</div>
								</div>
							{/each}
						</div>
					{/if}
				</Section>
			{:else}
				<Section title={t('app.samba4.template.title')}>
					<p class="mb-3 text-sm opacity-75">{t('app.samba4.template.help')}</p>
					<textarea
						class="textarea textarea-bordered w-full font-mono text-xs"
						rows="18"
						aria-label={t('app.samba4.template.title')}
						bind:value={tmplContent}
						disabled={!canControl}
						data-testid="samba4-template-editor"></textarea>
					{#if canControl}
						<div class="mt-3 flex justify-end">
							<button
								type="button"
								class="btn btn-sm btn-primary gap-1"
								disabled={tmplSaving}
								onclick={() => void saveTemplate()}
								data-testid="samba4-template-save"
							>
								<Save class="h-4 w-4" />
								{t('app.samba4.template.save')}
							</button>
						</div>
					{/if}
				</Section>
			{/if}
		</Tabs>
	{/if}
</div>
