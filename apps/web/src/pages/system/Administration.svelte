<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- System → Administration: root password, SSH (dropbear), SSH keys, web server (uhttpd). -->
<script lang="ts">
	import { KeyRound, RefreshCw } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { isRpcError } from '@nuci/rpc';
	import {
		Alert,
		Button,
		errorText,
		Fields,
		Form,
		Loading,
		Modal,
		Page,
		Section,
		Select,
		TextArea,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { probe, rpc, uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';

	const KEYS = '/etc/dropbear/authorized_keys';
	const KEY_RE =
		/^(?:[a-z0-9-]+(?:="[^"]*")?(?:,[a-z0-9-]+(?:="[^"]*")?)* )?(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp(256|384|521)|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com) [A-Za-z0-9+/=]+( .*)?$/;

	let pw1 = $state('');
	let pw2 = $state('');
	let pwBusy = $state(false);
	let keys = $state('');
	let keysLoaded = $state(false);
	let keysError = $state('');
	let keysBusy = $state(false);
	let certConfirm = $state(false);
	let error = $state('');

	const canPassword = $derived(session.acl.canCall('rpc-sys', 'password_set'));
	const canKeys = $derived(session.acl.canFile(KEYS, 'write'));
	const canCert = $derived(
		session.acl.canFile('/etc/uhttpd.crt', 'write') && session.acl.canCall('rc', 'init'),
	);
	const pwError = $derived(pw1 && pw2 && pw1 !== pw2 ? 'admin.password_mismatch' : null);
	const keyLines = $derived(
		keys
			.split('\n')
			.map((l) => l.trim())
			.filter((l) => l && !l.startsWith('#')),
	);
	const badKeys = $derived(keyLines.filter((l) => !KEY_RE.test(l)));
	const interfaces = $derived(
		uci.sections('network', 'interface').map((s) => ({ value: s['.name'], label: s['.name'] })),
	);

	onMount(() => {
		uci.load('dropbear', 'uhttpd', 'network').catch((e) => (error = errorText(e)));
		rpc.file
			.read(KEYS)
			.catch((e) => {
				if (isRpcError(e) && e.isNotFound) return '';
				throw e;
			})
			.then((k) => {
				keys = k;
				keysLoaded = true;
			})
			.catch((e) => (keysError = errorText(e)));
	});

	async function setPassword(e: SubmitEvent) {
		e.preventDefault();
		if (!pw1 || pwError) return;
		pwBusy = true;
		try {
			await rpc.rpcSys.passwordSet('root', pw1);
			pw1 = pw2 = '';
			toasts.success(t('admin.password_changed'));
		} catch (err) {
			toasts.error(errorText(err));
		} finally {
			pwBusy = false;
		}
	}

	async function saveKeys() {
		keysBusy = true;
		try {
			const text = keys.trimEnd();
			await rpc.file.write(KEYS, text ? `${text}\n` : '', { mode: 0o600 });
			toasts.success(t('admin.keys_saved', { count: keyLines.length }));
		} catch (err) {
			toasts.error(errorText(err));
		} finally {
			keysBusy = false;
		}
	}

	async function regenerateCert() {
		certConfirm = false;
		try {
			await Promise.allSettled([
				rpc.file.remove('/etc/uhttpd.crt'),
				rpc.file.remove('/etc/uhttpd.key'),
			]);
			// uhttpd restarts and creates a new certificate; this request may be cut off.
			await rpc.rc.init('uhttpd', 'restart').catch(() => {});
			for (let i = 0; i < 30 && !(await probe()); i++)
				await new Promise((r) => setTimeout(r, 1000));
			// uhttpd can only make one when a generator (px5g, openssl) is installed.
			await rpc.file.stat('/etc/uhttpd.crt');
			toasts.success(t('admin.cert_regenerated'));
		} catch (err) {
			toasts.error(
				isRpcError(err) && err.isNotFound ? t('admin.cert_failed') : errorText(err),
			);
		}
	}
</script>

<Page title={t('admin.title')} description={t('admin.description')}>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	<Section title={t('admin.password')} description={t('admin.password_help')}>
		<form class="flex flex-col gap-3" onsubmit={setPassword} data-testid="password-form">
			<Fields>
				<TextField
					label={t('admin.new_password')}
					type="password"
					autocomplete="new-password"
					bind:value={pw1}
					readonly={!canPassword}
				/>
				<TextField
					label={t('admin.confirm_password')}
					type="password"
					autocomplete="new-password"
					bind:value={pw2}
					readonly={!canPassword}
					validate={() => pwError}
				/>
			</Fields>
			<div>
				<Button
					kind="primary"
					type="submit"
					icon={KeyRound}
					busy={pwBusy}
					disabled={!canPassword || !pw1 || pw1 !== pw2}>{t('admin.set_password')}</Button
				>
			</div>
		</form>
	</Section>

	{#if uci.isLoaded('dropbear')}
		<Section title={t('admin.ssh')} description={t('admin.ssh_help')}>
			<Form>
				<Fields>
					<Toggle
						label={t('admin.ssh_enabled')}
						uci="dropbear.@dropbear[0].enable"
						default={true}
					/>
					<Select
						label={t('admin.ssh_interface')}
						uci="dropbear.@dropbear[0].Interface"
						options={[{ value: '', label: t('admin.ssh_any') }, ...interfaces]}
					/>
					<TextField
						label={t('admin.ssh_port')}
						uci="dropbear.@dropbear[0].Port"
						validate={validators.all(validators.required, validators.port)}
					/>
					<Toggle
						label={t('admin.ssh_password_auth')}
						uci="dropbear.@dropbear[0].PasswordAuth"
						on="on"
						off="off"
						default={true}
					/>
					<Toggle
						label={t('admin.ssh_root_password_auth')}
						uci="dropbear.@dropbear[0].RootPasswordAuth"
						on="on"
						off="off"
						default={true}
					/>
					<Toggle
						label={t('admin.ssh_gateway_ports')}
						uci="dropbear.@dropbear[0].GatewayPorts"
						on="on"
						off="off"
						default={false}
					/>
				</Fields>
			</Form>
		</Section>
	{/if}

	<Section title={t('admin.keys')} description={t('admin.keys_help')}>
		{#if keysError}<Alert kind="error">{keysError}</Alert>
		{:else if !keysLoaded}<Loading />
		{:else}
			<TextArea
				label={t('admin.keys_label')}
				bind:value={keys}
				readonly={!canKeys}
				testid="ssh-keys"
			/>
			{#if badKeys.length}
				<Alert kind="error">{t('admin.keys_invalid', { count: badKeys.length })}</Alert>
			{/if}
			<div>
				<Button
					busy={keysBusy}
					disabled={!canKeys || badKeys.length > 0}
					onclick={saveKeys}
					testid="save-keys">{t('admin.keys_save')}</Button
				>
			</div>
		{/if}
	</Section>

	{#if uci.isLoaded('uhttpd')}
		<Section title={t('admin.web')} description={t('admin.web_help')}>
			<Form>
				<Fields>
					<Toggle
						label={t('admin.https_redirect')}
						uci="uhttpd.main.redirect_https"
						default={false}
					/>
					<Toggle
						label={t('admin.rfc1918_filter')}
						uci="uhttpd.main.rfc1918_filter"
						default={true}
						description={t('admin.rfc1918_help')}
					/>
				</Fields>
			</Form>
			<div>
				<Button icon={RefreshCw} disabled={!canCert} onclick={() => (certConfirm = true)}
					>{t('admin.cert_regenerate')}</Button
				>
			</div>
		</Section>
	{/if}
</Page>

<Modal bind:open={certConfirm} title={t('admin.cert_regenerate')}>
	<p>{t('admin.cert_confirm')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (certConfirm = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={regenerateCert}>{t('admin.cert_regenerate')}</Button>
	{/snippet}
</Modal>
