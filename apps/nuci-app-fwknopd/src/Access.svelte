<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- One access entry: who may ask, with which keys, for which ports. -->
<script lang="ts">
	import { KeyRound, QrCode } from '@lucide/svelte';
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Fields,
		getNuciContext,
		Select,
		TextField,
		toasts,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { fwknopdApi } from './api';
	import { addresses, key, ports } from './validate';

	let { host, section }: { host: HostContext; section: string } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(fwknopdApi(host));
	const canControl = $derived(host.hasAccess('nuci-app-fwknopd', 'write'));
	const writable = $derived(host.uci.canWrite('fwknopd'));

	let keyChoice = $state('');
	let hmacChoice = $state('');
	let busy = $state(false);
	let svg = $state('');

	const value = (option: string) => String(uci.get('fwknopd', section, option) ?? '');
	const keyKind = $derived(keyChoice || (value('KEY_BASE64') ? 'KEY_BASE64' : 'KEY'));
	const hmacKind = $derived(
		hmacChoice || (value('HMAC_KEY_BASE64') ? 'HMAC_KEY_BASE64' : 'HMAC_KEY'),
	);
	const complete = $derived(
		!key(value(keyKind), keyKind === 'KEY_BASE64', false) &&
			!key(value(hmacKind), hmacKind === 'HMAC_KEY_BASE64', true),
	);
	const field = (option: string) => `fwknopd.${section}.${option}`;
	const kinds = (names: string[]) =>
		names.map((name) => ({
			value: name,
			label: t(name.endsWith('BASE64') ? 'fwknopd.base64' : 'fwknopd.plain'),
		}));

	/** fwknopd wants each key in exactly one of its two spellings. */
	function choose(kind: string, plain: 'KEY' | 'HMAC_KEY') {
		if (plain === 'KEY') keyChoice = kind;
		else hmacChoice = kind;
		uci.set('fwknopd', section, kind === plain ? `${plain}_BASE64` : plain, null);
		svg = '';
	}

	async function guard(work: () => Promise<unknown>) {
		busy = true;
		try {
			await work();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}

	const generate = () =>
		guard(async () => {
			const keys = await api.genkey();
			keyChoice = 'KEY_BASE64';
			hmacChoice = 'HMAC_KEY_BASE64';
			for (const [name, text] of Object.entries(keys))
				uci.set('fwknopd', section, name, text);
			uci.set('fwknopd', section, 'KEY', null);
			uci.set('fwknopd', section, 'HMAC_KEY', null);
			svg = '';
		});

	const showQr = () =>
		guard(async () => {
			svg = (await api.qr(keyKind, value(keyKind), hmacKind, value(hmacKind))).svg;
		});
</script>

<Fields>
	<TextField
		label={t('fwknopd.source')}
		description={t('fwknopd.source_help')}
		uci={field('SOURCE')}
		validate={(v) => addresses(v, true)}
		placeholder="ANY"
		testid="fwknopd-source"
	/>
	<TextField
		label={t('fwknopd.destination')}
		description={t('fwknopd.destination_help')}
		uci={field('DESTINATION')}
		validate={(v) => addresses(v)}
	/>
	<TextField
		label={t('fwknopd.encryption_key')}
		type="password"
		autocomplete="new-password"
		uci={field(keyKind)}
		validate={(v) => key(v, keyKind === 'KEY_BASE64', false)}
		testid="fwknopd-key"
	/>
	<Select
		label={t('fwknopd.key_type')}
		value={keyKind}
		options={kinds(['KEY', 'KEY_BASE64'])}
		readonly={!writable}
		onchange={(v) => choose(v, 'KEY')}
	/>
	<TextField
		label={t('fwknopd.hmac_key')}
		type="password"
		autocomplete="new-password"
		uci={field(hmacKind)}
		validate={(v) => key(v, hmacKind === 'HMAC_KEY_BASE64', true)}
		testid="fwknopd-hmac"
	/>
	<Select
		label={t('fwknopd.hmac_type')}
		value={hmacKind}
		options={kinds(['HMAC_KEY', 'HMAC_KEY_BASE64'])}
		readonly={!writable}
		onchange={(v) => choose(v, 'HMAC_KEY')}
	/>
</Fields>
{#if canControl}
	<div class="flex flex-wrap items-center gap-2 py-2">
		<Button icon={KeyRound} {busy} onclick={generate} testid="fwknopd-genkey"
			>{t('fwknopd.genkey')}</Button
		>
		<Button icon={QrCode} disabled={busy || !complete} onclick={showQr} testid="fwknopd-qr"
			>{t('fwknopd.qr')}</Button
		>
	</div>
{/if}
{#if svg}
	<Alert kind="warning">{t('fwknopd.qr_secret')}</Alert>
	<!-- eslint-disable-next-line nuci/no-component-classes -- scanners need the light background in both themes -->
	<div class="mx-auto w-full max-w-80 bg-white">
		<img
			class="w-full"
			src="data:image/svg+xml;base64,{svg}"
			alt={t('fwknopd.qr_alt')}
			data-testid="fwknopd-qr-image"
		/>
	</div>
{/if}
<Fields>
	<TextField
		label={t('fwknopd.open_ports')}
		description={t('fwknopd.ports_help')}
		uci={field('OPEN_PORTS')}
		validate={ports}
		placeholder="tcp/22"
		testid="fwknopd-open-ports"
	/>
	<TextField
		label={t('fwknopd.restrict_ports')}
		uci={field('RESTRICT_PORTS')}
		validate={ports}
		placeholder="tcp/80,tcp/443"
	/>
	<TextField
		label={t('fwknopd.timeout_seconds')}
		uci={field('FW_ACCESS_TIMEOUT')}
		validate={validators.integer(1, 86400)}
		placeholder="30"
		testid="fwknopd-timeout"
	/>
	<Toggle
		label={t('fwknopd.require_source')}
		description={t('fwknopd.require_source_help')}
		uci={field('REQUIRE_SOURCE_ADDRESS')}
		on="Y"
		off="N"
	/>
	<Toggle
		label={t('fwknopd.command_exec')}
		description={t('fwknopd.command_help')}
		uci={field('ENABLE_CMD_EXEC')}
		on="Y"
		off="N"
	/>
</Fields>
