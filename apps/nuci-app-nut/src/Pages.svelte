<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- NUT's own web pages (nut-web-cgi). They have no daemon: "running" is published. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Button,
		Fields,
		getNuciContext,
		Section,
		SectionList,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import { ExternalLink } from '@lucide/svelte';
	import type { Services, Status } from './api';
	import Service from './Service.svelte';
	import { remoteHost, text, upsRef } from './validate';

	let { status, services }: { status: Status; services: Services } = $props();
	const uci = getNuciContext().uci;
	const { all, port, required } = validators;

	const hosts = $derived(uci.sections('nut_cgi', 'host'));
	const upsset = $derived(uci.sections('nut_cgi', 'upsset')[0]?.['.name']);
</script>

<Service
	target="cgi"
	{status}
	{services}
	running={status.cgi.published}
	enabled={status.cgi.enabled}
	blocked={!hosts.length}
	description={t('nut.pages_help')}
>
	{#if status.cgi.published}
		<Button kind="ghost" icon={ExternalLink} href="/cgi-bin/nut/upsstats.cgi" external
			>{t('nut.open_pages')}</Button
		>
	{/if}
</Service>

<Section title={t('nut.pages_hosts')}>
	<SectionList
		config="nut_cgi"
		type="host"
		testid="nut-cgi"
		columns={[
			{ option: 'displayname', label: t('nut.displayname') },
			{ option: 'upsname', label: t('nut.ups_name') },
			{
				option: 'hostname',
				label: t('nut.server'),
				mono: true,
				format: (v, id) => `${v ?? 'localhost'}:${uci.get('nut_cgi', id, 'port') ?? 3493}`,
			},
		]}
		defaults={{ hostname: 'localhost' }}
		addLabel={t('nut.add_target')}
		editTitle={t('nut.target')}
		empty={t('nut.no_targets')}
		editor={target}
	/>
	{#if upsset}
		<Fields>
			<Toggle
				label={t('nut.upsset')}
				description={t('nut.upsset_help')}
				uci="nut_cgi.{upsset}.enable"
				testid="nut-cgi-upsset"
			/>
		</Fields>
		{#if ['1', 'on', 'true', 'yes'].includes(String(uci.get('nut_cgi', upsset, 'enable')))}
			<Alert kind="warning">{t('nut.upsset_warning')}</Alert>
		{/if}
	{/if}
</Section>

{#snippet target(id: string)}
	{@const at = `nut_cgi.${id}`}
	<Fields>
		<TextField
			label={t('nut.ups_name')}
			uci="{at}.upsname"
			validate={all(required, upsRef)}
			placeholder="ups"
			testid="nut-cgi-upsname"
		/>
		<TextField
			label={t('nut.displayname')}
			uci="{at}.displayname"
			validate={all(required, text)}
			testid="nut-cgi-display"
		/>
		<TextField
			label={t('nut.server')}
			description={t('nut.host_help')}
			uci="{at}.hostname"
			validate={all(required, remoteHost)}
			placeholder="localhost"
			testid="nut-cgi-host"
		/>
		<TextField
			label={t('nut.port')}
			uci="{at}.port"
			validate={port}
			placeholder="3493"
			testid="nut-cgi-port"
		/>
	</Fields>
{/snippet}
