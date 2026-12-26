<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Tor: the daemon, onion services (uci tor-hs) and configuration files (uci tor). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		Button,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		ServiceControls,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { torApi, type TorCustomFile, type TorStatus } from './api';
	import {
		CUSTOM_FILE,
		customText,
		describePorts,
		path,
		portMapping,
		serviceName,
		target,
	} from './tor';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(torApi(host));

	let status = $state<TorStatus | null>(null);
	let custom = $state<TorCustomFile | null>(null);
	let draft = $state('');
	let error = $state('');
	let busy = $state(false);
	let saving = $state(false);

	const writable = $derived(host.uci.canWrite('tor') && host.uci.canWrite('tor-hs'));
	const canControl = $derived(host.hasAccess('nuci-app-tor', 'write'));
	const { all, required } = validators;

	const get = (id: string, option: string) => String(uci.get('tor-hs', id, option) ?? '');
	const address = (id: string) =>
		status?.onion_services.find((s) => s.name === get(id, 'Name'))?.hostname ?? '';
	const otherNames = (id: string) =>
		uci
			.sections('tor-hs', 'hidden-service')
			.filter((s) => s['.name'] !== id)
			.map((s) => String(s.Name ?? ''));

	const included = $derived(asList(uci.get('tor', 'conf', 'tail_include')));

	function include(on: boolean) {
		const files = included.filter((f) => f !== CUSTOM_FILE);
		if (on) files.push(CUSTOM_FILE);
		uci.set('tor', 'conf', 'tail_include', files.length ? files : null);
	}

	const message = (e: unknown) => String((e as Error).message ?? e);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	async function loadCustom() {
		try {
			custom = await api.getCustom();
			draft = custom.content;
		} catch (e) {
			toasts.error(message(e));
		}
	}

	onMount(() => {
		Promise.all([host.uci.load('tor'), host.uci.load('tor-hs')]).catch(
			(e) => (error = message(e)),
		);
		void loadCustom();
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}

	async function save() {
		saving = true;
		try {
			await api.writeCustom(draft);
			await loadCustom();
			await refresh();
			toasts.success(t('app.tor.custom_saved'));
		} catch (e) {
			toasts.error(message(e));
		} finally {
			saving = false;
		}
	}
	/** procd starts Tor again by itself: a start that failed before no longer matters. */
	const recovered = $derived(!!status?.running && /(re)?start$/.test(status.job.command ?? ''));
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.tor.help')}>
	{#if status}
		<ServiceControls
			testid="tor"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || uci.busy || status.job.running}
			rc={status.errors.length || recovered ? null : status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('app.tor.pid', { pid: status.pid })}</Badge>{/if}
			{/snippet}
		</ServiceControls>
		{#if status.errors.length}
			<Alert kind="error" testid="tor-errors">
				{t('app.tor.refused')}
				{#each status.errors as line, i (i)}
					<span class="block font-mono text-xs wrap-anywhere">{line}</span>
				{/each}
			</Alert>
		{:else if status.exit_code && !status.job.running}
			<Alert kind="error" testid="tor-ended">
				{t('app.tor.ended', { code: status.exit_code })}
			</Alert>
		{/if}
		{#if status.restart_needed && !status.job.running}
			<Alert kind="warning" testid="tor-pending">
				{t('app.tor.pending')}
				{#snippet actions()}
					{#if canControl}
						<Button
							size="xs"
							disabled={busy || uci.busy}
							onclick={() => run('restart')}
							testid="tor-pending-restart">{t('app.tor.restart_now')}</Button
						>
					{/if}
				{/snippet}
			</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('tor') && uci.isLoaded('tor-hs')}
	<Section title={t('app.tor.onions')} description={t('app.tor.onions_help')}>
		<SectionList
			config="tor-hs"
			type="hidden-service"
			testid="tor-onions"
			defaults={{ Enabled: '1', IPv4: '127.0.0.1' }}
			columns={[
				{ option: 'Name', label: t('app.tor.name') },
				{ option: 'address', label: t('app.tor.address'), mono: true },
				{
					option: 'PublicLocalPort',
					label: t('app.tor.forwards'),
					mono: true,
					format: (v, id) => describePorts(asList(v), get(id, 'IPv4')) || '—',
				},
				{ option: 'Enabled', label: t('app.tor.enabled') },
			]}
			addLabel={t('app.tor.add_onion')}
			editTitle={t('app.tor.onion')}
			empty={t('app.tor.no_onions')}
		>
			{#snippet cell(column, id)}
				{#if column.option === 'address'}
					<span
						class={address(id) ? 'font-mono wrap-anywhere' : 'text-base-content/70'}
						data-testid="tor-address-{get(id, 'Name')}"
						>{address(id) || t('app.tor.no_address')}</span
					>
				{:else if column.option === 'Enabled'}
					<Badge kind={get(id, 'Enabled') === '1' ? 'success' : 'neutral'}
						>{t(get(id, 'Enabled') === '1' ? 'app.tor.on' : 'app.tor.off')}</Badge
					>
				{:else if column.option === 'PublicLocalPort'}
					<span class="font-mono"
						>{describePorts(
							asList(uci.get('tor-hs', id, 'PublicLocalPort')),
							get(id, 'IPv4'),
						) || '—'}</span
					>
				{:else}
					<div>
						{get(id, 'Name') || '—'}
						{#if get(id, 'Description')}
							<div class="text-base-content/70 text-xs">{get(id, 'Description')}</div>
						{/if}
					</div>
				{/if}
			{/snippet}
			{#snippet editor(id)}
				<Fields>
					<TextField
						label={t('app.tor.name')}
						uci="tor-hs.{id}.Name"
						description={t('app.tor.name_help')}
						placeholder="website"
						validate={all(required, serviceName(otherNames(id)))}
						testid="tor-onion-name"
					/>
					<TextField
						label={t('app.tor.description')}
						uci="tor-hs.{id}.Description"
						testid="tor-onion-description"
					/>
					<TextField
						label={t('app.tor.target')}
						uci="tor-hs.{id}.IPv4"
						placeholder="127.0.0.1"
						description={t('app.tor.target_help')}
						validate={target}
						testid="tor-onion-target"
					/>
					<TextField
						label={t('app.tor.hook')}
						uci="tor-hs.{id}.HookScript"
						placeholder="/etc/tor/hook.sh"
						description={t('app.tor.hook_help')}
						validate={path}
						testid="tor-onion-hook"
					/>
					<DynamicList
						label={t('app.tor.ports')}
						uci="tor-hs.{id}.PublicLocalPort"
						placeholder="80"
						description={t('app.tor.ports_help')}
						validate={portMapping}
						testid="tor-onion-ports"
					/>
					<Toggle
						label={t('app.tor.enabled')}
						uci="tor-hs.{id}.Enabled"
						testid="tor-onion-enabled"
					/>
				</Fields>
			{/snippet}
		</SectionList>
	</Section>

	<Section title={t('app.tor.custom')} description={t('app.tor.custom_help')}>
		<Toggle
			label={t('app.tor.use_custom')}
			checked={included.includes(CUSTOM_FILE)}
			readonly={!writable}
			onchange={include}
			testid="tor-use-custom"
		/>
		{#if custom?.too_large}
			<Alert kind="warning" testid="tor-custom-large">{t('app.tor.custom_large')}</Alert>
		{:else if custom}
			<TextArea
				label={CUSTOM_FILE}
				bind:value={draft}
				rows={10}
				readonly={!canControl}
				placeholder="SocksPort 192.168.1.1:9050"
				validate={customText}
				testid="tor-custom"
			/>
			{#if canControl}
				<div class="flex justify-end">
					<Button
						kind="primary"
						busy={saving}
						disabled={draft === custom.content || customText(draft) !== null}
						onclick={save}
						testid="tor-custom-save">{t('app.tor.save_custom')}</Button
					>
				</div>
			{/if}
		{:else}
			<Loading />
		{/if}
	</Section>

	<Section title={t('app.tor.files')} description={t('app.tor.files_help')}>
		<Fields>
			<DynamicList
				label={t('app.tor.head')}
				uci="tor.conf.head_include"
				placeholder="/etc/tor/torrc.d"
				validate={path}
				testid="tor-head"
			/>
			<DynamicList
				label={t('app.tor.tail')}
				uci="tor.conf.tail_include"
				placeholder="/etc/tor/torrc.d"
				description={t('app.tor.tail_help')}
				validate={path}
				testid="tor-tail"
			/>
			<TextField
				label={t('app.tor.main')}
				uci="tor.conf.default"
				placeholder="/etc/tor/torrc"
				validate={path}
				testid="tor-main"
			/>
			<TextField
				label={t('app.tor.generated')}
				uci="tor.conf.generated"
				placeholder="/tmp/torrc"
				validate={path}
				testid="tor-generated"
			/>
		</Fields>
	</Section>
{/if}
