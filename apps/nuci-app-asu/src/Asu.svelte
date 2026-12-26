<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Firmware upgrade: check the OpenWrt build service for a newer
	release, build an image with the installed packages, download, verify
	and install it (owut, ADR-0007). NuCI itself is carried across.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { Download, HardDriveUpload, List, RefreshCw } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		DataTable,
		Fields,
		formatBytes,
		getNuciContext,
		Modal,
		Output,
		poll,
		Section,
		Select,
		TextField,
		Toggle,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { asuApi, type AsuStatus } from './api';
	import { newerReleases, serverUrl } from './releases';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(asuApi(host));

	let st = $state<AsuStatus | null>(null);
	let target = $state('');
	let accepted = $state(false);
	let confirmOpen = $state(false);
	let changesOpen = $state(false);
	let phase = $state<'idle' | 'installing' | 'restarting' | 'timeout'>('idle');
	let error = $state('');

	const running = $derived(st?.job.running ?? false);
	const idle = $derived(phase === 'idle' && !running);
	const check = $derived(st?.check ?? null);
	const failed = $derived(!running && st?.job.rc != null && st.job.rc !== 0);
	const imageReady = $derived(
		!!st?.image && !!check?.to && st.image.version === check.to.version,
	);
	const canWrite = $derived(host.hasAccess('nuci-app-asu', 'write'));

	const newer = $derived(newerReleases(check));

	async function refresh() {
		try {
			st = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error)?.message ?? e);
		}
	}

	async function step(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
		} catch (e) {
			error = String((e as Error)?.message ?? e);
		}
		await refresh();
	}

	// Hide the previous result (or image) at once: it no longer applies.
	const runCheck = () => {
		accepted = false;
		if (st) st = { ...st, check: null, image: null };
		return step(() => api.check(target || undefined));
	};
	const runDownload = () => {
		const version = check!.to!.version;
		if (st) st = { ...st, image: null };
		return step(() => api.download(version));
	};

	// The router flashes and reboots: wait until it stops answering, then
	// until it answers again (any ubus reply, even "access denied"), then reload.
	async function install() {
		confirmOpen = false;
		await step(() => api.install());
		if (error) return;
		phase = 'installing';
		const up = async () => {
			try {
				await host.call('system', 'board');
				return true;
			} catch (e) {
				return typeof (e as { code?: unknown })?.code === 'number';
			}
		};
		const until = Date.now() + 20 * 60_000;
		// sysupgrade never returns: an install job that ended with an error
		// while the router still answers (twice, 10 s apart, so the shutdown
		// for the flash does not count) did not flash; show why.
		let failedAt = 0;
		while (Date.now() < until && (await up())) {
			const s = await api.status().catch(() => null);
			if (s && !s.job.running && s.job.rc != null && s.job.rc !== 0) {
				failedAt ||= Date.now();
				if (Date.now() - failedAt >= 10_000) {
					st = s;
					phase = 'idle';
					return;
				}
			} else failedAt = 0;
			await new Promise((r) => setTimeout(r, 3000));
		}
		phase = 'restarting';
		while (Date.now() < until) {
			if (await up()) return location.reload();
			await new Promise((r) => setTimeout(r, 5000));
		}
		phase = 'timeout';
	}

	onMount(() => {
		uci.load('attendedsysupgrade').catch((e) => (error = String((e as Error)?.message ?? e)));
		return poll(() => (phase === 'idle' ? refresh() : undefined), 3000);
	});
</script>

{#if phase !== 'idle'}
	<Alert kind={phase === 'timeout' ? 'warning' : 'info'} testid="asu-phase"
		>{t(`asu.phase.${phase}`)}</Alert
	>
{/if}
{#if !canWrite}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('asu.release')} description={t('asu.help')}>
	{#if check?.from}
		<p class="text-sm" data-testid="asu-current">
			{t('asu.current', { version: check.from.version, revision: check.from.revision ?? '' })}
		</p>
	{/if}
	{#if canWrite}
		{#if newer.length}
			<Fields>
				<Select
					label={t('asu.target')}
					options={[
						{ value: '', label: t('asu.target_newest') },
						...newer.map((v) => ({ value: v, label: `OpenWrt ${v}` })),
					]}
					bind:value={target}
					testid="asu-target"
				/>
			</Fields>
		{/if}
		<div>
			<Button
				kind={check?.ok ? 'default' : 'primary'}
				icon={RefreshCw}
				busy={running && st?.job.command?.includes('asu check')}
				disabled={!idle}
				onclick={runCheck}
				testid="asu-check">{t('asu.check')}</Button
			>
		</div>
	{/if}
</Section>

{#if running || failed}
	<Section
		title={t(running ? 'asu.job_running' : 'asu.job_failed')}
		testid={running ? 'asu-job' : 'asu-job-failed'}
	>
		<Output
			label={t('asu.log')}
			text={st?.job.log ?? ''}
			empty={t('asu.log_empty')}
			testid="asu-log"
		/>
	</Section>
{/if}

{#if check && !running}
	<Section title={t('asu.result')} testid="asu-result">
		{#if check.to && check.from}
			<p class="text-sm">
				{check.to.version === check.from.version &&
				check.to.revision === check.from.revision
					? t('asu.no_newer', { version: check.from.version })
					: t('asu.upgrade_to', { from: check.from.version, to: check.to.version })}
			</p>
		{/if}
		{#each check.errors as e, i (i)}<Alert kind="error" testid="asu-error">{e}</Alert>{/each}
		{#if check.missing.length}
			<Alert kind="error" testid="asu-missing"
				>{t('asu.missing', { packages: check.missing.join(', ') })}</Alert
			>
		{/if}
		{#each check.warnings as w, i (i)}
			<Alert kind="warning" testid="asu-warning">{w}</Alert>
		{/each}
		{#if canWrite && check.ok && check.to && check.warnings.length}
			<Toggle label={t('asu.accept_warnings')} bind:checked={accepted} testid="asu-accept" />
		{/if}
		<div class="flex flex-wrap gap-2">
			{#if canWrite && check.ok && check.to}
				<Button
					kind={imageReady ? 'default' : 'primary'}
					icon={Download}
					disabled={!idle || (check.warnings.length > 0 && !accepted)}
					onclick={runDownload}
					testid="asu-download">{t('asu.download', { version: check.to.version })}</Button
				>
				{#if imageReady}
					<Button
						kind="primary"
						icon={HardDriveUpload}
						disabled={!idle}
						onclick={() => (confirmOpen = true)}
						testid="asu-install"
						>{t('asu.install', {
							version: st!.image!.version,
							size: formatBytes(st!.image!.size),
						})}</Button
					>
				{/if}
			{/if}
			{#if check.changes.length}
				<Button
					kind="ghost"
					icon={List}
					onclick={() => (changesOpen = true)}
					testid="asu-changes-open"
					>{t('asu.show_changes', { count: check.changes.length })}</Button
				>
			{/if}
		</div>
	</Section>
{/if}

{#if uci.isLoaded('attendedsysupgrade')}
	<Section title={t('asu.server')}>
		<TextField
			label={t('asu.server_url')}
			uci="attendedsysupgrade.server.url"
			description={t('asu.server_help')}
			placeholder="https://sysupgrade.openwrt.org"
			validate={serverUrl}
			testid="asu-server"
		/>
	</Section>
{/if}

<Modal bind:open={changesOpen} title={t('asu.changes')} testid="asu-changes">
	{#if changesOpen && check}
		<DataTable
			rows={check.changes}
			rowKey={(c) => c.name}
			filter={check.changes.length > 10}
			caption={t('asu.changes')}
			columns={[
				{ key: 'name', label: t('asu.col.package'), sortable: true },
				{ key: 'from', label: t('asu.col.from'), mono: true },
				{ key: 'to', label: t('asu.col.to'), mono: true },
			]}
		/>
	{/if}
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (changesOpen = false)}>{t('ui.close')}</Button>
	{/snippet}
</Modal>

<Modal bind:open={confirmOpen} title={t('asu.confirm_title')} testid="asu-confirm">
	<p class="text-sm">{t('asu.confirm_text')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirmOpen = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={install} testid="asu-confirm-go"
			>{t('asu.confirm_go')}</Button
		>
	{/snippet}
</Modal>
