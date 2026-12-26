<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Backup / Flash: configuration backup (download), restore (upload),
	and firmware upgrade: upload → system.validate_firmware_image → confirm →
	system.sysupgrade. Uploads use chunked file.write (no cgi-io).
-->
<script lang="ts">
	import { DatabaseBackup, HardDriveUpload, Upload } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { isRpcError, transfer } from '@nuci/rpc';
	import {
		Alert,
		Button,
		errorText,
		Fields,
		FileField,
		formatBytes,
		Meter,
		Modal,
		Page,
		Section,
		toasts,
		Toggle,
	} from '@nuci/ui';
	import { rpc, waitForRestart } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import RestartStatus from './RestartStatus.svelte';

	const BACKUP = '/tmp/nuci-backup.tar.gz';
	const FIRMWARE = '/tmp/firmware.bin';

	type Validation = {
		valid: boolean;
		forceable: boolean;
		allow_backup: boolean;
		tests: Record<string, boolean>;
		/** Set when the router could not run its checks at all. */
		error?: string;
	};

	let backupBusy = $state(false);
	let restoreFile = $state<File | null>(null);
	let restoreProgress = $state<number | null>(null);
	let restoreConfirm = $state(false);
	let fwFile = $state<File | null>(null);
	let fwProgress = $state<number | null>(null);
	let validation = $state<Validation | null>(null);
	let keep = $state(true);
	let force = $state(false);
	let flashConfirm = $state(false);
	let restartPhase = $state<string | null>(null);

	const canBackup = $derived(session.acl.canCall('nuci.system', 'backup_create'));
	const canFlash = $derived(session.acl.canCall('system', 'sysupgrade'));
	const err = (e: unknown) => toasts.error(errorText(e));
	const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

	async function waitBackup() {
		let s = await rpc.nuci.backup.status();
		while (s.running) {
			await sleep(1000);
			s = await rpc.nuci.backup.status();
		}
		if (s.rc !== 0) throw new Error(s.log || `rc ${s.rc}`);
		return s;
	}

	async function backup() {
		backupBusy = true;
		try {
			await rpc.nuci.backup.create();
			await waitBackup();
			// Streamed through /nuci/transfer: no size limit (ADR-0005).
			const blob = await transfer.download(rpc.client, 'backup');
			const name = `backup-${session.board?.hostname ?? 'openwrt'}-${new Date().toISOString().slice(0, 10)}.tar.gz`;
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = name;
			a.click();
			URL.revokeObjectURL(url);
			toasts.success(t('backup.downloaded', { size: formatBytes(blob.size) }));
		} catch (e) {
			err(e);
		} finally {
			backupBusy = false;
		}
	}

	async function restore() {
		restoreConfirm = false;
		if (!restoreFile) return;
		try {
			restoreProgress = 0;
			await transfer.upload(
				rpc.client,
				'restore',
				restoreFile,
				(s, total) => (restoreProgress = total ? s / total : 1),
			);
			await rpc.nuci.backup.restore();
			let s = await rpc.nuci.backup.status();
			while (s.running) {
				await sleep(1000);
				s = await rpc.nuci.backup.status();
			}
			if (s.rc !== 0) throw new Error(s.log || `rc ${s.rc}`);
			await rpc.system.reboot();
			// A restore reboots into first-boot scripts; give slow devices as long as a flash.
			const back = await waitForRestart((p) => (restartPhase = p), { upTimeoutMs: 900_000 });
			if (back) location.reload();
			else restartPhase = 'timeout';
		} catch (e) {
			err(e);
		} finally {
			restoreProgress = null;
		}
	}

	async function uploadFirmware() {
		if (!fwFile) return;
		validation = null;
		force = false;
		try {
			fwProgress = 0;
			await transfer.upload(
				rpc.client,
				'firmware',
				fwFile,
				(s, total) => (fwProgress = total ? s / total : 1),
			);
			try {
				validation = await rpc.system.validateFirmwareImage(FIRMWARE);
			} catch (e) {
				// Some targets' checks abort without a verdict (armsr/armv8 on a
				// bogus file): an image that could not be verified is not valid.
				if (!isRpcError(e)) throw e;
				validation = {
					valid: false,
					forceable: false,
					allow_backup: false,
					tests: {},
					error: t('flash.validation_failed', { error: t(e.messageKey) }),
				};
			}
			keep = validation.allow_backup;
		} catch (e) {
			err(e);
		} finally {
			fwProgress = null;
		}
	}

	async function flash() {
		flashConfirm = false;
		try {
			let backupPath: string | undefined;
			if (keep) {
				await rpc.nuci.backup.create();
				await waitBackup();
				backupPath = BACKUP;
			}
			await rpc.system.sysupgrade({
				path: FIRMWARE,
				force,
				...(backupPath ? { backup: backupPath } : {}),
			});
			const back = await waitForRestart((p) => (restartPhase = p), { upTimeoutMs: 900_000 });
			if (back) location.reload();
			else restartPhase = 'timeout';
		} catch (e) {
			err(e);
		}
	}
</script>

<Page title={t('backup.title')} description={t('backup.description')}>
	{#if restartPhase}
		<RestartStatus phase={restartPhase} testid="restart-status" />
	{/if}
	<div class="grid gap-4 xl:grid-cols-2">
		<Section title={t('backup.backup')} description={t('backup.backup_help')}>
			<div>
				<Button
					icon={DatabaseBackup}
					busy={backupBusy}
					disabled={!canBackup}
					onclick={backup}
					testid="backup-create">{t('backup.generate')}</Button
				>
			</div>
		</Section>

		<Section title={t('backup.restore')} description={t('backup.restore_help')}>
			<Fields>
				<FileField
					label={t('backup.restore_file')}
					accept=".tar.gz,.tgz,application/gzip"
					disabled={!canBackup || restoreProgress !== null}
					onfiles={([file]) => (restoreFile = file ?? null)}
					testid="restore-file"
				/>
			</Fields>
			{#if restoreProgress !== null}
				<dl><Meter label={t('backup.uploading')} value={restoreProgress} /></dl>
			{/if}
			<div>
				<Button
					icon={Upload}
					busy={restoreProgress !== null}
					disabled={!restoreFile || !canBackup}
					onclick={() => (restoreConfirm = true)}
					testid="restore-start">{t('backup.restore_button')}</Button
				>
			</div>
		</Section>

		<Section title={t('flash.title')} description={t('flash.help')} class="xl:col-span-2">
			<Fields>
				<FileField
					label={t('flash.file')}
					disabled={!canFlash || fwProgress !== null}
					onfiles={([file]) => ((fwFile = file ?? null), (validation = null))}
					testid="firmware-file"
				/>
			</Fields>
			{#if fwProgress !== null}
				<dl><Meter label={t('flash.uploading')} value={fwProgress} /></dl>
			{/if}
			<div>
				<Button
					icon={HardDriveUpload}
					busy={fwProgress !== null}
					disabled={!fwFile || !canFlash}
					onclick={uploadFirmware}
					testid="firmware-upload">{t('flash.upload')}</Button
				>
			</div>
			{#if validation}
				<Alert kind={validation.valid ? 'success' : 'error'} testid="firmware-validation">
					<p class="font-semibold">
						{validation.valid ? t('flash.valid') : t('flash.invalid')}
					</p>
					{#if validation.error}<p>{validation.error}</p>{/if}
					<ul>
						{#each Object.entries(validation.tests ?? {}) as [test, ok] (test)}
							<li>{ok ? '✓' : '✗'} {test}</li>
						{/each}
					</ul>
				</Alert>
				{#if validation.valid || validation.forceable}
					<Toggle
						label={t('flash.keep')}
						bind:checked={keep}
						readonly={!validation.allow_backup}
					/>
					{#if !validation.valid}
						<Toggle label={t('flash.force')} bind:checked={force} />
					{/if}
					<div>
						<Button
							kind="danger"
							disabled={!validation.valid && !force}
							onclick={() => (flashConfirm = true)}
							testid="firmware-flash">{t('flash.flash')}</Button
						>
					</div>
				{/if}
			{/if}
		</Section>
	</div>
</Page>

<Modal bind:open={restoreConfirm} title={t('backup.restore')}>
	<p>{t('backup.restore_confirm')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (restoreConfirm = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={restore} testid="restore-confirm"
			>{t('backup.restore_button')}</Button
		>
	{/snippet}
</Modal>

<Modal bind:open={flashConfirm} title={t('flash.title')}>
	<p>{keep ? t('flash.confirm_keep') : t('flash.confirm_reset')}</p>
	<p class="text-error mt-2 font-semibold">{t('flash.no_power_off')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (flashConfirm = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={flash}>{t('flash.flash')}</Button>
	{/snippet}
</Modal>
