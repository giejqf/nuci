<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, Section, Tabs, toasts } from '@nuci/ui';
	import {
		ExternalLink,
		Pencil,
		Play,
		Plus,
		Power,
		RefreshCw,
		RotateCw,
		Square,
		Trash2,
	} from '@lucide/svelte';
	import { onDestroy, onMount } from 'svelte';
	import {
		radicale3Api,
		type HashMethod,
		type Radicale3Action,
		type Radicale3Status,
	} from './api';
	import {
		parseWebUrl,
		validateHostPort,
		validatePath,
		validateUInt,
		validateUsername,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(radicale3Api(host));
	const canWriteUci = $derived(host.uci.canWrite('radicale3'));
	const canControl = $derived(host.hasAccess('nuci-app-radicale3', 'write'));

	let status = $state<Radicale3Status | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let tab = $state('server');
	let newHost = $state('');
	let hostError = $state<string | null>(null);
	let pollTimer: ReturnType<typeof setTimeout> | null = null;

	// User editor state
	let editingUser = $state<string | null>(null);
	let userName = $state('');
	let userMethod = $state<HashMethod>('sha512');
	let userPass = $state('');
	let userConfirm = $state('');
	let userHash = $state('');
	let userError = $state<string | null>(null);
	let userSaving = $state(false);

	function opt(section: string, key: string, fallback = ''): string {
		const v = uci.get('radicale3', section, key);
		return typeof v === 'string' ? v : fallback;
	}

	function optList(section: string, key: string): string[] {
		const v = uci.get('radicale3', section, key);
		if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
		if (typeof v === 'string' && v.trim()) return [v.trim()];
		return [];
	}

	function optFlag(section: string, key: string, fallback = false): boolean {
		const v = uci.get('radicale3', section, key);
		if (v === undefined || v === null || v === '') return fallback;
		return v === '1' || v === 'true';
	}

	function setOpt(section: string, key: string, value: string | string[]): void {
		if (!canWriteUci) return;
		if (!uci.getSection('radicale3', section)) {
			uci.add('radicale3', 'section', section);
		}
		if (typeof value === 'string' && value === '') {
			uci.set('radicale3', section, key, undefined);
		} else {
			uci.set('radicale3', section, key, value);
		}
	}

	function setFlag(section: string, key: string, enabled: boolean): void {
		setOpt(section, key, enabled ? '1' : '0');
	}

	const hosts = $derived(optList('server', 'host'));
	const sslEnabled = $derived(optFlag('server', 'ssl', false));
	const authType = $derived(opt('auth', 'type', ''));
	const authEnc = $derived(opt('auth', 'htpasswd_encryption', 'autodetect'));
	const rightsType = $derived(opt('rights', 'type', ''));
	const userSections = $derived(uci.sections('radicale3', 'user'));

	const webInfo = $derived(
		parseWebUrl(
			hosts,
			sslEnabled,
			typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1',
		),
	);

	const encOptions = $derived.by(() => {
		const caps = status?.capabilities;
		const items: { value: HashMethod; label: string }[] = [
			{ value: 'plain', label: t('app.radicale3.auth.encPlain') },
			{ value: 'md5', label: t('app.radicale3.auth.encMd5') },
			{ value: 'sha256', label: t('app.radicale3.auth.encSha256') },
			{ value: 'sha512', label: t('app.radicale3.auth.encSha512') },
		];
		if (caps?.bcrypt) items.push({ value: 'bcrypt', label: t('app.radicale3.auth.encBcrypt') });
		if (caps?.argon2) items.push({ value: 'argon2', label: t('app.radicale3.auth.encArgon2') });
		return items;
	});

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

	async function runAction(action: Radicale3Action): Promise<void> {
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

	function addHost(): void {
		const err = validateHostPort(newHost);
		if (err) {
			hostError = t(err);
			return;
		}
		hostError = null;
		const val = newHost.trim();
		const next = hosts.includes(val) ? hosts : [...hosts, val];
		setOpt('server', 'host', next);
		newHost = '';
	}

	function removeHost(entry: string): void {
		const next = hosts.filter((h) => h !== entry);
		setOpt('server', 'host', next);
	}

	function startAddUser(): void {
		editingUser = '__new__';
		userName = '';
		const effective = authEnc !== 'autodetect' && authEnc ? (authEnc as HashMethod) : 'sha512';
		userMethod = effective;
		userPass = '';
		userConfirm = '';
		userHash = '';
		userError = null;
	}

	function startEditUser(secId: string): void {
		editingUser = secId;
		userName = opt(secId, 'name', '');
		const effective = authEnc !== 'autodetect' && authEnc ? (authEnc as HashMethod) : 'sha512';
		userMethod = effective;
		userPass = '';
		userConfirm = '';
		userHash = opt(secId, 'password', '');
		userError = null;
	}

	function cancelUser(): void {
		editingUser = null;
		userError = null;
	}

	async function saveUser(): Promise<void> {
		if (!canWriteUci || !editingUser) return;
		const existing = userSections
			.filter((s) => s['.name'] !== editingUser)
			.map((s) => (typeof s.name === 'string' ? s.name : ''))
			.filter(Boolean);
		const nameErr = validateUsername(userName, existing);
		if (nameErr) {
			userError = t(nameErr);
			return;
		}
		if (userPass !== userConfirm) {
			userError = t('app.radicale3.err.passMismatch');
			return;
		}
		let finalHash = userHash.trim();
		if (userPass.length > 0) {
			if (!canControl) {
				userError = t('app.radicale3.err.encryptFailed');
				return;
			}
			const method: HashMethod =
				authEnc !== 'autodetect' && authEnc ? (authEnc as HashMethod) : userMethod;
			userSaving = true;
			userError = null;
			try {
				const res = await api.encrypt(method, userPass);
				finalHash = res.encrypted_password;
			} catch (e) {
				userError = e instanceof Error ? e.message : t('app.radicale3.err.encryptFailed');
				userSaving = false;
				return;
			} finally {
				userSaving = false;
			}
		}
		if (!finalHash) {
			userError = t('app.radicale3.err.passRequired');
			return;
		}
		if (editingUser === '__new__') {
			uci.add('radicale3', 'user', undefined, {
				name: userName.trim(),
				password: finalHash,
			});
		} else {
			uci.set('radicale3', editingUser, 'name', userName.trim());
			uci.set('radicale3', editingUser, 'password', finalHash);
		}
		editingUser = null;
		userPass = '';
		userConfirm = '';
		userError = null;
	}

	function deleteUser(secId: string): void {
		if (!canWriteUci) return;
		uci.remove('radicale3', secId);
		if (editingUser === secId) editingUser = null;
	}

	onMount(async () => {
		try {
			await Promise.all([uci.load('radicale3'), refresh()]);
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
			<h1 class="text-2xl font-semibold">{t('app.radicale3.title')}</h1>
			<p class="mt-1 text-sm opacity-75">{t('app.radicale3.subtitle')}</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if status}
				<span
					class="badge {status.running ? 'badge-success' : 'badge-neutral'}"
					data-testid="radicale3-state"
				>
					{status.running
						? `${t('app.radicale3.state.running')}${status.pid ? ` (${status.pid})` : ''}`
						: t('app.radicale3.state.stopped')}
				</span>
			{/if}
			{#if status?.running && webInfo.url}
				<a
					href={webInfo.url}
					target="_blank"
					rel="noreferrer noopener"
					class="btn btn-sm btn-outline gap-1"
					data-testid="radicale3-open-web"
				>
					<ExternalLink class="h-4 w-4" />
					{t('app.radicale3.openWeb')}
				</a>
			{/if}
			<button
				type="button"
				class="btn btn-sm btn-ghost"
				aria-label={t('app.radicale3.action.refresh')}
				onclick={() => void refresh()}
				disabled={!!busy}
				data-testid="radicale3-refresh"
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
			<span>{t('app.radicale3.notInstalled')}</span>
		</div>
	{:else}
		{#if status?.custom_config}
			<div class="alert alert-warning text-sm" role="status">
				<span>{t('app.radicale3.customConfig')}</span>
			</div>
		{/if}
		{#if webInfo.loopbackOnly}
			<div class="alert alert-info text-sm" role="status">
				<span>{t('app.radicale3.loopbackNote')}</span>
			</div>
		{/if}

		<div class="flex flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm btn-primary gap-1"
				disabled={!canControl || !!busy || status?.running}
				onclick={() => void runAction('start')}
				data-testid="radicale3-start"
			>
				<Play class="h-4 w-4" />
				{t('app.radicale3.action.start')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('stop')}
				data-testid="radicale3-stop"
			>
				<Square class="h-4 w-4" />
				{t('app.radicale3.action.stop')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy}
				onclick={() => void runAction('restart')}
				data-testid="radicale3-restart"
			>
				<RotateCw class="h-4 w-4" />
				{t('app.radicale3.action.restart')}
			</button>
			<button
				type="button"
				class="btn btn-sm btn-outline gap-1"
				disabled={!canControl || !!busy || !status?.running}
				onclick={() => void runAction('reload')}
				data-testid="radicale3-reload"
			>
				<RefreshCw class="h-4 w-4" />
				{t('app.radicale3.action.reload')}
			</button>
			{#if status?.enabled}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('disable')}
					data-testid="radicale3-disable"
				>
					<Power class="h-4 w-4" />
					{t('app.radicale3.action.disable')}
				</button>
			{:else}
				<button
					type="button"
					class="btn btn-sm btn-outline gap-1"
					disabled={!canControl || !!busy}
					onclick={() => void runAction('enable')}
					data-testid="radicale3-enable"
				>
					<Power class="h-4 w-4" />
					{t('app.radicale3.action.enable')}
				</button>
			{/if}
		</div>

		<Tabs
			bind:active={tab}
			tabs={[
				{ id: 'server', label: t('app.radicale3.tab.server') },
				{ id: 'auth', label: t('app.radicale3.tab.auth') },
				{ id: 'storage', label: t('app.radicale3.tab.storage') },
				{ id: 'web', label: t('app.radicale3.tab.web') },
			]}
		>
			{#if tab === 'server'}
				<Section title={t('app.radicale3.server.title')}>
					<div class="space-y-4">
						<div>
							<label class="mb-1 block text-sm font-medium" for="rad3-new-host">
								{t('app.radicale3.server.host')}
							</label>
							<p class="mb-2 text-xs opacity-75">
								{t('app.radicale3.server.hostHelp')}
							</p>
							<div class="mb-2 flex flex-wrap gap-2">
								{#each hosts as entry (entry)}
									<span class="badge badge-outline gap-2 py-3 font-mono text-xs">
										{entry}
										{#if canWriteUci}
											<button
												type="button"
												class="btn btn-ghost btn-xs px-1"
												aria-label={`Remove ${entry}`}
												onclick={() => removeHost(entry)}
											>
												×
											</button>
										{/if}
									</span>
								{/each}
							</div>
							{#if canWriteUci}
								<div class="flex gap-2">
									<input
										id="rad3-new-host"
										type="text"
										class="input input-bordered input-sm w-full max-w-xs font-mono"
										placeholder="127.0.0.1:5232"
										bind:value={newHost}
										data-testid="radicale3-host-input"
									/>
									<button
										type="button"
										class="btn btn-sm btn-outline"
										onclick={addHost}
										data-testid="radicale3-host-add"
									>
										<Plus class="h-4 w-4" />
										{t('app.radicale3.server.hostAdd')}
									</button>
								</div>
								{#if hostError}
									<p class="mt-1 text-xs text-error">{hostError}</p>
								{/if}
							{/if}
						</div>

						{#if status?.capabilities.ssl}
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="toggle toggle-sm"
									checked={sslEnabled}
									disabled={!canWriteUci}
									onchange={(e) =>
										setFlag('server', 'ssl', e.currentTarget.checked)}
									data-testid="radicale3-ssl"
								/>
								<span class="font-medium">{t('app.radicale3.server.ssl')}</span>
							</label>

							{#if sslEnabled}
								<div class="grid gap-4 md:grid-cols-2">
									<div>
										<label
											class="mb-1 block text-sm font-medium"
											for="rad3-cert"
										>
											{t('app.radicale3.server.certificate')}
										</label>
										<input
											id="rad3-cert"
											type="text"
											class="input input-bordered input-sm w-full font-mono"
											value={opt('server', 'certificate')}
											disabled={!canWriteUci}
											placeholder="/etc/radicale3/cert.pem"
											oninput={(e) =>
												setOpt(
													'server',
													'certificate',
													e.currentTarget.value,
												)}
											data-testid="radicale3-certificate"
										/>
									</div>
									<div>
										<label
											class="mb-1 block text-sm font-medium"
											for="rad3-key"
										>
											{t('app.radicale3.server.key')}
										</label>
										<input
											id="rad3-key"
											type="text"
											class="input input-bordered input-sm w-full font-mono"
											value={opt('server', 'key')}
											disabled={!canWriteUci}
											placeholder="/etc/radicale3/key.pem"
											oninput={(e) =>
												setOpt('server', 'key', e.currentTarget.value)}
											data-testid="radicale3-key"
										/>
									</div>
									<div>
										<label class="mb-1 block text-sm font-medium" for="rad3-ca">
											{t('app.radicale3.server.ca')}
										</label>
										<input
											id="rad3-ca"
											type="text"
											class="input input-bordered input-sm w-full font-mono"
											value={opt('server', 'certificate_authority')}
											disabled={!canWriteUci}
											oninput={(e) =>
												setOpt(
													'server',
													'certificate_authority',
													e.currentTarget.value,
												)}
										/>
									</div>
									<div>
										<label
											class="mb-1 block text-sm font-medium"
											for="rad3-protocol"
										>
											{t('app.radicale3.server.protocol')}
										</label>
										<input
											id="rad3-protocol"
											type="text"
											class="input input-bordered input-sm w-full font-mono"
											value={opt('server', 'protocol')}
											disabled={!canWriteUci}
											placeholder="PROTOCOL_TLSv1_2"
											oninput={(e) =>
												setOpt('server', 'protocol', e.currentTarget.value)}
										/>
									</div>
									<div class="md:col-span-2">
										<label
											class="mb-1 block text-sm font-medium"
											for="rad3-ciphers"
										>
											{t('app.radicale3.server.ciphers')}
										</label>
										<input
											id="rad3-ciphers"
											type="text"
											class="input input-bordered input-sm w-full font-mono"
											value={opt('server', 'ciphers')}
											disabled={!canWriteUci}
											oninput={(e) =>
												setOpt('server', 'ciphers', e.currentTarget.value)}
										/>
									</div>
								</div>
							{/if}
						{:else}
							<div class="alert alert-info text-sm">
								<span>{t('app.radicale3.server.noSsl')}</span>
							</div>
						{/if}

						<div class="grid gap-4 md:grid-cols-3">
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-max-conn">
									{t('app.radicale3.server.maxConnections')}
								</label>
								<input
									id="rad3-max-conn"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('server', 'max_connections')}
									disabled={!canWriteUci}
									placeholder="20"
									oninput={(e) =>
										setOpt('server', 'max_connections', e.currentTarget.value)}
									data-testid="radicale3-max-connections"
								/>
								{#if validateUInt(opt('server', 'max_connections'))}
									<p class="mt-1 text-xs text-error">
										{t(validateUInt(opt('server', 'max_connections'))!)}
									</p>
								{/if}
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-max-len">
									{t('app.radicale3.server.maxContentLength')}
								</label>
								<input
									id="rad3-max-len"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('server', 'max_content_length')}
									disabled={!canWriteUci}
									placeholder="100000000"
									oninput={(e) =>
										setOpt(
											'server',
											'max_content_length',
											e.currentTarget.value,
										)}
								/>
								{#if validateUInt(opt('server', 'max_content_length'))}
									<p class="mt-1 text-xs text-error">
										{t(validateUInt(opt('server', 'max_content_length'))!)}
									</p>
								{/if}
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-timeout">
									{t('app.radicale3.server.timeout')}
								</label>
								<input
									id="rad3-timeout"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('server', 'timeout')}
									disabled={!canWriteUci}
									placeholder="30"
									oninput={(e) =>
										setOpt('server', 'timeout', e.currentTarget.value)}
									data-testid="radicale3-timeout"
								/>
								{#if validateUInt(opt('server', 'timeout'))}
									<p class="mt-1 text-xs text-error">
										{t(validateUInt(opt('server', 'timeout'))!)}
									</p>
								{/if}
							</div>
						</div>
					</div>
				</Section>
			{:else if tab === 'auth'}
				<div class="space-y-4">
					<Section title={t('app.radicale3.auth.title')}>
						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-auth-type">
									{t('app.radicale3.auth.type')}
								</label>
								<select
									id="rad3-auth-type"
									class="select select-bordered select-sm w-full"
									value={authType}
									disabled={!canWriteUci}
									onchange={(e) => setOpt('auth', 'type', e.currentTarget.value)}
									data-testid="radicale3-auth-type"
								>
									<option value="">{t('app.radicale3.auth.typeDefault')}</option>
									<option value="htpasswd"
										>{t('app.radicale3.auth.typeHtpasswd')}</option
									>
									<option value="none">{t('app.radicale3.auth.typeNone')}</option>
									<option value="remote_user"
										>{t('app.radicale3.auth.typeRemoteUser')}</option
									>
									<option value="http_x_remote_user"
										>{t('app.radicale3.auth.typeXRemoteUser')}</option
									>
								</select>
							</div>

							{#if authType === '' || authType === 'htpasswd'}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for="rad3-auth-enc"
									>
										{t('app.radicale3.auth.encryption')}
									</label>
									<select
										id="rad3-auth-enc"
										class="select select-bordered select-sm w-full"
										value={authEnc}
										disabled={!canWriteUci}
										onchange={(e) =>
											setOpt(
												'auth',
												'htpasswd_encryption',
												e.currentTarget.value,
											)}
										data-testid="radicale3-auth-encryption"
									>
										<option value="autodetect"
											>{t('app.radicale3.auth.encAutodetect')}</option
										>
										{#each encOptions as item (item.value)}
											<option value={item.value}>{item.label}</option>
										{/each}
									</select>
								</div>
							{/if}

							{#if authType === 'htpasswd'}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for="rad3-htpasswd-file"
									>
										{t('app.radicale3.auth.filename')}
									</label>
									<input
										id="rad3-htpasswd-file"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt('auth', 'htpasswd_filename')}
										disabled={!canWriteUci}
										placeholder="/etc/radicale3/users"
										oninput={(e) =>
											setOpt(
												'auth',
												'htpasswd_filename',
												e.currentTarget.value,
											)}
									/>
								</div>
							{/if}

							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-realm">
									{t('app.radicale3.auth.realm')}
								</label>
								<input
									id="rad3-realm"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('auth', 'realm')}
									disabled={!canWriteUci}
									placeholder="Radicale - Password Required"
									oninput={(e) => setOpt('auth', 'realm', e.currentTarget.value)}
									data-testid="radicale3-realm"
								/>
							</div>

							{#if authType !== 'none'}
								<div>
									<label class="mb-1 block text-sm font-medium" for="rad3-delay">
										{t('app.radicale3.auth.delay')}
									</label>
									<input
										id="rad3-delay"
										type="text"
										class="input input-bordered input-sm w-full"
										value={opt('auth', 'delay')}
										disabled={!canWriteUci}
										placeholder="1"
										oninput={(e) =>
											setOpt('auth', 'delay', e.currentTarget.value)}
									/>
									{#if validateUInt(opt('auth', 'delay'))}
										<p class="mt-1 text-xs text-error">
											{t(validateUInt(opt('auth', 'delay'))!)}
										</p>
									{/if}
								</div>
							{/if}
						</div>
					</Section>

					{#if authType === '' || authType === 'htpasswd'}
						<Section title={t('app.radicale3.users.title')}>
							{#if canWriteUci}
								<div class="mb-3 flex justify-end">
									<button
										type="button"
										class="btn btn-sm btn-primary gap-1"
										onclick={startAddUser}
										data-testid="radicale3-user-add"
									>
										<Plus class="h-4 w-4" />
										{t('app.radicale3.users.add')}
									</button>
								</div>
							{/if}

							{#if editingUser}
								<div
									class="mb-4 rounded-box border border-base-300 bg-base-200/40 p-4"
									data-testid="radicale3-user-form"
								>
									<div class="grid gap-3 md:grid-cols-2">
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for="rad3-user-name"
											>
												{t('app.radicale3.users.username')}
											</label>
											<input
												id="rad3-user-name"
												type="text"
												class="input input-bordered input-sm w-full"
												bind:value={userName}
												data-testid="radicale3-user-name"
											/>
										</div>
										{#if authEnc === 'autodetect' || !authEnc}
											<div>
												<label
													class="mb-1 block text-sm font-medium"
													for="rad3-user-method"
												>
													{t('app.radicale3.users.hashMethod')}
												</label>
												<select
													id="rad3-user-method"
													class="select select-bordered select-sm w-full"
													bind:value={userMethod}
													data-testid="radicale3-user-method"
												>
													{#each encOptions as item (item.value)}
														<option value={item.value}
															>{item.label}</option
														>
													{/each}
												</select>
											</div>
										{/if}
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for="rad3-user-pass"
											>
												{t('app.radicale3.users.password')}
											</label>
											<input
												id="rad3-user-pass"
												type="password"
												class="input input-bordered input-sm w-full"
												bind:value={userPass}
												autocomplete="new-password"
												data-testid="radicale3-user-pass"
											/>
										</div>
										<div>
											<label
												class="mb-1 block text-sm font-medium"
												for="rad3-user-confirm"
											>
												{t('app.radicale3.users.confirm')}
											</label>
											<input
												id="rad3-user-confirm"
												type="password"
												class="input input-bordered input-sm w-full"
												bind:value={userConfirm}
												autocomplete="new-password"
												data-testid="radicale3-user-confirm"
											/>
										</div>
										<div class="md:col-span-2">
											<label
												class="mb-1 block text-sm font-medium"
												for="rad3-user-hash"
											>
												{t('app.radicale3.users.hash')}
											</label>
											<input
												id="rad3-user-hash"
												type="password"
												class="input input-bordered input-sm w-full font-mono"
												bind:value={userHash}
												autocomplete="off"
												data-testid="radicale3-user-hash"
											/>
										</div>
									</div>
									{#if userError}
										<p
											class="mt-2 text-xs text-error"
											data-testid="radicale3-user-error"
										>
											{userError}
										</p>
									{/if}
									<div class="mt-3 flex gap-2">
										<button
											type="button"
											class="btn btn-sm btn-primary"
											disabled={userSaving}
											onclick={() => void saveUser()}
											data-testid="radicale3-user-save"
										>
											{userSaving
												? t('app.radicale3.users.encrypting')
												: t('app.radicale3.users.saveUser')}
										</button>
										<button
											type="button"
											class="btn btn-sm btn-ghost"
											onclick={cancelUser}
										>
											{t('app.radicale3.users.cancel')}
										</button>
									</div>
								</div>
							{/if}

							{#if userSections.length === 0}
								<p class="text-sm opacity-75">{t('app.radicale3.users.empty')}</p>
							{:else}
								<div class="overflow-x-auto">
									<table class="table table-sm">
										<thead>
											<tr>
												<th>{t('app.radicale3.users.username')}</th>
												<th>{t('app.radicale3.users.hash')}</th>
												{#if canWriteUci}
													<th class="text-right"></th>
												{/if}
											</tr>
										</thead>
										<tbody>
											{#each userSections as sec (sec['.name'])}
												<tr
													data-testid={`radicale3-user-row-${sec.name ?? sec['.name']}`}
												>
													<td class="font-mono font-medium"
														>{sec.name ?? ''}</td
													>
													<td>
														{#if sec.password}
															<span
																class="badge badge-success badge-sm"
																>{t(
																	'app.radicale3.users.hashStored',
																)}</span
															>
														{:else}
															<span
																class="badge badge-warning badge-sm"
																>{t(
																	'app.radicale3.users.hashMissing',
																)}</span
															>
														{/if}
													</td>
													{#if canWriteUci}
														<td class="text-right">
															<button
																type="button"
																class="btn btn-ghost btn-xs"
																onclick={() =>
																	startEditUser(sec['.name'])}
															>
																<Pencil class="h-3.5 w-3.5" />
																{t('app.radicale3.users.edit')}
															</button>
															<button
																type="button"
																class="btn btn-ghost btn-xs text-error"
																onclick={() =>
																	deleteUser(sec['.name'])}
															>
																<Trash2 class="h-3.5 w-3.5" />
																{t('app.radicale3.users.delete')}
															</button>
														</td>
													{/if}
												</tr>
											{/each}
										</tbody>
									</table>
								</div>
							{/if}
						</Section>
					{/if}
				</div>
			{:else if tab === 'storage'}
				<div class="space-y-4">
					<Section title={t('app.radicale3.storage.title')}>
						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-folder">
									{t('app.radicale3.storage.folder')}
								</label>
								<input
									id="rad3-folder"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('storage', 'filesystem_folder')}
									disabled={!canWriteUci}
									placeholder="/var/radicale3/data"
									oninput={(e) =>
										setOpt(
											'storage',
											'filesystem_folder',
											e.currentTarget.value,
										)}
									data-testid="radicale3-storage-folder"
								/>
								{#if validatePath(opt('storage', 'filesystem_folder'))}
									<p class="mt-1 text-xs text-error">
										{t(validatePath(opt('storage', 'filesystem_folder'))!)}
									</p>
								{/if}
							</div>
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for="rad3-storage-type"
								>
									{t('app.radicale3.storage.type')}
								</label>
								<select
									id="rad3-storage-type"
									class="select select-bordered select-sm w-full"
									value={opt('storage', 'type')}
									disabled={!canWriteUci}
									onchange={(e) =>
										setOpt('storage', 'type', e.currentTarget.value)}
								>
									<option value=""
										>{t('app.radicale3.storage.typeDefault')}</option
									>
									<option value="multifilesystem"
										>{t('app.radicale3.storage.typeMulti')}</option
									>
									<option value="multifilesystem_nolock"
										>{t('app.radicale3.storage.typeNoLock')}</option
									>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-sync-age">
									{t('app.radicale3.storage.maxSyncAge')}
								</label>
								<input
									id="rad3-sync-age"
									type="text"
									class="input input-bordered input-sm w-full"
									value={opt('storage', 'max_sync_token_age')}
									disabled={!canWriteUci}
									placeholder="2592000"
									oninput={(e) =>
										setOpt(
											'storage',
											'max_sync_token_age',
											e.currentTarget.value,
										)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-hook">
									{t('app.radicale3.storage.hook')}
								</label>
								<input
									id="rad3-hook"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('storage', 'hook')}
									disabled={!canWriteUci}
									oninput={(e) =>
										setOpt('storage', 'hook', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>

					<Section title={t('app.radicale3.rights.title')}>
						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<label
									class="mb-1 block text-sm font-medium"
									for="rad3-rights-type"
								>
									{t('app.radicale3.rights.type')}
								</label>
								<select
									id="rad3-rights-type"
									class="select select-bordered select-sm w-full"
									value={rightsType}
									disabled={!canWriteUci}
									onchange={(e) =>
										setOpt('rights', 'type', e.currentTarget.value)}
									data-testid="radicale3-rights-type"
								>
									<option value="">{t('app.radicale3.rights.typeDefault')}</option
									>
									<option value="owner_only"
										>{t('app.radicale3.rights.typeOwnerOnly')}</option
									>
									<option value="authenticated"
										>{t('app.radicale3.rights.typeAuthenticated')}</option
									>
									<option value="owner_write"
										>{t('app.radicale3.rights.typeOwnerWrite')}</option
									>
									<option value="from_file"
										>{t('app.radicale3.rights.typeFromFile')}</option
									>
									<option value="none"
										>{t('app.radicale3.rights.typeNone')}</option
									>
								</select>
							</div>
							{#if rightsType === 'from_file'}
								<div>
									<label
										class="mb-1 block text-sm font-medium"
										for="rad3-rights-file"
									>
										{t('app.radicale3.rights.file')}
									</label>
									<input
										id="rad3-rights-file"
										type="text"
										class="input input-bordered input-sm w-full font-mono"
										value={opt('rights', 'file')}
										disabled={!canWriteUci}
										oninput={(e) =>
											setOpt('rights', 'file', e.currentTarget.value)}
									/>
								</div>
							{/if}
						</div>
					</Section>
				</div>
			{:else if tab === 'web'}
				<div class="space-y-4">
					<Section title={t('app.radicale3.web.title')}>
						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-web-type">
									{t('app.radicale3.web.type')}
								</label>
								<select
									id="rad3-web-type"
									class="select select-bordered select-sm w-full"
									value={opt('web', 'type')}
									disabled={!canWriteUci}
									onchange={(e) => setOpt('web', 'type', e.currentTarget.value)}
									data-testid="radicale3-web-type"
								>
									<option value="">{t('app.radicale3.web.typeDefault')}</option>
									<option value="internal"
										>{t('app.radicale3.web.typeInternal')}</option
									>
									<option value="none">{t('app.radicale3.web.typeNone')}</option>
								</select>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-cors">
									{t('app.radicale3.web.cors')}
								</label>
								<input
									id="rad3-cors"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('headers', 'cors')}
									disabled={!canWriteUci}
									placeholder="*"
									oninput={(e) =>
										setOpt('headers', 'cors', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-enc-req">
									{t('app.radicale3.web.encRequest')}
								</label>
								<input
									id="rad3-enc-req"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('encoding', 'request')}
									disabled={!canWriteUci}
									placeholder="utf-8"
									oninput={(e) =>
										setOpt('encoding', 'request', e.currentTarget.value)}
								/>
							</div>
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-enc-stock">
									{t('app.radicale3.web.encStock')}
								</label>
								<input
									id="rad3-enc-stock"
									type="text"
									class="input input-bordered input-sm w-full font-mono"
									value={opt('encoding', 'stock')}
									disabled={!canWriteUci}
									placeholder="utf-8"
									oninput={(e) =>
										setOpt('encoding', 'stock', e.currentTarget.value)}
								/>
							</div>
						</div>
					</Section>

					<Section title={t('app.radicale3.logging.title')}>
						<div class="grid gap-4 md:grid-cols-2">
							<div>
								<label class="mb-1 block text-sm font-medium" for="rad3-log-level">
									{t('app.radicale3.logging.level')}
								</label>
								<select
									id="rad3-log-level"
									class="select select-bordered select-sm w-full"
									value={opt('logging', 'level')}
									disabled={!canWriteUci}
									onchange={(e) =>
										setOpt('logging', 'level', e.currentTarget.value)}
									data-testid="radicale3-log-level"
								>
									<option value=""
										>{t('app.radicale3.logging.levelDefault')}</option
									>
									<option value="trace">trace</option>
									<option value="debug">debug</option>
									<option value="info">info</option>
									<option value="notice">notice</option>
									<option value="warning">warning</option>
									<option value="error">error</option>
									<option value="critical">critical</option>
									<option value="alert">alert</option>
								</select>
							</div>
							<div class="flex items-end pb-1">
								<label
									class="inline-flex cursor-pointer items-center gap-2 text-sm"
								>
									<input
										type="checkbox"
										class="toggle toggle-sm"
										checked={optFlag('logging', 'mask_passwords', true)}
										disabled={!canWriteUci}
										onchange={(e) =>
											setFlag(
												'logging',
												'mask_passwords',
												e.currentTarget.checked,
											)}
										data-testid="radicale3-mask-passwords"
									/>
									<span class="font-medium"
										>{t('app.radicale3.logging.maskPasswords')}</span
									>
								</label>
							</div>
						</div>
					</Section>
				</div>
			{/if}
		</Tabs>
	{/if}
</div>
