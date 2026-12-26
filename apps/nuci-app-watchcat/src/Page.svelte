<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Services → Watchcat: rules that reboot, restart an interface or run a script
	when hosts stop answering, or reboot after a fixed time.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		DynamicList,
		Fields,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		Select,
		ServiceControls,
		TextField,
		toasts,
		Toggle,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { watchcatApi, type WatchcatStatus } from './api';
	import { duration, iface, interval, modeOf, MODES, pingHost, scriptPath } from './watchcat';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(watchcatApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-watchcat', 'write'));

	let status = $state<WatchcatStatus | null>(null);
	let busy = $state(false);
	let error = $state('');

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('watchcat').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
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

	const text = (id: string, option: string) => {
		const v = uci.get('watchcat', id, option);
		return Array.isArray(v) ? v.join(' ') : (v ?? '');
	};
	const mode = (id: string) => modeOf(text(id, 'mode'));
	const active = (id: string) =>
		status?.instances.some((i) => i.name === `watchcat_${id}` && i.running) ?? false;

	/** What a rule watches or does besides its mode, as one line. */
	function details(id: string): string {
		if (mode(id) === 'periodic_reboot') return '—';
		const hosts = text(id, 'pinghosts') || '8.8.8.8';
		if (mode(id) === 'run_script') return `${hosts} → ${text(id, 'script')}`;
		if (mode(id) === 'restart_iface' && text(id, 'interface'))
			return `${hosts} → ${text(id, 'interface')}`;
		return hosts;
	}

	const SIZES = { small: 1, windows: 32, standard: 56, big: 248, huge: 1492, jumbo: 9000 };
	const sizes = Object.entries(SIZES).map(([value, bytes]) => ({
		value,
		label: t('app.watchcat.bytes', { bytes }),
	}));
</script>

{#if !canControl}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.watchcat.subtitle')}>
	{#if status}
		<ServiceControls
			testid="watchcat"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			{canControl}
			busy={busy || uci.busy || !!status.job.running}
			rc={status.job.rc}
			onaction={run}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('watchcat')}
	<Section title={t('app.watchcat.rules')}>
		<SectionList
			config="watchcat"
			type="watchcat"
			testid="watchcat-rules"
			columns={[
				{
					option: 'mode',
					label: t('app.watchcat.mode'),
					// Also names the row's buttons.
					format: (v) => t(`app.watchcat.mode.${modeOf(String(v ?? ''))}`),
				},
				{
					option: 'period',
					label: t('app.watchcat.after'),
					format: (v) => String(v || '120s'),
				},
				{
					option: '.name',
					key: 'details',
					label: t('app.watchcat.target'),
					mono: true,
					format: (_, id) => details(id),
				},
				{ option: '.name', key: 'state', label: t('app.watchcat.state') },
			]}
			defaults={{ mode: 'ping_reboot', period: '6h', pinghosts: '8.8.8.8', forcedelay: '1m' }}
			addLabel={t('app.watchcat.add')}
			editTitle={t('app.watchcat.rule')}
			empty={t('app.watchcat.none')}
			editor={rule}
		>
			{#snippet cell(column, id, text)}
				{#if column.key === 'state'}
					<Badge kind={active(id) ? 'success' : 'neutral'}
						>{t(active(id) ? 'ui.service.running' : 'ui.service.stopped')}</Badge
					>
				{:else}
					{text}
				{/if}
			{/snippet}
		</SectionList>
	</Section>
{/if}

{#snippet rule(id: string)}
	{@const at = `watchcat.${id}`}
	{@const kind = mode(id)}
	{@const pings = kind !== 'periodic_reboot'}
	{@const reboots = kind === 'ping_reboot' || kind === 'periodic_reboot'}
	{@const modem = kind === 'restart_iface' && text(id, 'mmifacename') !== ''}
	<Fields>
		<Select
			label={t('app.watchcat.mode')}
			uci="{at}.mode"
			options={MODES.map((value) => ({ value, label: t(`app.watchcat.mode.${value}`) }))}
			default="ping_reboot"
			testid="watchcat-mode"
		/>
		<TextField
			label={t(pings ? 'app.watchcat.period' : 'app.watchcat.uptime')}
			description={t('app.watchcat.time_help')}
			uci="{at}.period"
			validate={duration(modem ? 30 : 1)}
			placeholder="6h"
			testid="watchcat-period"
		/>
		{#if pings}
			<DynamicList
				label={t('app.watchcat.hosts')}
				description={t('app.watchcat.hosts_help')}
				uci="{at}.pinghosts"
				validate={pingHost}
				placeholder="8.8.8.8"
				testid="watchcat-hosts"
			/>
			<TextField
				label={t('app.watchcat.interval')}
				description={t('app.watchcat.interval_help')}
				uci="{at}.pingperiod"
				validate={interval(text(id, 'period'))}
				placeholder="60s"
			/>
			<TextField
				label={t(
					kind === 'restart_iface' ? 'app.watchcat.iface_restart' : 'app.watchcat.iface',
				)}
				description={t(
					kind === 'restart_iface'
						? 'app.watchcat.iface_restart_help'
						: 'app.watchcat.iface_help',
				)}
				uci="{at}.interface"
				validate={iface}
				placeholder="wan"
			/>
			<Select
				label={t('app.watchcat.family')}
				uci="{at}.addressfamily"
				options={[
					{ value: 'any', label: t('app.watchcat.family.any') },
					{ value: 'ipv4', label: 'IPv4' },
					{ value: 'ipv6', label: 'IPv6' },
				]}
				default="any"
			/>
			<Select
				label={t('app.watchcat.size')}
				uci="{at}.pingsize"
				options={sizes}
				default="standard"
			/>
		{/if}
		{#if kind === 'run_script'}
			<TextField
				label={t('app.watchcat.script')}
				description={t('app.watchcat.script_help')}
				uci="{at}.script"
				validate={scriptPath}
				placeholder="/etc/watchcat.user.sh"
				testid="watchcat-script"
			/>
		{/if}
		{#if reboots}
			<TextField
				label={t('app.watchcat.force')}
				description={t('app.watchcat.force_help')}
				uci="{at}.forcedelay"
				validate={duration(0)}
				placeholder="60s"
			/>
		{:else}
			<Toggle
				label={t('app.watchcat.fresh')}
				description={t('app.watchcat.fresh_help')}
				uci="{at}.reset_failure_timer"
			/>
		{/if}
		{#if kind === 'restart_iface'}
			<TextField
				label={t('app.watchcat.modem')}
				description={t('app.watchcat.modem_help')}
				uci="{at}.mmifacename"
				validate={iface}
				placeholder="wwan"
			/>
			{#if modem}
				<Toggle label={t('app.watchcat.unlock')} uci="{at}.unlockbands" />
			{/if}
		{/if}
	</Fields>
{/snippet}
