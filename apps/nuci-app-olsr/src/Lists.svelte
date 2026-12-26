<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Interfaces, announced networks and plugins of both daemons. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		asList,
		Badge,
		DynamicList,
		Fields,
		getNuciContext,
		ListField,
		Section,
		SectionList,
		Select,
		TextField,
		Toggle,
		validators,
	} from '@nuci/ui';
	import type { Target } from './api';
	import { DAEMONS, hasPort, isOn, pluginDefaults, pluginName } from './config';
	import * as v from './validate';

	interface Props {
		kind: string;
		networks: string[];
		plugins: string[];
		/** `networks` and `plugins` are known. */
		ready: boolean;
	}
	let { kind, networks, plugins, ready }: Props = $props();
	const uci = getNuciContext().uci;
	const { all, required, integer, port, ipaddr, ipv6 } = validators;

	const get = (cfg: Target, id: string, option: string) => String(uci.get(cfg, id, option) ?? '');
	const oneNetwork = (values: string[]) => (values.length ? null : 'validate.required');
	const enabled = { option: 'ignore', label: t('olsr.enabled') };

	function chooseLibrary(cfg: Target, id: string, library: string) {
		const defaults = pluginDefaults(cfg, library);
		for (const option of ['port', 'accept', 'hosts_file', 'services_file'])
			uci.set(cfg, id, option, defaults[option] ?? null);
	}
</script>

{#snippet state(cfg: Target, id: string)}
	{@const off = isOn(get(cfg, id, 'ignore'))}
	<Badge kind={off ? 'neutral' : 'success'}>{t(off ? 'olsr.off' : 'olsr.on')}</Badge>
{/snippet}

{#snippet enable(cfg: Target, id: string)}
	<Toggle label={t('olsr.enabled')} uci="{cfg}.{id}.ignore" on="0" off="1" default={true} />
{/snippet}

{#each DAEMONS as { cfg, title } (cfg)}
	{#if kind === 'interfaces'}
		<Section title={t(title)} description={t('olsr.interfaces_help')}>
			<SectionList
				config={cfg}
				type="Interface"
				testid="olsr-{cfg}-ifaces"
				columns={[
					{
						option: 'interface',
						label: t('olsr.networks'),
						format: (value) => asList(value).join(', ') || '—',
					},
					{
						option: 'Mode',
						label: t('olsr.col_mode'),
						format: (value) => String(value || 'mesh'),
					},
					{
						option: 'Weight',
						label: t('olsr.iface_weight'),
						format: (value) => String(value || t('olsr.automatic')),
					},
					enabled,
				]}
				addLabel={t('olsr.iface_add')}
				editTitle={t('olsr.iface_edit')}
				empty={t('olsr.iface_none')}
			>
				{#snippet cell(column, id)}
					{#if column.option === 'ignore'}{@render state(cfg, id)}
					{:else}{column.format?.(uci.get(cfg, id, column.option), id)}{/if}
				{/snippet}
				{#snippet editor(id)}
					<Fields>
						<ListField
							label={t('olsr.networks')}
							uci="{cfg}.{id}.interface"
							options={networks.map((n) => ({ value: n, label: n }))}
							validate={oneNetwork}
							testid="olsr-iface-net"
						/>
						{@render enable(cfg, id)}
						<Select
							label={t('olsr.col_mode')}
							uci="{cfg}.{id}.Mode"
							default="mesh"
							options={[
								{ value: 'mesh', label: t('olsr.mode_mesh') },
								{ value: 'ether', label: t('olsr.mode_ether') },
								{ value: 'silent', label: t('olsr.mode_silent') },
							]}
							testid="olsr-iface-mode"
						/>
						<TextField
							label={t('olsr.iface_weight')}
							uci="{cfg}.{id}.Weight"
							type="number"
							validate={integer(0, 65535)}
							placeholder={t('olsr.automatic')}
							description={t('olsr.iface_weight_help')}
						/>
					</Fields>
				{/snippet}
			</SectionList>
		</Section>
	{:else if kind === 'hna'}
		<Section
			title={t(title)}
			description={t(cfg === 'olsrd6' ? 'olsr.hna_help6' : 'olsr.hna_help')}
		>
			<SectionList
				config={cfg}
				type={cfg === 'olsrd6' ? 'Hna6' : 'Hna4'}
				testid="olsr-{cfg}-hna"
				columns={[
					{ option: 'netaddr', label: t('olsr.hna_netaddr'), mono: true },
					cfg === 'olsrd6'
						? { option: 'prefix', label: t('olsr.hna_prefix'), mono: true }
						: { option: 'netmask', label: t('olsr.hna_netmask'), mono: true },
					enabled,
				]}
				defaults={cfg === 'olsrd6' ? { prefix: '64' } : { netmask: '255.255.255.0' }}
				addLabel={t('olsr.hna_add')}
				editTitle={t('olsr.hna_edit')}
				empty={t('olsr.hna_none')}
			>
				{#snippet cell(column, id)}
					{#if column.option === 'ignore'}{@render state(cfg, id)}
					{:else}{get(cfg, id, column.option) || '—'}{/if}
				{/snippet}
				{#snippet editor(id)}
					<Fields>
						{#if cfg === 'olsrd6'}
							<TextField
								label={t('olsr.hna_netaddr')}
								uci="{cfg}.{id}.netaddr"
								validate={all(required, ipv6)}
								placeholder="2001:db8:22::"
								testid="olsr-hna-net"
							/>
							<TextField
								label={t('olsr.hna_prefix')}
								uci="{cfg}.{id}.prefix"
								type="number"
								validate={all(required, integer(0, 128))}
								testid="olsr-hna-prefix"
							/>
						{:else}
							<TextField
								label={t('olsr.hna_netaddr')}
								uci="{cfg}.{id}.netaddr"
								validate={all(required, v.networkOf(get(cfg, id, 'netmask')))}
								placeholder="10.22.0.0"
								testid="olsr-hna-net"
							/>
							<TextField
								label={t('olsr.hna_netmask')}
								uci="{cfg}.{id}.netmask"
								validate={all(required, v.netmask)}
								placeholder="255.255.255.0"
								testid="olsr-hna-mask"
							/>
						{/if}
						{@render enable(cfg, id)}
					</Fields>
				{/snippet}
			</SectionList>
		</Section>
	{:else}
		<Section title={t(title)} description={t('olsr.plugins_help')}>
			<SectionList
				config={cfg}
				type="LoadPlugin"
				testid="olsr-{cfg}-plugins"
				columns={[
					{
						option: 'library',
						label: t('olsr.plugin'),
						format: (value) => pluginName(String(value ?? '')) || '—',
					},
					{ option: 'port', label: t('olsr.plugin_port'), mono: true },
					{ option: 'accept', label: t('olsr.plugin_accept'), mono: true },
					enabled,
				]}
				addLabel={t('olsr.plugin_add')}
				editTitle={t('olsr.plugin_edit')}
				empty={t('olsr.plugin_none')}
			>
				{#snippet cell(column, id)}
					{@const library = get(cfg, id, 'library')}
					{#if column.option !== 'ignore'}
						{column.format?.(uci.get(cfg, id, column.option), id) ??
							(get(cfg, id, column.option) || '—')}
					{:else if ready && library && !plugins.includes(library) && !isOn(get(cfg, id, 'ignore'))}
						<Badge kind="warning">{t('olsr.not_installed')}</Badge>
					{:else}{@render state(cfg, id)}{/if}
				{/snippet}
				{#snippet editor(id)}
					{@const library = get(cfg, id, 'library')}
					<Fields>
						<Select
							label={t('olsr.plugin')}
							uci="{cfg}.{id}.library"
							options={plugins.map((p) => ({ value: p, label: pluginName(p) }))}
							validate={required}
							description={library || undefined}
							onchange={(value) => chooseLibrary(cfg, id, value)}
							testid="olsr-plug-lib"
						/>
						{@render enable(cfg, id)}
						{#if hasPort(library)}
							<TextField
								label={t('olsr.plugin_port')}
								uci="{cfg}.{id}.port"
								type="number"
								validate={port}
								placeholder={pluginDefaults(cfg, library).port}
								testid="olsr-plug-port"
							/>
							<TextField
								label={t('olsr.plugin_accept')}
								uci="{cfg}.{id}.accept"
								validate={ipaddr}
								placeholder={pluginDefaults(cfg, library).accept}
								description={t(
									cfg === 'olsrd6'
										? 'olsr.plugin_accept_help6'
										: 'olsr.plugin_accept_help4',
								)}
								testid="olsr-plug-accept"
							/>
						{:else if pluginName(library) === 'nameservice'}
							<DynamicList
								label={t('olsr.plugin_names')}
								uci="{cfg}.{id}.name"
								validate={v.meshName}
								placeholder="roof-node"
								description={t('olsr.plugin_names_help')}
							/>
							<DynamicList
								label={t('olsr.plugin_offers')}
								uci="{cfg}.{id}.service"
								validate={v.service}
								placeholder="http://10.22.0.1:80/|tcp|Wiki"
								description={t('olsr.plugin_offers_help')}
							/>
							<TextField
								label={t('olsr.plugin_suffix')}
								uci="{cfg}.{id}.suffix"
								validate={v.suffix}
								placeholder=".olsr"
							/>
							<TextField
								label={t('olsr.plugin_hosts')}
								uci="{cfg}.{id}.hosts_file"
								validate={v.path}
								placeholder="/var/run/hosts_olsr"
							/>
							<TextField
								label={t('olsr.plugin_services')}
								uci="{cfg}.{id}.services_file"
								validate={v.path}
								placeholder="/var/run/services_olsr"
							/>
						{/if}
					</Fields>
				{/snippet}
			</SectionList>
		</Section>
	{/if}
{/each}
