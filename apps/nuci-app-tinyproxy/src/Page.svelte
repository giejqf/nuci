<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Tinyproxy: service, statistics and settings (uci tinyproxy). -->
<script lang="ts">
	import { KeyRound, Plus, Trash2 } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		DynamicList,
		Fields,
		Form,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		Stat,
		Tabs,
		TextField,
		toasts,
		Toggle,
		validators,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { tinyproxyApi, type TinyproxyStatus } from './api';
	import {
		destination,
		filePath,
		headerName,
		LOG_LEVELS,
		loginUser,
		plainWord,
		statKey,
		upstreamProxy,
	} from './tinyproxy';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(tinyproxyApi(host));

	let status = $state<TinyproxyStatus | null>(null);
	let busy = $state(false);
	let error = $state('');
	let tab = $state('server');

	const writable = $derived(host.uci.canWrite('tinyproxy'));
	const main = $derived(uci.sections('tinyproxy', 'tinyproxy')[0]?.['.name']);
	const on = $derived(!!main && uci.getBase('tinyproxy', main, 'enabled') === '1');
	const user = $derived(main ? loginUser(uci.get('tinyproxy', main, 'BasicAuth')) : '');
	const number = $derived(new Intl.NumberFormat(host.locale));

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('tinyproxy').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 5000);
	});

	async function run(action: ServiceAction) {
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

	// Name and password are one option, so they are staged together.
	let loginOpen = $state(false);
	let loginName = $state('');
	let loginPassword = $state('');
	let loginForm = $state<{ reveal(): boolean }>();

	function openLogin() {
		loginName = user;
		loginPassword = '';
		loginOpen = true;
	}

	function setLogin() {
		if (!main || !loginForm?.reveal()) return;
		uci.set('tinyproxy', main, 'BasicAuth', `${loginName} ${loginPassword}`);
		loginOpen = false;
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.tinyproxy.subtitle')}>
	{#if status}
		<ServiceControls
			testid="tinyproxy"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-tinyproxy', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.pid}<Badge mono>{t('app.tinyproxy.pid', { pid: status.pid })}</Badge
					>{/if}
			{/snippet}
		</ServiceControls>
		{#if status.stats.length}
			<dl class="max-w-md" data-testid="tinyproxy-stats">
				{#each status.stats as row (row.label)}
					{@const key = statKey(row.label)}
					<Stat
						label={key ? t(key) : row.label}
						value={/^[0-9]+$/.test(row.value) ? number.format(+row.value) : row.value}
					/>
				{/each}
			</dl>
		{:else if status.running && !status.job.running}
			<Alert testid="tinyproxy-no-stats">{t('app.tinyproxy.stats.none')}</Alert>
		{:else if main && !on && !status.running}
			<Alert testid="tinyproxy-off">{t('app.tinyproxy.disabled_hint')}</Alert>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('tinyproxy')}
	{#if main}
		<Tabs
			bind:active={tab}
			tabs={[
				{ id: 'server', label: t('app.tinyproxy.tab.server') },
				{ id: 'access', label: t('app.tinyproxy.tab.access') },
				{ id: 'upstream', label: t('app.tinyproxy.tab.upstream') },
			]}
		>
			{#snippet children(id)}
				{#if id === 'server'}{@render server(`tinyproxy.${main}`)}
				{:else if id === 'access'}{@render access(`tinyproxy.${main}`)}
				{:else}{@render upstream()}{/if}
			{/snippet}
		</Tabs>
	{:else}
		<Alert>
			{t('app.tinyproxy.no_section')}
			{#snippet actions()}
				{#if writable}
					<Button
						icon={Plus}
						onclick={() =>
							uci.add('tinyproxy', 'tinyproxy', undefined, {
								enabled: '0',
								User: 'nobody',
								Group: 'nogroup',
								Port: '8888',
								Allow: ['127.0.0.1'],
								ConnectPort: ['443', '563'],
							})}>{t('app.tinyproxy.create')}</Button
					>
				{/if}
			{/snippet}
		</Alert>
	{/if}
{/if}

{#snippet server(at: string)}
	<Section title={t('app.tinyproxy.server')}>
		<Fields>
			<Toggle
				label={t('app.tinyproxy.enabled')}
				uci="{at}.enabled"
				testid="tinyproxy-enabled"
			/>
			<TextField
				label={t('app.tinyproxy.port')}
				uci="{at}.Port"
				validate={validators.port}
				placeholder="8888"
				testid="tinyproxy-port"
			/>
			<TextField
				label={t('app.tinyproxy.listen')}
				uci="{at}.Listen"
				description={t('app.tinyproxy.listen_hint')}
				validate={validators.ipaddr}
				placeholder="192.168.1.1"
				testid="tinyproxy-listen"
			/>
			<TextField
				label={t('app.tinyproxy.bind')}
				uci="{at}.Bind"
				description={t('app.tinyproxy.bind_hint')}
				validate={validators.ipaddr}
			/>
			<TextField
				label={t('app.tinyproxy.max_clients')}
				uci="{at}.MaxClients"
				validate={validators.integer(1, 65535)}
				placeholder="100"
			/>
			<TextField
				label={t('app.tinyproxy.timeout')}
				uci="{at}.Timeout"
				validate={validators.integer(0, 86400)}
				placeholder="600"
			/>
			<TextField
				label={t('app.tinyproxy.user')}
				uci="{at}.User"
				validate={plainWord}
				placeholder="nobody"
			/>
			<TextField
				label={t('app.tinyproxy.group')}
				uci="{at}.Group"
				validate={plainWord}
				placeholder="nogroup"
			/>
		</Fields>
	</Section>
	<Section title={t('app.tinyproxy.logging')}>
		<Fields>
			<Select
				label={t('app.tinyproxy.log_level')}
				uci="{at}.LogLevel"
				options={LOG_LEVELS.map((v) => ({ value: v, label: v }))}
				placeholder="Info"
			/>
			<Toggle
				label={t('app.tinyproxy.syslog')}
				uci="{at}.Syslog"
				description={t('app.tinyproxy.syslog_hint')}
			/>
			<TextField
				label={t('app.tinyproxy.log_file')}
				uci="{at}.LogFile"
				validate={filePath}
				placeholder="/var/log/tinyproxy.log"
			/>
			<TextField
				label={t('app.tinyproxy.stat_host')}
				uci="{at}.StatHost"
				description={t('app.tinyproxy.stat_host_hint')}
				validate={plainWord}
				placeholder="127.0.0.1"
			/>
			<TextField
				label={t('app.tinyproxy.stat_file')}
				uci="{at}.StatFile"
				validate={filePath}
				placeholder="/usr/share/tinyproxy/stats.html"
			/>
			<TextField
				label={t('app.tinyproxy.error_file')}
				uci="{at}.DefaultErrorFile"
				validate={filePath}
				placeholder="/usr/share/tinyproxy/default.html"
			/>
		</Fields>
	</Section>
{/snippet}

{#snippet access(at: string)}
	<Section title={t('app.tinyproxy.access')}>
		<Fields>
			<DynamicList
				label={t('app.tinyproxy.allow')}
				uci="{at}.Allow"
				description={t('app.tinyproxy.allow_hint')}
				validate={destination}
				placeholder="192.168.1.0/24"
				testid="tinyproxy-allow"
			/>
			<DynamicList
				label={t('app.tinyproxy.connect_port')}
				uci="{at}.ConnectPort"
				description={t('app.tinyproxy.connect_port_hint')}
				validate={validators.integer(0, 65535)}
				placeholder="443"
			/>
		</Fields>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<dl class="min-w-56 flex-1 sm:max-w-md">
				<Stat
					label={t('app.tinyproxy.login')}
					value={user
						? t('app.tinyproxy.login_user', { user })
						: t('app.tinyproxy.login_none')}
					testid="tinyproxy-login"
				/>
			</dl>
			{#if writable}
				<div class="flex flex-wrap gap-2">
					<Button icon={KeyRound} onclick={openLogin} testid="tinyproxy-login-set"
						>{t('app.tinyproxy.login_set')}</Button
					>
					{#if user}
						<Button
							kind="ghost-danger"
							icon={Trash2}
							onclick={() => main && uci.set('tinyproxy', main, 'BasicAuth', null)}
							testid="tinyproxy-login-remove"
							>{t('app.tinyproxy.login_remove')}</Button
						>
					{/if}
				</div>
			{/if}
		</div>
	</Section>
	<Section title={t('app.tinyproxy.privacy')}>
		<Fields>
			<TextField
				label={t('app.tinyproxy.via_name')}
				uci="{at}.ViaProxyName"
				validate={plainWord}
				placeholder="tinyproxy"
			/>
			<Toggle
				label={t('app.tinyproxy.x_tinyproxy')}
				uci="{at}.XTinyproxy"
				description={t('app.tinyproxy.x_tinyproxy_hint')}
			/>
			<DynamicList
				label={t('app.tinyproxy.anonymous')}
				uci="{at}.Anonymous"
				description={t('app.tinyproxy.anonymous_hint')}
				validate={headerName}
				placeholder="Host"
			/>
		</Fields>
	</Section>
	<Section title={t('app.tinyproxy.filter')}>
		<Fields>
			<TextField
				label={t('app.tinyproxy.filter_file')}
				uci="{at}.Filter"
				description={t('app.tinyproxy.filter_file_hint')}
				validate={filePath}
				placeholder="/etc/tinyproxy/filter"
				testid="tinyproxy-filter"
			/>
			<Toggle
				label={t('app.tinyproxy.filter_deny')}
				uci="{at}.FilterDefaultDeny"
				description={t('app.tinyproxy.filter_deny_hint')}
			/>
			<Toggle label={t('app.tinyproxy.filter_urls')} uci="{at}.FilterURLs" />
			<Toggle label={t('app.tinyproxy.filter_extended')} uci="{at}.FilterExtended" />
			<Toggle label={t('app.tinyproxy.filter_case')} uci="{at}.FilterCaseSensitive" />
		</Fields>
	</Section>
{/snippet}

{#snippet upstream()}
	<Section title={t('app.tinyproxy.rules')} description={t('app.tinyproxy.rules_hint')}>
		<SectionList
			config="tinyproxy"
			type="upstream"
			testid="tinyproxy-upstream"
			columns={[
				{
					option: 'target',
					label: t('app.tinyproxy.target'),
					format: (v) => (v ? String(v) : t('app.tinyproxy.target_all')),
				},
				{
					option: 'type',
					label: t('app.tinyproxy.rule_type'),
					format: (v) =>
						t(
							v === 'reject'
								? 'app.tinyproxy.rule_direct'
								: 'app.tinyproxy.rule_proxy',
						),
				},
				{
					option: 'via',
					label: t('app.tinyproxy.via'),
					mono: true,
					format: (v, id) =>
						uci.get('tinyproxy', id, 'type') === 'reject' || !v
							? '—'
							: String(v).replace(/:[^:@]*@/, ':•••@'),
				},
			]}
			defaults={{ type: 'proxy' }}
			movable
			addLabel={t('app.tinyproxy.add_rule')}
			editTitle={t('app.tinyproxy.edit_rule')}
			empty={t('app.tinyproxy.no_rules')}
			editor={rule}
		/>
	</Section>
{/snippet}

{#snippet rule(id: string)}
	{@const at = `tinyproxy.${id}`}
	{@const direct = uci.get('tinyproxy', id, 'type') === 'reject'}
	<Fields>
		<Select
			label={t('app.tinyproxy.rule_type')}
			uci="{at}.type"
			options={[
				{ value: 'proxy', label: t('app.tinyproxy.rule_proxy') },
				{ value: 'reject', label: t('app.tinyproxy.rule_direct') },
			]}
			testid="tinyproxy-rule-type"
		/>
		<TextField
			label={t('app.tinyproxy.target')}
			uci="{at}.target"
			description={t(
				direct ? 'app.tinyproxy.target_direct_hint' : 'app.tinyproxy.target_hint',
			)}
			validate={direct ? validators.all(validators.required, destination) : destination}
			placeholder=".example.org"
			testid="tinyproxy-rule-target"
		/>
		{#if !direct}
			<TextField
				label={t('app.tinyproxy.via')}
				uci="{at}.via"
				description={t('app.tinyproxy.via_hint')}
				validate={validators.all(validators.required, upstreamProxy)}
				placeholder="proxy.example.net:3128"
				testid="tinyproxy-rule-via"
			/>
		{/if}
	</Fields>
{/snippet}

<Modal bind:open={loginOpen} title={t('app.tinyproxy.login')} testid="tinyproxy-login-dialog">
	{#if loginOpen}
		<Form bind:this={loginForm}>
			<p class="text-base-content/70 mb-2 text-sm">{t('app.tinyproxy.login_hint')}</p>
			<Fields>
				<TextField
					label={t('app.tinyproxy.user_name')}
					bind:value={loginName}
					validate={validators.all(validators.required, plainWord)}
					autocomplete="off"
					testid="tinyproxy-login-name"
				/>
				<TextField
					label={t('app.tinyproxy.password')}
					bind:value={loginPassword}
					type="password"
					validate={validators.all(validators.required, plainWord)}
					autocomplete="new-password"
					testid="tinyproxy-login-password"
				/>
			</Fields>
		</Form>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (loginOpen = false)}>{t('ui.cancel')}</Button>
		<Button kind="primary" onclick={setLogin} testid="tinyproxy-login-done"
			>{t('ui.done')}</Button
		>
	{/snippet}
</Modal>
