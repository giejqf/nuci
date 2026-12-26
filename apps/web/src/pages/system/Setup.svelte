<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	System → Setup wizard (AGENTS.md Phase 14): root password, internet,
	Wi-Fi, time zone. The password is set right away; everything else is
	staged and applied at the end with the rollback protocol.
-->
<script lang="ts">
	import { ChevronLeft, ChevronRight, CircleCheck, KeyRound } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		applyStaged,
		Button,
		ChangeList,
		errorText,
		Fields,
		Form,
		getNuciContext,
		Loading,
		Page,
		Section,
		Select,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { rpc, uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import { countryError, encryptionLabel, keyError, ssidError } from '../../lib/wifi';
	import { router } from '../../router/router.svelte';
	import { DEFAULT_PATH } from '../../router/routes';
	import ProtoFields from '../network/ProtoFields.svelte';
	import { obsoleteOptions, proto, type ProtoField } from '../network/proto-registry';
	import { countrySuggestion, wifiEncryptions, WIZARD_PROTOS } from './setup';

	type Step = 'password' | 'internet' | 'wifi' | 'time' | 'review' | 'done';

	const ctx = getNuciContext();
	const sys = '@system[0]';

	let error = $state('');
	let loaded = $state(false);
	let hasWireless = $state(false);
	let handlers = $state<Record<string, unknown> | null>(null);
	let zones = $state<Record<string, string>>({});
	let rootPassword = $state(true);
	let pw1 = $state('');
	let pw2 = $state('');
	let pwBusy = $state(false);
	let passwordSet = $state(false);
	let step = $state<Step>('password');
	let valid = $state(true);
	let applying = $state(false);

	const steps = $derived<Step[]>([
		'password',
		'internet',
		...(hasWireless ? (['wifi'] as Step[]) : []),
		'time',
		'review',
	]);
	const index = $derived(steps.indexOf(step));
	const canPassword = $derived(session.acl.canCall('rpc-sys', 'password_set'));
	const pwError = $derived(pw1 && pw2 && pw1 !== pw2 ? 'admin.password_mismatch' : null);
	const hasWan = $derived(uci.getSection('network', 'wan')?.['.type'] === 'interface');
	const wanProto = $derived(String(uci.get('network', 'wan', 'proto') ?? 'dhcp'));
	const protoOptions = $derived(
		WIZARD_PROTOS.filter((p) => !handlers || p.id === 'dhcp' || p.id in handlers).map((p) => ({
			value: p.id,
			label: t(`setup.internet.${p.id}`),
		})),
	);
	const wanFields = $derived.by((): ProtoField[] => {
		const wanted = WIZARD_PROTOS.find((p) => p.id === wanProto)?.options ?? [];
		const all = proto(wanProto)?.fields ?? [];
		return wanted.flatMap((o) => all.filter((f) => f.option === o));
	});
	const radios = $derived(uci.sections('wireless', 'wifi-device').map((s) => s['.name']));
	const zoneOptions = $derived(
		Object.keys(zones).map((z) => ({ value: z, label: z.replaceAll('_', ' ') })),
	);
	// Leaving the password step needs a password on the router.
	const blocked = $derived(
		!valid ||
			(step === 'password' && !rootPassword && !passwordSet) ||
			(step === 'internet' && wanProto === 'static' && !uci.get('network', 'wan', 'ipaddr')),
	);

	onMount(() => {
		void (async () => {
			try {
				await uci.load('network', 'system');
				hasWireless = await uci
					.load('wireless')
					.then(() => uci.sections('wireless', 'wifi-device').length > 0)
					.catch(() => false);
				loaded = true;
			} catch (e) {
				error = errorText(e);
			}
		})();
		rpc.network
			.protoHandlers()
			.then((h) => (handlers = h))
			.catch(() => (handlers = null));
		rpc.nuci.system
			.timezones()
			.then((z) => (zones = z))
			.catch(() => {});
		rpc.nuci.system
			.setupStatus()
			.then((s) => (rootPassword = s.root_password))
			.catch(() => {});
	});

	async function setPassword(e: SubmitEvent) {
		e.preventDefault();
		if (!pw1 || pwError) return;
		pwBusy = true;
		try {
			await rpc.rpcSys.passwordSet('root', pw1);
			pw1 = pw2 = '';
			passwordSet = true;
			toasts.success(t('admin.password_changed'));
		} catch (err) {
			toasts.error(errorText(err));
		} finally {
			pwBusy = false;
		}
	}

	function setWanProto(next: string) {
		for (const opt of obsoleteOptions(wanProto, next)) uci.set('network', 'wan', opt, null);
		uci.set('network', 'wan', 'proto', next);
	}

	/** The radio's first access point; created when the user enables Wi-Fi. */
	function apOf(radio: string): string | undefined {
		return uci
			.sections('wireless', 'wifi-iface')
			.find((s) => s.device === radio && (s.mode ?? 'ap') === 'ap')?.['.name'];
	}

	function apEnabled(radio: string): boolean {
		const ap = apOf(radio);
		return (
			!!ap &&
			uci.get('wireless', ap, 'disabled') !== '1' &&
			uci.get('wireless', radio, 'disabled') !== '1'
		);
	}

	function setApEnabled(radio: string, on: boolean) {
		let ap = apOf(radio);
		if (on) {
			ap ??= uci.add('wireless', 'wifi-iface', undefined, {
				device: radio,
				mode: 'ap',
				ssid: 'OpenWrt',
				network: 'lan',
			});
			// The wizard sets up protected networks only (open/OWE stays on the Wireless page).
			const encs = wifiEncryptions(uci.get('wireless', radio, 'band'));
			if (!encs.includes(String(uci.get('wireless', ap, 'encryption') ?? '')))
				uci.set('wireless', ap, 'encryption', encs[0]!);
			const country = String(uci.get('wireless', radio, 'country') ?? '');
			const suggested = countrySuggestion(navigator.language);
			if ((!country || country === '00') && suggested)
				uci.set('wireless', radio, 'country', suggested);
			if (uci.get('wireless', radio, 'disabled') === '1')
				uci.set('wireless', radio, 'disabled', null);
		}
		if (ap) uci.set('wireless', ap, 'disabled', on ? null : '1');
	}

	function setZone(z: string) {
		uci.set('system', sys, 'timezone', zones[z] ?? 'UTC0');
	}

	function go(delta: number) {
		const next = steps[index + delta];
		if (next) step = next;
	}

	function leave() {
		router.navigate(DEFAULT_PATH);
	}

	async function apply() {
		applying = true;
		try {
			const phase = await applyStaged(ctx, true);
			if (phase === 'confirmed') step = 'done';
		} finally {
			applying = false;
		}
	}
</script>

<Page title={t('setup.title')} description={t('setup.description')}>
	{#snippet actions()}
		{#if step !== 'done'}
			<Button onclick={leave} testid="setup-skip">{t('setup.skip')}</Button>
		{/if}
	{/snippet}
	{#if error}<Alert kind="error">{error}</Alert>{/if}

	{#if step !== 'done'}
		<ol
			class="steps steps-horizontal w-full text-xs sm:text-base"
			aria-label={t('setup.progress')}
		>
			{#each steps as s, i (s)}
				<li
					class="step min-w-0 wrap-anywhere {i <= index ? 'step-primary' : ''}"
					aria-current={s === step ? 'step' : undefined}
				>
					{t(`setup.step.${s}`)}
				</li>
			{/each}
		</ol>
	{/if}

	{#if !loaded}
		{#if !error}<Loading />{/if}
	{:else if step === 'password'}
		<Section title={t('setup.password.title')} description={t('setup.password.help')}>
			{#if rootPassword || passwordSet}
				<Alert kind="success" testid="setup-password-ok"
					>{passwordSet ? t('setup.password.done') : t('setup.password.already')}</Alert
				>
			{:else}
				<Alert kind="warning">{t('setup.password.none')}</Alert>
			{/if}
			<form
				class="flex flex-col gap-3"
				onsubmit={setPassword}
				data-testid="setup-password-form"
			>
				<Fields>
					<TextField
						label={t('admin.new_password')}
						type="password"
						autocomplete="new-password"
						bind:value={pw1}
						readonly={!canPassword}
						testid="setup-pw1"
					/>
					<TextField
						label={t('admin.confirm_password')}
						type="password"
						autocomplete="new-password"
						bind:value={pw2}
						readonly={!canPassword}
						validate={() => pwError}
						testid="setup-pw2"
					/>
				</Fields>
				<div>
					<Button
						type="submit"
						icon={KeyRound}
						busy={pwBusy}
						disabled={!canPassword || !pw1 || pw1 !== pw2}
						testid="setup-set-password">{t('admin.set_password')}</Button
					>
				</div>
			</form>
		</Section>
	{:else if step === 'internet'}
		<Section title={t('setup.internet.title')} description={t('setup.internet.help')}>
			{#if hasWan}
				<Form bind:valid>
					<Fields>
						<Select
							label={t('setup.internet.type')}
							uci="network.wan.proto"
							options={protoOptions}
							onchange={setWanProto}
							description={['dhcp', 'static'].includes(wanProto)
								? t(`setup.internet.${wanProto}_help`)
								: undefined}
							testid="setup-wan-proto"
						/>
						<ProtoFields iface="wan" fields={wanFields} />
					</Fields>
				</Form>
			{:else}
				<Alert>{t('setup.internet.no_wan')}</Alert>
			{/if}
		</Section>
	{:else if step === 'wifi'}
		<Form bind:valid class="flex flex-col gap-5">
			{#each radios as radio (radio)}
				{@const ap = apOf(radio)}
				{@const band = uci.get('wireless', radio, 'band')}
				<Section
					title={t('setup.wifi.radio', {
						radio,
						band: t(
							`setup.wifi.band.${['2g', '5g', '6g', '60g'].includes(String(band)) ? band : 'other'}`,
						),
					})}
					testid="setup-radio-{radio}"
				>
					<Toggle
						label={t('setup.wifi.enable')}
						checked={apEnabled(radio)}
						readonly={!session.canWriteUci('wireless')}
						onchange={(on) => setApEnabled(radio, on)}
						testid="setup-wifi-enable-{radio}"
					/>
					{#if ap && apEnabled(radio)}
						<Fields>
							<TextField
								label={t('wireless.ssid')}
								uci="wireless.{ap}.ssid"
								validate={ssidError}
								testid="setup-wifi-ssid-{radio}"
							/>
							<Select
								label={t('wireless.encryption')}
								uci="wireless.{ap}.encryption"
								options={wifiEncryptions(band).map((e) => ({
									value: e,
									label: encryptionLabel(e),
								}))}
								testid="setup-wifi-encryption-{radio}"
							/>
							<TextField
								label={t('wireless.key')}
								uci="wireless.{ap}.key"
								type="password"
								autocomplete="new-password"
								validate={keyError}
								testid="setup-wifi-key-{radio}"
							/>
							<TextField
								label={t('wireless.country')}
								uci="wireless.{radio}.country"
								validate={countryError}
								description={t('wireless.country_help')}
								testid="setup-wifi-country-{radio}"
							/>
						</Fields>
					{/if}
				</Section>
			{/each}
		</Form>
	{:else if step === 'time'}
		<Section title={t('setup.time.title')} description={t('setup.time.help')}>
			<Form bind:valid>
				<Fields>
					<TextField
						label={t('general.hostname')}
						uci="system.{sys}.hostname"
						validate={validators.all(validators.required, validators.hostname)}
						testid="setup-hostname"
					/>
					{#if zoneOptions.length}
						<Select
							label={t('general.timezone')}
							uci="system.{sys}.zonename"
							options={zoneOptions}
							placeholder={String(uci.get('system', sys, 'zonename') ?? 'UTC')}
							onchange={setZone}
							testid="setup-zonename"
						/>
					{/if}
				</Fields>
			</Form>
		</Section>
	{:else if step === 'review'}
		<Section title={t('setup.review.title')} description={t('setup.review.help')}>
			{#if uci.totalChanges === 0}
				<p data-testid="setup-no-changes">{t('setup.review.nothing')}</p>
			{:else}
				<ChangeList changes={uci.changes} pending={uci.pending} />
				<Alert>{t('setup.review.rollback', { seconds: ctx.apply?.timeout ?? 90 })}</Alert>
			{/if}
			<div aria-live="polite" data-testid="setup-apply-status">
				{#if applying}
					{@const progress =
						uci.apply.phase === 'confirming' && uci.apply.remaining
							? t('ui.apply.confirming', { seconds: uci.apply.remaining })
							: t('ui.apply.applying')}
					<p class="text-sm">{progress}</p>
					<Loading label={progress} />
				{/if}
			</div>
		</Section>
	{:else if step === 'done'}
		<Section title={t('setup.done.title')} testid="setup-done">
			<p>{t('setup.done.text')}</p>
			<div>
				<Button kind="primary" onclick={leave}>{t('setup.done.overview')}</Button>
			</div>
		</Section>
	{/if}

	{#if loaded && step !== 'done'}
		<div class="flex flex-wrap justify-between gap-2">
			<Button
				icon={ChevronLeft}
				disabled={index === 0 || applying}
				onclick={() => go(-1)}
				testid="setup-back">{t('setup.back')}</Button
			>
			{#if step === 'review'}
				<Button
					kind="primary"
					icon={CircleCheck}
					disabled={applying}
					onclick={uci.totalChanges ? apply : () => (step = 'done')}
					testid="setup-apply"
					>{uci.totalChanges ? t('setup.review.apply') : t('setup.review.finish')}</Button
				>
			{:else}
				<Button kind="primary" disabled={blocked} onclick={() => go(1)} testid="setup-next"
					>{t('setup.next')}<ChevronRight size={16} aria-hidden="true" /></Button
				>
			{/if}
		</div>
	{/if}
</Page>
