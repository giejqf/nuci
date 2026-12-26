<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → p910nd: print server state and the printers it serves (uci p910nd). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asString,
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
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { p910ndApi, type Action, type Status } from './api';
	import { devicePath, freePort, ieeeCommands, ieeeProduct, PORTS } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(p910ndApi(host));

	let status = $state<Status | null>(null);
	let busy = $state(false);
	let error = $state('');

	const message = (e: unknown) => String((e as Error).message ?? e);
	const devices = $derived(status?.devices ?? []);

	/** A printer that is switched off has no device file, and p910nd skips it. */
	function deviceText(device: string): string {
		return status && device.startsWith('/dev/') && !devices.includes(device)
			? t('p910nd.device_missing', { device })
			: device || '—';
	}

	function addressOptions(current: string) {
		const known = (status?.addresses ?? []).map((a) => ({
			value: a.address,
			label: `${a.address} (${a.iface})`,
		}));
		return [
			{ value: '', label: t('p910nd.any_ip') },
			...known,
			...(current && !known.some((o) => o.value === current)
				? [{ value: current, label: current }]
				: []),
		];
	}

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('p910nd').catch((e) => (error = message(e)));
		return poll(refresh, 3000);
	});

	async function run(action: Action) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
</script>

{#if !host.uci.canWrite('p910nd')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('p910nd.help')}>
	{#if status}
		<ServiceControls
			testid="p910nd"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-p910nd', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		/>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('p910nd')}
	<Section title={t('p910nd.printers_title')}>
		<SectionList
			config="p910nd"
			type="p910nd"
			testid="p910nd-printers"
			columns={[
				{
					option: 'device',
					label: t('p910nd.device'),
					mono: true,
					format: (v) => deviceText(asString(v)),
				},
				{
					option: 'port',
					label: t('p910nd.port'),
					mono: true,
					format: (v) => String(9100 + Number(asString(v) || 0)),
				},
				{
					option: 'bind',
					label: t('p910nd.bind'),
					format: (v) => asString(v) || t('p910nd.any_ip'),
				},
				{
					option: 'mdns',
					label: t('p910nd.mdns_column'),
					format: (v, id) =>
						asString(v) === '1'
							? asString(uci.get('p910nd', id, 'mdns_ty')) || t('p910nd.yes')
							: t('p910nd.no'),
				},
				{
					option: 'enabled',
					label: t('p910nd.enabled'),
					format: (v) => t(asString(v) === '1' ? 'p910nd.yes' : 'p910nd.no'),
				},
			]}
			defaults={{
				enabled: '1',
				device: devices[0] ?? '/dev/usb/lp0',
				port: freePort(
					uci
						.sections('p910nd', 'p910nd')
						.map((s) => asString(uci.get('p910nd', s['.name'], 'port'))),
				),
				bidirectional: '1',
			}}
			addLabel={t('p910nd.add_title')}
			editTitle={t('p910nd.printer')}
			empty={t('p910nd.printers_empty')}
			editor={printer}
		/>
	</Section>
{/if}

{#snippet printer(id: string)}
	{@const at = `p910nd.${id}`}
	<Fields>
		<TextField
			label={t('p910nd.device')}
			uci="{at}.device"
			validate={validators.all(validators.required, devicePath)}
			placeholder="/dev/usb/lp0"
			suggestions={devices.map((d) => ({ value: d, label: d }))}
			description={devices.length
				? t('p910nd.device_found', { names: devices.join(', ') })
				: t('p910nd.device_none')}
			testid="p910nd-device"
		/>
		<Select
			label={t('p910nd.port')}
			uci="{at}.port"
			options={PORTS.map((n) => ({ value: n, label: String(9100 + Number(n)) }))}
			placeholder="9100"
			testid="p910nd-port"
		/>
		<Select
			label={t('p910nd.bind')}
			uci="{at}.bind"
			options={addressOptions(asString(uci.get('p910nd', id, 'bind')))}
			testid="p910nd-bind"
		/>
		<Toggle label={t('p910nd.enabled')} uci="{at}.enabled" testid="p910nd-enabled" />
		<Toggle
			label={t('p910nd.bidirectional')}
			uci="{at}.bidirectional"
			description={t('p910nd.bidirectional_hint')}
			testid="p910nd-bidi"
		/>
		<Toggle
			label={t('p910nd.runas_root')}
			uci="{at}.runas_root"
			description={t('p910nd.runas_root_hint')}
			testid="p910nd-root"
		/>
		<Toggle
			label={t('p910nd.mdns')}
			uci="{at}.mdns"
			description={t('p910nd.mdns_hint')}
			testid="p910nd-mdns"
		/>
	</Fields>
	{#if uci.get('p910nd', id, 'mdns') === '1'}
		<Fields>
			<TextField
				label={t('p910nd.mdns_ty')}
				uci="{at}.mdns_ty"
				validate={validators.required}
				placeholder="HP Color LaserJet CP2025dn"
				testid="p910nd-mdns-ty"
			/>
			<TextField
				label={t('p910nd.mdns_note')}
				uci="{at}.mdns_note"
				placeholder={t('p910nd.mdns_note_example')}
			/>
			<TextField
				label={t('p910nd.mdns_mfg')}
				uci="{at}.mdns_mfg"
				placeholder="Hewlett-Packard"
			/>
			<TextField label={t('p910nd.mdns_mdl')} uci="{at}.mdns_mdl" placeholder="CP2025dn" />
			<TextField
				label={t('p910nd.mdns_product')}
				uci="{at}.mdns_product"
				validate={ieeeProduct}
				placeholder="(HP Color LaserJet CP2025dn)"
				testid="p910nd-mdns-product"
			/>
			<TextField
				label={t('p910nd.mdns_cmd')}
				uci="{at}.mdns_cmd"
				validate={ieeeCommands}
				placeholder="PCL,PS,PDF"
				testid="p910nd-mdns-cmd"
			/>
		</Fields>
	{/if}
{/snippet}
