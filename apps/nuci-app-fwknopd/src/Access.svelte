<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { getNuciContext, TextField, Select, Toggle, validators } from '@nuci/ui';
	import { fwknopdApi } from './api';
	import { addresses, ports, key } from './validate';
	let { host, section }: { host: HostContext; section: string } = $props();
	const uci = getNuciContext().uci,
		api = $derived(fwknopdApi(host));
	let keyChoice = $state(''),
		hmacChoice = $state(''),
		busy = $state(false),
		error = $state(''),
		svg = $state('');
	const keyKind = $derived(
			keyChoice || (uci.get('fwknopd', section, 'KEY_BASE64') ? 'KEY_BASE64' : 'KEY'),
		),
		hmacKind = $derived(
			hmacChoice ||
				(uci.get('fwknopd', section, 'HMAC_KEY_BASE64') ? 'HMAC_KEY_BASE64' : 'HMAC_KEY'),
		);
	const field = (option: string) => `fwknopd.${section}.${option}`,
		value = (option: string) => String(uci.get('fwknopd', section, option) ?? '');
	function choose(kind: string, hmac: boolean) {
		if (hmac) {
			hmacChoice = kind;
			uci.set('fwknopd', section, kind === 'HMAC_KEY' ? 'HMAC_KEY_BASE64' : 'HMAC_KEY', null);
		} else {
			keyChoice = kind;
			uci.set('fwknopd', section, kind === 'KEY' ? 'KEY_BASE64' : 'KEY', null);
		}
		svg = '';
	}
	async function generate() {
		busy = true;
		error = '';
		try {
			const keys = await api.genkey();
			keyChoice = 'KEY_BASE64';
			hmacChoice = 'HMAC_KEY_BASE64';
			for (const [name, value] of Object.entries(keys))
				uci.set('fwknopd', section, name, value);
			uci.set('fwknopd', section, 'KEY', null);
			uci.set('fwknopd', section, 'HMAC_KEY', null);
			svg = '';
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
	async function qr() {
		busy = true;
		error = '';
		try {
			svg = (await api.qr(keyKind, value(keyKind), hmacKind, value(hmacKind))).svg;
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
</script>

{#if error}<p role="alert" class="text-error">{error}</p>{/if}
<TextField
	label={t('fwknopd.source')}
	uci={field('SOURCE')}
	validate={(v) => addresses(v, true)}
	testid="fwknopd-source"
/>
<TextField
	label={t('fwknopd.destination')}
	uci={field('DESTINATION')}
	validate={(v) => addresses(v)}
	description={t('fwknopd.address_help')}
/>
<Select
	label={t('fwknopd.key_type')}
	value={keyKind}
	options={['KEY', 'KEY_BASE64'].map((value) => ({ value, label: t(`fwknopd.${value}`) }))}
	readonly={!host.uci.canWrite('fwknopd')}
	onchange={(v) => choose(v, false)}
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
	label={t('fwknopd.hmac_type')}
	value={hmacKind}
	options={['HMAC_KEY', 'HMAC_KEY_BASE64'].map((value) => ({
		value,
		label: t(`fwknopd.${value}`),
	}))}
	readonly={!host.uci.canWrite('fwknopd')}
	onchange={(v) => choose(v, true)}
/>
<TextField
	label={t('fwknopd.hmac_key')}
	type="password"
	autocomplete="new-password"
	uci={field(hmacKind)}
	validate={(v) => key(v, hmacKind === 'HMAC_KEY_BASE64', true)}
	testid="fwknopd-hmac"
/>
<p>{t('fwknopd.key_help')}</p>
<div class="flex gap-2 flex-wrap my-3">
	<button
		type="button"
		class="btn btn-sm"
		disabled={busy ||
			!host.uci.canWrite('fwknopd') ||
			!host.hasAccess('nuci-app-fwknopd', 'write')}
		onclick={generate}
		data-testid="fwknopd-genkey">{t('fwknopd.genkey')}</button
	><button
		type="button"
		class="btn btn-sm"
		disabled={busy ||
			!!key(value(keyKind), keyKind === 'KEY_BASE64', false) ||
			!!key(value(hmacKind), hmacKind === 'HMAC_KEY_BASE64', true)}
		onclick={qr}
		data-testid="fwknopd-qr">{t('fwknopd.qr')}</button
	>
</div>
{#if svg}<p>{t('fwknopd.qr_secret')}</p>
	<img
		src={`data:image/svg+xml;base64,${svg}`}
		alt={t('fwknopd.qr_alt')}
		width="320"
		height="320"
		data-testid="fwknopd-qr-image"
	/>{/if}
<TextField
	label={t('fwknopd.open_ports')}
	uci={field('OPEN_PORTS')}
	validate={ports}
	description={t('fwknopd.ports_help')}
	testid="fwknopd-open-ports"
/>
<TextField label={t('fwknopd.restrict_ports')} uci={field('RESTRICT_PORTS')} validate={ports} />
<TextField
	label={t('fwknopd.timeout')}
	uci={field('FW_ACCESS_TIMEOUT')}
	validate={validators.integer(1, 86400)}
	placeholder="30"
	testid="fwknopd-timeout"
/>
<Toggle label={t('fwknopd.require_source')} uci={field('REQUIRE_SOURCE_ADDRESS')} on="Y" off="N" />
<Toggle
	label={t('fwknopd.command_exec')}
	uci={field('ENABLE_CMD_EXEC')}
	on="Y"
	off="N"
	description={t('fwknopd.command_help')}
/>
