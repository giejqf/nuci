<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		getNuciContext,
		Modal,
		poll,
		Section,
		Select,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { mosquittoApi, type Action, type Status } from './api';
	import {
		asFlag,
		asList,
		durationOk,
		filenameOk,
		LOG_DESTS,
		pathOk,
		PROTOCOLS,
		START_TYPES,
		TLS_VERSIONS,
		validateBridge,
		validateListener,
		type BridgeDraft,
		type ListenerDraft,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(mosquittoApi(host));
	const writable = $derived(host.uci.canWrite('mosquitto'));
	const canRun = $derived(host.hasAccess('nuci-app-mosquitto', 'write'));

	let st = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state('general');

	// Listener dialog state (local draft: nothing staged until Done).
	let listenerOpen = $state(false);
	let listenerId = $state<string | null>(null);
	let listenerError = $state('');
	let listenerDraft = $state<ListenerDraft>(blankListener());

	// Bridge dialog state (local draft: nothing staged until Done).
	let bridgeOpen = $state(false);
	let bridgeId = $state<string | null>(null);
	let bridgeError = $state('');
	let bridgeTopicsText = $state('');
	let bridgeDraft = $state<BridgeDraft>(blankBridge());

	const working = $derived(busy || uci.busy || !!st?.job.running);
	const loaded = $derived(uci.isLoaded('mosquitto'));
	const owrtSection = $derived(uci.sections('mosquitto', 'owrt')[0]);
	const generalSection = $derived(uci.sections('mosquitto', 'mosquitto')[0]);
	const persistSection = $derived(uci.sections('mosquitto', 'persistence')[0]);
	const listeners = $derived(uci.sections('mosquitto', 'listener'));
	const bridges = $derived(uci.sections('mosquitto', 'bridge'));

	const owrtId = $derived(owrtSection?.['.name'] ?? 'owrt');
	const generalId = $derived(generalSection?.['.name'] ?? 'mosquitto');
	const persistId = $derived(persistSection?.['.name'] ?? 'persistence');

	const useUciEnabled = $derived(asFlag(owrtSection?.use_uci) === '1');
	const persistenceEnabled = $derived(asFlag(persistSection?.persistence) === '1');
	const selectedLogDests = $derived(asList(generalSection?.log_dest));

	const optionalFlagOptions = $derived([
		{ value: '', label: t('mosquitto.opt_default') },
		{ value: '1', label: t('mosquitto.opt_enabled') },
		{ value: '0', label: t('mosquitto.opt_disabled') },
	]);
	const protocolOptions = $derived([
		{ value: '', label: t('mosquitto.opt_default') },
		...PROTOCOLS.map((value) => ({ value, label: t(`mosquitto.proto_${value}`) })),
	]);
	const tlsVersionOptions = $derived([
		{ value: '', label: t('mosquitto.opt_default') },
		...TLS_VERSIONS.map((value) => ({ value, label: value })),
	]);
	const startTypeOptions = $derived([
		{ value: '', label: t('mosquitto.opt_default') },
		...START_TYPES.map((value) => ({ value, label: t(`mosquitto.start_${value}`) })),
	]);
	const bindSuggestions = $derived(
		Array.from(new Set(['127.0.0.1', '::1', '0.0.0.0', '::', ...(st?.addresses ?? [])])),
	);

	function blankListener(): ListenerDraft {
		return {
			bind_address: '',
			port: '',
			protocol: '',
			http_dir: '',
			use_username_as_clientid: '',
			cafile: '',
			capath: '',
			certfile: '',
			keyfile: '',
			tls_version: '',
			require_certificate: '',
			use_identity_as_username: '',
			crlfile: '',
			ciphers: '',
			psk_hint: '',
		};
	}

	function blankBridge(): BridgeDraft {
		return {
			connection: '',
			address: '',
			topics: [],
			cleansession: '',
			notifications: '',
			notification_topic: '',
			notifications_local_only: '',
			remote_clientid: '',
			local_clientid: '',
			keepalive_interval: '',
			start_type: '',
			restart_timeout: '',
			idle_timeout: '',
			threshold: '',
			try_private: '',
			remote_username: '',
			remote_password: '',
			identity: '',
			psk: '',
			tls_version: '',
			cafile: '',
			capath: '',
			certfile: '',
			keyfile: '',
		};
	}

	const str = (v: unknown) => (typeof v === 'string' ? v : '');

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		void host.uci.load('mosquitto').catch((e: unknown) => {
			loadError = String((e as Error).message ?? e);
		});
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	function toggleLogDest(dest: string, checked: boolean) {
		if (!writable) return;
		if (!generalSection) uci.add('mosquitto', 'mosquitto', generalId);
		const current = selectedLogDests.filter((d) => d !== dest);
		if (checked) current.push(dest);
		uci.set('mosquitto', generalId, 'log_dest', current.length ? current : null);
	}

	function openListener(id: string | null) {
		listenerId = id;
		listenerError = '';
		const row = id ? uci.getSection('mosquitto', id) : null;
		listenerDraft = row
			? {
					bind_address: str(row.bind_address),
					port: str(row.port),
					protocol: str(row.protocol),
					http_dir: str(row.http_dir),
					use_username_as_clientid: asFlag(row.use_username_as_clientid),
					cafile: str(row.cafile),
					capath: str(row.capath),
					certfile: str(row.certfile),
					keyfile: str(row.keyfile),
					tls_version: str(row.tls_version),
					require_certificate: asFlag(row.require_certificate),
					use_identity_as_username: asFlag(row.use_identity_as_username),
					crlfile: str(row.crlfile),
					ciphers: str(row.ciphers),
					psk_hint: str(row.psk_hint),
				}
			: blankListener();
		listenerOpen = true;
	}

	function saveListener() {
		if (!writable) return;
		const draft: ListenerDraft = {
			bind_address: listenerDraft.bind_address.trim(),
			port: listenerDraft.port.trim(),
			protocol: listenerDraft.protocol.trim(),
			http_dir: listenerDraft.http_dir.trim(),
			use_username_as_clientid: listenerDraft.use_username_as_clientid,
			cafile: listenerDraft.cafile.trim(),
			capath: listenerDraft.capath.trim(),
			certfile: listenerDraft.certfile.trim(),
			keyfile: listenerDraft.keyfile.trim(),
			tls_version: listenerDraft.tls_version,
			require_certificate: listenerDraft.require_certificate,
			use_identity_as_username: listenerDraft.use_identity_as_username,
			crlfile: listenerDraft.crlfile.trim(),
			ciphers: listenerDraft.ciphers.trim(),
			psk_hint: listenerDraft.psk_hint.trim(),
		};
		const bad = validateListener(draft);
		if (bad) {
			listenerError = t('mosquitto.invalid_field', { field: t(`mosquitto.field_${bad}`) });
			return;
		}
		if (!listenerId && listeners.length >= 32) {
			listenerError = t('mosquitto.limit_reached');
			return;
		}
		const values: Record<string, string | null> = {};
		for (const [k, v] of Object.entries(draft)) values[k] = v || null;
		if (!listenerId) {
			const clean: Record<string, string> = {};
			for (const [k, v] of Object.entries(values)) if (v !== null) clean[k] = v;
			uci.add('mosquitto', 'listener', undefined, clean);
		} else {
			for (const [k, v] of Object.entries(values)) {
				const prev = uci.get('mosquitto', listenerId, k);
				if ((prev ?? null) !== v) uci.set('mosquitto', listenerId, k, v);
			}
		}
		listenerOpen = false;
	}

	function openBridge(id: string | null) {
		bridgeId = id;
		bridgeError = '';
		const row = id ? uci.getSection('mosquitto', id) : null;
		const topics = row ? asList(row.topic) : [];
		bridgeTopicsText = topics.join('\n');
		bridgeDraft = row
			? {
					connection: str(row.connection),
					address: str(row.address),
					topics,
					cleansession: asFlag(row.cleansession),
					notifications: asFlag(row.notifications),
					notification_topic: str(row.notification_topic),
					notifications_local_only: asFlag(row.notifications_local_only),
					remote_clientid: str(row.remote_clientid),
					local_clientid: str(row.local_clientid),
					keepalive_interval: str(row.keepalive_interval),
					start_type: str(row.start_type),
					restart_timeout: str(row.restart_timeout),
					idle_timeout: str(row.idle_timeout),
					threshold: str(row.threshold),
					try_private: asFlag(row.try_private),
					remote_username: str(row.remote_username),
					remote_password: str(row.remote_password),
					identity: str(row.identity),
					psk: str(row.psk),
					tls_version: str(row.tls_version),
					cafile: str(row.cafile),
					capath: str(row.capath),
					certfile: str(row.certfile),
					keyfile: str(row.keyfile),
				}
			: blankBridge();
		bridgeOpen = true;
	}

	function saveBridge() {
		if (!writable) return;
		const topics = bridgeTopicsText
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter(Boolean);
		const draft: BridgeDraft = {
			...bridgeDraft,
			connection: bridgeDraft.connection.trim(),
			address: bridgeDraft.address.trim(),
			topics,
			notification_topic: bridgeDraft.notification_topic.trim(),
			remote_clientid: bridgeDraft.remote_clientid.trim(),
			local_clientid: bridgeDraft.local_clientid.trim(),
			keepalive_interval: bridgeDraft.keepalive_interval.trim(),
			restart_timeout: bridgeDraft.restart_timeout.trim(),
			idle_timeout: bridgeDraft.idle_timeout.trim(),
			threshold: bridgeDraft.threshold.trim(),
			remote_username: bridgeDraft.remote_username.trim(),
			identity: bridgeDraft.identity.trim(),
			psk: bridgeDraft.psk.trim(),
			cafile: bridgeDraft.cafile.trim(),
			capath: bridgeDraft.capath.trim(),
			certfile: bridgeDraft.certfile.trim(),
			keyfile: bridgeDraft.keyfile.trim(),
		};
		const otherNames = bridges
			.filter((b) => b['.name'] !== bridgeId)
			.map((b) => str(b.connection))
			.filter(Boolean);
		const bad = validateBridge(draft, otherNames);
		if (bad) {
			bridgeError =
				bad === 'connection_duplicate'
					? t('mosquitto.duplicate_connection')
					: t('mosquitto.invalid_field', { field: t(`mosquitto.field_${bad}`) });
			return;
		}
		if (!bridgeId && bridges.length >= 32) {
			bridgeError = t('mosquitto.limit_reached');
			return;
		}
		const scalarKeys = [
			'connection',
			'address',
			'cleansession',
			'notifications',
			'notification_topic',
			'notifications_local_only',
			'remote_clientid',
			'local_clientid',
			'keepalive_interval',
			'start_type',
			'restart_timeout',
			'idle_timeout',
			'threshold',
			'try_private',
			'remote_username',
			'remote_password',
			'identity',
			'psk',
			'tls_version',
			'cafile',
			'capath',
			'certfile',
			'keyfile',
		] as const;
		if (!bridgeId) {
			const clean: Record<string, string | string[]> = { topic: draft.topics };
			for (const k of scalarKeys) if (draft[k]) clean[k] = draft[k];
			uci.add('mosquitto', 'bridge', undefined, clean);
		} else {
			const prevTopics = uci.get('mosquitto', bridgeId, 'topic');
			if (JSON.stringify(prevTopics ?? null) !== JSON.stringify(draft.topics))
				uci.set('mosquitto', bridgeId, 'topic', draft.topics);
			for (const k of scalarKeys) {
				const next = draft[k] || null;
				const prev = uci.get('mosquitto', bridgeId, k);
				if ((prev ?? null) !== next) uci.set('mosquitto', bridgeId, k, next);
			}
		}
		bridgeOpen = false;
	}

	const durationValidator = (v: string) => (durationOk(v) ? null : t('mosquitto.err_duration'));
	const filenameValidator = (v: string) => (filenameOk(v) ? null : t('mosquitto.err_filename'));
	const locationValidator = (v: string) => (pathOk(v, true) ? null : t('mosquitto.err_location'));

	function bridgeSecuritySummary(row: Record<string, unknown>): string {
		const tags: string[] = [];
		if (row.cafile || row.capath || row.certfile || row.tls_version) tags.push('TLS');
		if (row.remote_username || row.remote_password) tags.push(t('mosquitto.auth_password'));
		if (row.identity || row.psk) tags.push('PSK');
		return tags.length ? tags.join(', ') : t('mosquitto.auth_none');
	}
</script>

<Section title={t('mosquitto.nav')} description={t('mosquitto.help')}>
	{#if loadError}<p role="alert" class="text-error">{loadError}</p>{/if}
	{#if error}<p role="alert" class="text-error">{error}</p>{/if}
	{#if !writable}<p>{t('mosquitto.read_only')}</p>{/if}
	{#if st}
		<div class="flex flex-wrap items-center gap-2" data-testid="mosquitto-ready">
			<span
				class="badge {st.running ? 'badge-success' : 'badge-ghost'}"
				data-testid="mosquitto-running"
				>{st.running ? t('mosquitto.running') : t('mosquitto.stopped')}</span
			>
			<span class="badge badge-ghost" data-testid="mosquitto-boot"
				>{st.boot ? t('mosquitto.boot_on') : t('mosquitto.boot_off')}</span
			>
			<span class="badge badge-outline" data-testid="mosquitto-mode"
				>{st.config_mode === 'uci'
					? t('mosquitto.mode_uci')
					: t('mosquitto.mode_stock')}</span
			>
		</div>
		<p class="text-base-content/75 mt-2 text-sm">
			{t('mosquitto.active_config', { file: st.config_file })}
		</p>
		{#if st.foreign}
			<p role="alert" class="text-error mt-2 text-sm">{t('mosquitto.foreign_conflict')}</p>
		{/if}
		{#if st.native_running}
			<p role="alert" class="text-error mt-2 text-sm">{t('mosquitto.native_conflict')}</p>
		{/if}
		{#if canRun}
			<div class="mt-3 flex flex-wrap gap-2">
				{#each ['start', 'stop', 'restart', 'enable', 'disable'] as action (action)}
					<button
						type="button"
						class="btn btn-sm"
						disabled={working ||
							(['start', 'restart'].includes(action) &&
								(st.issues.length > 0 || st.foreign || st.native_running))}
						onclick={() => run(action as Action)}
						data-testid="mosquitto-{action}">{t(`mosquitto.${action}`)}</button
					>
				{/each}
			</div>
		{/if}
		{#if st.job.rc != null && st.job.rc !== 0}
			<p role="alert" class="text-error mt-2 text-sm">
				{t('mosquitto.job_failed', { code: st.job.rc })}
			</p>
		{/if}
		{#each st.issues as issue, i (i)}
			<p role="alert" class="text-error mt-1 text-sm">
				{t('mosquitto.config_issue', {
					section: issue.id || 'mosquitto',
					field: issue.field || issue.code,
				})}
			</p>
		{/each}
	{:else if !error}
		<span class="loading loading-spinner" role="status" aria-label={t('mosquitto.loading')}
		></span>
	{/if}
</Section>

{#if loaded}
	<Section title={t('mosquitto.source_title')} description={t('mosquitto.source_help')}>
		<Toggle
			label={t('mosquitto.use_uci')}
			description={t('mosquitto.use_uci_help')}
			uci="mosquitto.{owrtId}.use_uci"
			testid="mosquitto-use-uci"
		/>
		<p class="text-base-content/75 mt-2 text-sm">{t('mosquitto.privacy_note')}</p>
		{#if !useUciEnabled}
			<p class="text-base-content/75 mt-1 text-sm" data-testid="mosquitto-stock-notice">
				{t('mosquitto.stock_active_notice')}
			</p>
		{/if}
	</Section>

	<Tabs
		bind:active={tab}
		tabs={[
			{ id: 'general', label: t('mosquitto.tab_general') },
			{ id: 'persistence', label: t('mosquitto.tab_persistence') },
			{ id: 'listeners', label: t('mosquitto.tab_listeners') },
			{ id: 'bridges', label: t('mosquitto.tab_bridges') },
		]}
	>
		{#if tab === 'general'}
			<Section title={t('mosquitto.tab_general')}>
				<fieldset class="mb-4">
					<legend class="label-text mb-1 font-medium"
						>{t('mosquitto.field_log_dest')}</legend
					>
					<p class="text-base-content/70 mb-2 text-xs">{t('mosquitto.log_dest_help')}</p>
					<div class="flex flex-wrap gap-4">
						{#each LOG_DESTS as dest (dest)}
							<label class="inline-flex cursor-pointer items-center gap-2 text-sm">
								<input
									type="checkbox"
									class="checkbox checkbox-sm"
									checked={selectedLogDests.includes(dest)}
									disabled={!writable}
									onchange={(e) => toggleLogDest(dest, e.currentTarget.checked)}
									data-testid="mosquitto-log-{dest}"
								/>
								<span>{t(`mosquitto.log_${dest}`)}</span>
							</label>
						{/each}
					</div>
				</fieldset>
				<Select
					label={t('mosquitto.field_no_remote_access')}
					description={t('mosquitto.no_remote_access_help')}
					uci="mosquitto.{generalId}.no_remote_access"
					options={optionalFlagOptions}
					testid="mosquitto-no-remote"
				/>
				<Select
					label={t('mosquitto.field_allow_anonymous')}
					description={t('mosquitto.allow_anonymous_help')}
					uci="mosquitto.{generalId}.allow_anonymous"
					options={optionalFlagOptions}
					testid="mosquitto-allow-anon"
				/>
				<TextField
					label={t('mosquitto.field_sys_interval')}
					description={t('mosquitto.sys_interval_help')}
					uci="mosquitto.{generalId}.sys_interval"
					validate={validators.integer(0, 2147483647)}
					placeholder="10"
					testid="mosquitto-sys-interval"
				/>
				<TextField
					label={t('mosquitto.field_max_inflight_messages')}
					description={t('mosquitto.max_inflight_help')}
					uci="mosquitto.{generalId}.max_inflight_messages"
					validate={validators.integer(0, 2147483647)}
					placeholder="20"
				/>
				<TextField
					label={t('mosquitto.field_max_queued_messages')}
					description={t('mosquitto.max_queued_help')}
					uci="mosquitto.{generalId}.max_queued_messages"
					validate={validators.integer(0, 2147483647)}
					placeholder="100"
				/>
				<TextField
					label={t('mosquitto.field_max_queued_bytes')}
					description={t('mosquitto.max_queued_bytes_help')}
					uci="mosquitto.{generalId}.max_queued_bytes"
					validate={validators.integer(0, 2147483647)}
					placeholder="0"
				/>
			</Section>
		{:else if tab === 'persistence'}
			<Section title={t('mosquitto.tab_persistence')}>
				<Toggle
					label={t('mosquitto.field_persistence')}
					description={t('mosquitto.persistence_help')}
					uci="mosquitto.{persistId}.persistence"
					testid="mosquitto-persistence"
				/>
				{#if persistenceEnabled}
					<TextField
						label={t('mosquitto.field_client_expiration')}
						description={t('mosquitto.client_expiration_help')}
						uci="mosquitto.{persistId}.client_expiration"
						validate={durationValidator}
						placeholder="3d"
						testid="mosquitto-client-expiration"
					/>
					<Select
						label={t('mosquitto.field_autosave_on_changes')}
						description={t('mosquitto.autosave_on_changes_help')}
						uci="mosquitto.{persistId}.autosave_on_changes"
						options={optionalFlagOptions}
					/>
					<TextField
						label={t('mosquitto.field_autosave_interval')}
						description={t('mosquitto.autosave_interval_help')}
						uci="mosquitto.{persistId}.autosave_interval"
						validate={validators.integer(0, 2147483647)}
						placeholder="1800"
					/>
					<TextField
						label={t('mosquitto.field_file')}
						uci="mosquitto.{persistId}.file"
						validate={filenameValidator}
						placeholder="mosquitto.db"
						testid="mosquitto-persist-file"
					/>
					<TextField
						label={t('mosquitto.field_location')}
						description={t('mosquitto.location_help')}
						uci="mosquitto.{persistId}.location"
						validate={locationValidator}
						placeholder="/tmp/mosquitto/"
						testid="mosquitto-persist-location"
					/>
				{/if}
			</Section>
		{:else if tab === 'listeners'}
			<Section
				title={t('mosquitto.tab_listeners')}
				description={t('mosquitto.listeners_help')}
			>
				{#if writable}
					<div class="mb-3">
						<button
							type="button"
							class="btn btn-primary btn-sm"
							onclick={() => openListener(null)}
							data-testid="mosquitto-add-listener"
							>{t('mosquitto.add_listener')}</button
						>
					</div>
				{/if}
				{#if listeners.length === 0}
					<p class="text-base-content/70 text-sm">{t('mosquitto.no_listeners')}</p>
				{:else}
					<div class="overflow-x-auto">
						<table
							class="table table-sm nuci-stack"
							data-testid="mosquitto-listeners-table"
						>
							<thead>
								<tr>
									<th>{t('mosquitto.field_bind_address')}</th>
									<th>{t('mosquitto.field_port')}</th>
									<th>{t('mosquitto.field_protocol')}</th>
									<th>{t('mosquitto.col_tls')}</th>
									<th>{t('mosquitto.col_actions')}</th>
								</tr>
							</thead>
							<tbody>
								{#each listeners as row (row['.name'])}
									<tr>
										<td data-label={t('mosquitto.field_bind_address')}
											>{row.bind_address || '*'}</td
										>
										<td data-label={t('mosquitto.field_port')}
											>{row.port || '—'}</td
										>
										<td data-label={t('mosquitto.field_protocol')}
											>{row.protocol
												? t(`mosquitto.proto_${row.protocol}`)
												: t('mosquitto.opt_default')}</td
										>
										<td data-label={t('mosquitto.col_tls')}
											>{row.certfile || row.cafile || row.psk_hint
												? t('mosquitto.tls_configured')
												: t('mosquitto.tls_none')}</td
										>
										<td data-label={t('mosquitto.col_actions')}>
											<div class="flex gap-2">
												<button
													type="button"
													class="btn btn-ghost btn-xs"
													onclick={() => openListener(row['.name'])}
													data-testid="mosquitto-edit-listener-{row[
														'.name'
													]}"
													>{writable
														? t('mosquitto.edit')
														: t('mosquitto.view')}</button
												>
												{#if writable}
													<button
														type="button"
														class="btn btn-ghost btn-xs text-error"
														onclick={() =>
															uci.remove('mosquitto', row['.name'])}
														data-testid="mosquitto-del-listener-{row[
															'.name'
														]}">{t('mosquitto.delete')}</button
													>
												{/if}
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</Section>
		{:else if tab === 'bridges'}
			<Section title={t('mosquitto.tab_bridges')} description={t('mosquitto.bridges_help')}>
				{#if writable}
					<div class="mb-3">
						<button
							type="button"
							class="btn btn-primary btn-sm"
							onclick={() => openBridge(null)}
							data-testid="mosquitto-add-bridge">{t('mosquitto.add_bridge')}</button
						>
					</div>
				{/if}
				{#if bridges.length === 0}
					<p class="text-base-content/70 text-sm">{t('mosquitto.no_bridges')}</p>
				{:else}
					<div class="overflow-x-auto">
						<table
							class="table table-sm nuci-stack"
							data-testid="mosquitto-bridges-table"
						>
							<thead>
								<tr>
									<th>{t('mosquitto.field_connection')}</th>
									<th>{t('mosquitto.field_address')}</th>
									<th>{t('mosquitto.field_topic')}</th>
									<th>{t('mosquitto.col_security')}</th>
									<th>{t('mosquitto.col_actions')}</th>
								</tr>
							</thead>
							<tbody>
								{#each bridges as row (row['.name'])}
									<tr>
										<td data-label={t('mosquitto.field_connection')}
											>{row.connection || '—'}</td
										>
										<td data-label={t('mosquitto.field_address')}
											>{row.address || '—'}</td
										>
										<td data-label={t('mosquitto.field_topic')}
											>{asList(row.topic).length}</td
										>
										<td data-label={t('mosquitto.col_security')}
											>{bridgeSecuritySummary(row)}</td
										>
										<td data-label={t('mosquitto.col_actions')}>
											<div class="flex gap-2">
												<button
													type="button"
													class="btn btn-ghost btn-xs"
													onclick={() => openBridge(row['.name'])}
													data-testid="mosquitto-edit-bridge-{row[
														'.name'
													]}"
													>{writable
														? t('mosquitto.edit')
														: t('mosquitto.view')}</button
												>
												{#if writable}
													<button
														type="button"
														class="btn btn-ghost btn-xs text-error"
														onclick={() =>
															uci.remove('mosquitto', row['.name'])}
														data-testid="mosquitto-del-bridge-{row[
															'.name'
														]}">{t('mosquitto.delete')}</button
													>
												{/if}
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</Section>
		{/if}
	</Tabs>
{/if}

<Modal
	open={listenerOpen}
	title={listenerId ? t('mosquitto.edit_listener') : t('mosquitto.add_listener')}
	onclose={() => (listenerOpen = false)}
>
	{#if listenerError}<p role="alert" class="text-error mb-2 text-sm">{listenerError}</p>{/if}
	<div class="space-y-3">
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_port')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.port}
				disabled={!writable}
				placeholder="1884"
				data-testid="mosquitto-listener-port"
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_bind_address')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				list="mosquitto-bind-addresses"
				bind:value={listenerDraft.bind_address}
				disabled={!writable}
				placeholder="127.0.0.1"
				data-testid="mosquitto-listener-bind"
			/>
			<datalist id="mosquitto-bind-addresses">
				{#each bindSuggestions as addr (addr)}
					<option value={addr}></option>
				{/each}
			</datalist>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_protocol')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={listenerDraft.protocol}
				disabled={!writable}
				data-testid="mosquitto-listener-protocol"
			>
				{#each protocolOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_http_dir')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.http_dir}
				disabled={!writable}
				placeholder="/www/mqtt"
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium"
				>{t('mosquitto.field_use_username_as_clientid')}</span
			>
			<select
				class="select select-bordered w-full"
				bind:value={listenerDraft.use_username_as_clientid}
				disabled={!writable}
			>
				{#each optionalFlagOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_tls_version')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={listenerDraft.tls_version}
				disabled={!writable}
			>
				{#each tlsVersionOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_cafile')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.cafile}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_capath')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.capath}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_certfile')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.certfile}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_keyfile')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.keyfile}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_require_certificate')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={listenerDraft.require_certificate}
				disabled={!writable}
			>
				{#each optionalFlagOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium"
				>{t('mosquitto.field_use_identity_as_username')}</span
			>
			<select
				class="select select-bordered w-full"
				bind:value={listenerDraft.use_identity_as_username}
				disabled={!writable}
			>
				{#each optionalFlagOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_crlfile')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.crlfile}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_ciphers')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.ciphers}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_psk_hint')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={listenerDraft.psk_hint}
				disabled={!writable}
			/>
		</label>
	</div>
	{#snippet actions()}
		<button
			type="button"
			class="btn"
			onclick={() => (listenerOpen = false)}
			data-testid="mosquitto-listener-cancel">{t('mosquitto.cancel')}</button
		>
		{#if writable}
			<button
				type="button"
				class="btn btn-primary"
				onclick={saveListener}
				data-testid="mosquitto-listener-done">{t('mosquitto.done')}</button
			>
		{/if}
	{/snippet}
</Modal>

<Modal
	open={bridgeOpen}
	title={bridgeId ? t('mosquitto.edit_bridge') : t('mosquitto.add_bridge')}
	onclose={() => (bridgeOpen = false)}
>
	{#if bridgeError}<p role="alert" class="text-error mb-2 text-sm">{bridgeError}</p>{/if}
	<div class="space-y-3">
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_connection')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.connection}
				disabled={!writable}
				placeholder="uplink"
				data-testid="mosquitto-bridge-connection"
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_address')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.address}
				disabled={!writable}
				placeholder="127.0.0.1:1884"
				data-testid="mosquitto-bridge-address"
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_topic')}</span>
			<textarea
				class="textarea textarea-bordered w-full font-mono text-sm"
				rows="3"
				bind:value={bridgeTopicsText}
				disabled={!writable}
				placeholder="power/# out 2"
				data-testid="mosquitto-bridge-topics"></textarea>
			<span class="label-text-alt text-base-content/70">{t('mosquitto.topic_help')}</span>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_start_type')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={bridgeDraft.start_type}
				disabled={!writable}
			>
				{#each startTypeOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_cleansession')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={bridgeDraft.cleansession}
				disabled={!writable}
			>
				{#each optionalFlagOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_notifications')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={bridgeDraft.notifications}
				disabled={!writable}
			>
				{#each optionalFlagOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_notification_topic')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.notification_topic}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium"
				>{t('mosquitto.field_notifications_local_only')}</span
			>
			<select
				class="select select-bordered w-full"
				bind:value={bridgeDraft.notifications_local_only}
				disabled={!writable}
			>
				{#each optionalFlagOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_remote_clientid')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.remote_clientid}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_local_clientid')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.local_clientid}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_keepalive_interval')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.keepalive_interval}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_restart_timeout')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.restart_timeout}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_idle_timeout')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.idle_timeout}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_threshold')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.threshold}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_try_private')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={bridgeDraft.try_private}
				disabled={!writable}
			>
				{#each optionalFlagOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_remote_username')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.remote_username}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_remote_password')}</span>
			<input
				type="password"
				autocomplete="new-password"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.remote_password}
				disabled={!writable}
				data-testid="mosquitto-bridge-password"
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_identity')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.identity}
				disabled={!writable}
				data-testid="mosquitto-bridge-identity"
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_psk')}</span>
			<input
				type="password"
				autocomplete="new-password"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.psk}
				disabled={!writable}
				data-testid="mosquitto-bridge-psk"
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_tls_version')}</span>
			<select
				class="select select-bordered w-full"
				bind:value={bridgeDraft.tls_version}
				disabled={!writable}
			>
				{#each tlsVersionOptions as opt (opt.value)}
					<option value={opt.value}>{opt.label}</option>
				{/each}
			</select>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_cafile')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.cafile}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_capath')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.capath}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_certfile')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.certfile}
				disabled={!writable}
			/>
		</label>
		<label class="form-control w-full">
			<span class="label-text font-medium">{t('mosquitto.field_keyfile')}</span>
			<input
				type="text"
				class="input input-bordered w-full"
				bind:value={bridgeDraft.keyfile}
				disabled={!writable}
			/>
		</label>
	</div>
	{#snippet actions()}
		<button
			type="button"
			class="btn"
			onclick={() => (bridgeOpen = false)}
			data-testid="mosquitto-bridge-cancel">{t('mosquitto.cancel')}</button
		>
		{#if writable}
			<button
				type="button"
				class="btn btn-primary"
				onclick={saveBridge}
				data-testid="mosquitto-bridge-done">{t('mosquitto.done')}</button
			>
		{/if}
	{/snippet}
</Modal>
