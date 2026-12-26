<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → µStreamer: every uci section of type ustreamer is one camera with its own process. -->
<script lang="ts">
	import type { HostContext, UciSection } from '@nuci/app-sdk';
	import { ExternalLink } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		ServiceControls,
		toasts,
		type ServiceAction,
		type Validator,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { getStatus, runService, type UstreamerStatus } from './api';
	import Camera from './Camera.svelte';
	import { cameraState, DEFAULTS, freePort, on, streamUrl } from './ustreamer';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	let status = $state<UstreamerStatus | null>(null);
	let busy = $state(false);
	let error = $state('');

	const loaded = $derived(uci.isLoaded('ustreamer'));
	const writable = $derived(host.uci.canWrite('ustreamer'));
	const cams = $derived(uci.sections('ustreamer', 'ustreamer') as UciSection[]);
	/** A camera as it is saved on the router, which is what the service runs with. */
	const saved = (id: string) =>
		Object.fromEntries(
			['device', 'enabled', 'host', 'port', 'unix'].map((o) => [
				o,
				uci.getBase('ustreamer', id, o),
			]),
		) as unknown as UciSection;
	const active = $derived(cams.some((c) => on(uci.getBase('ustreamer', c['.name'], 'enabled'))));

	const portFree =
		(id: string): Validator =>
		(v) =>
			cams.some((c) => c['.name'] !== id && (c.port ?? DEFAULTS.port) === v)
				? 'app.ustreamer.port_taken'
				: null;
	const freeName = () => {
		let n = 0;
		while (cams.some((c) => c['.name'] === `video${n}`)) n++;
		return `video${n}`;
	};

	async function refresh() {
		try {
			status = await getStatus(host);
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('ustreamer').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await runService(host, action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

{#if loaded && !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.ustreamer.subtitle')}>
	{#if status}
		<ServiceControls
			testid="ustreamer"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-ustreamer', 'write')}
			busy={busy || uci.busy || status.job.running}
			blocked={loaded && !active}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.version}
					<Badge testid="ustreamer-version"
						>{t('app.ustreamer.version', { version: status.version })}</Badge
					>
				{/if}
			{/snippet}
		</ServiceControls>
		{#if loaded && !active}
			<Alert testid="ustreamer-off">{t('app.ustreamer.off')}</Alert>
		{/if}
		{#if status.installed && !status.devices.length}
			<Alert kind="warning" testid="ustreamer-no-devices"
				>{t('app.ustreamer.no_devices')}</Alert
			>
		{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if loaded}
	<Section title={t('app.ustreamer.cameras')} description={t('app.ustreamer.cameras_help')}>
		<SectionList
			config="ustreamer"
			type="ustreamer"
			testid="ustreamer-cameras"
			addLabel={t('app.ustreamer.add_camera')}
			editTitle={t('app.ustreamer.edit_camera')}
			empty={t('app.ustreamer.no_cameras')}
			named={{
				label: t('app.ustreamer.name'),
				description: t('app.ustreamer.name_help'),
				suggest: freeName,
			}}
			defaults={{
				enabled: '1',
				device: status?.devices[0] ?? DEFAULTS.device,
				resolution: DEFAULTS.resolution,
				host: DEFAULTS.host,
				port: freePort(cams),
			}}
			columns={[
				{ option: '.name', label: t('app.ustreamer.camera') },
				{ option: 'enabled', label: t('app.ustreamer.state') },
				{
					option: 'device',
					label: t('app.ustreamer.device'),
					mono: true,
					format: (v) => String(v ?? DEFAULTS.device),
				},
				{
					option: 'resolution',
					label: t('app.ustreamer.resolution'),
					mono: true,
					format: (v) => String(v ?? DEFAULTS.resolution),
				},
				{
					option: 'port',
					label: t('app.ustreamer.port'),
					mono: true,
					format: (v) => String(v ?? DEFAULTS.port),
				},
			]}
		>
			{#snippet cell(column, id, text)}
				{#if column.option === 'enabled'}
					{@const state = cameraState(saved(id), status)}
					<span class="whitespace-nowrap">
						<Badge
							kind={state === 'running'
								? 'success'
								: state === 'no_device'
									? 'warning'
									: 'neutral'}
							testid="ustreamer-state-{id}">{t(`app.ustreamer.state_${state}`)}</Badge
						>
					</span>
				{:else}
					{text}
				{/if}
			{/snippet}
			{#snippet rowActions(id)}
				{@const url = streamUrl(window.location.hostname, saved(id))}
				{#if url && cameraState(saved(id), status) === 'running'}
					<Button
						kind="ghost"
						size="xs"
						icon={ExternalLink}
						label={t('app.ustreamer.open_stream', { name: id })}
						href={url}
						external
						testid="ustreamer-stream-{id}"
					/>
				{/if}
			{/snippet}
			{#snippet editor(id)}
				<Camera {id} devices={status?.devices ?? []} portFree={portFree(id)} />
			{/snippet}
		</SectionList>
	</Section>
{/if}
