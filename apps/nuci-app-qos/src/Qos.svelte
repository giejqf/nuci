<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → QoS: bandwidth per interface and rules that assign traffic to classes (uci qos). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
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
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { qosApi, type Status } from './api';
	import { comment, connbytes, portsFor, speed } from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(qosApi(host));

	let status = $state<Status | null>(null);
	let error = $state('');
	let busy = $state(false);

	const names = (values: string[]) => values.map((v) => ({ value: v, label: v }));
	const text = (section: string, option: string) => String(uci.get('qos', section, option) ?? '');
	const isOn = (section: string) =>
		!['0', 'no', 'off', 'false'].includes(text(section, 'enabled'));

	/** Interfaces the kernel shapes now, by device ("eth1", "ifb0"). */
	const devices = $derived([
		...new Set(
			(status?.active_qdiscs ?? []).flatMap((line) => /\bdev (\S+)/.exec(line)?.[1] ?? []),
		),
	]);
	const idle = $derived(
		uci.isLoaded('qos') && !uci.sections('qos', 'interface').some((s) => isOn(s['.name'])),
	);
	const groups = $derived(
		names([
			...new Set(['Default', ...uci.sections('qos', 'classgroup').map((s) => s['.name'])]),
		]),
	);
	const classes = $derived(
		names([
			...new Set([
				'Priority',
				'Express',
				'Normal',
				'Bulk',
				...uci
					.sections('qos', 'class')
					.map((s) => s['.name'])
					.filter((name) => !name.endsWith('_down')),
			]),
		]),
	);

	/** Hosts the DHCP server knows. */
	const hosts = $derived(
		(status?.hosts ?? []).map((h) => ({
			value: h.ip,
			label: h.hostname ? `${h.hostname} (${h.ip})` : h.ip,
		})),
	);

	/** What a rule matches, e.g. "UDP · 192.168.1.50 → any · 51820". */
	function match(id: string): string {
		const src = text(id, 'srchost');
		const dst = text(id, 'dsthost');
		const port = ['ports', 'srcports', 'dstports', 'portrange']
			.map((option) => text(id, option))
			.find((v) => v !== '');
		const bytes = text(id, 'connbytes');
		return (
			[
				text(id, 'proto').toUpperCase(),
				src || dst ? `${src || t('qos.any')} → ${dst || t('qos.any')}` : '',
				port ? t('qos.match_ports', { ports: port.replaceAll(',', ', ') }) : '',
				bytes ? t('qos.match_bytes', { range: bytes }) : '',
			]
				.filter((part) => part !== '')
				.join(' · ') || t('qos.any')
		);
	}

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('qos').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 4000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await api.service(action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

{#if !host.uci.canWrite('qos')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('qos.help')} testid="qos-ready">
	{#if status}
		<ServiceControls
			testid="qos"
			running={devices.length > 0}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-qos', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#each devices as device (device)}<Badge mono>{device}</Badge>{/each}
			{/snippet}
		</ServiceControls>
		{#if idle}<Alert>{t('qos.idle')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('qos')}
	<Section title={t('qos.ifaces_title')} description={t('qos.ifaces_help')}>
		<SectionList
			config="qos"
			type="interface"
			testid="qos-ifaces"
			columns={[
				{
					option: 'enabled',
					key: 'name',
					label: t('qos.iface'),
					format: (_, id) => id,
				},
				{
					option: 'enabled',
					label: t('qos.state'),
					format: (_, id) => t(isOn(id) ? 'qos.on' : 'qos.off'),
				},
				{
					option: 'download',
					label: t('qos.download'),
					format: (v) => (v ? String(v) : t('qos.unlimited')),
				},
				{ option: 'upload', label: t('qos.upload'), format: (v) => String(v ?? 128) },
			]}
			named={{
				label: t('qos.iface'),
				options: names(status?.networks ?? []),
			}}
			defaults={{ enabled: '1', classgroup: 'Default' }}
			addLabel={t('qos.iface_add')}
			editTitle={t('qos.iface')}
			empty={t('qos.ifaces_empty')}
			editor={iface}
		/>
	</Section>

	<Section title={t('qos.rules_title')} description={t('qos.rules_help')}>
		<SectionList
			config="qos"
			type="classify"
			testid="qos-rules"
			movable
			columns={[
				{ option: 'target', label: t('qos.target') },
				{
					option: 'srchost',
					label: t('qos.match'),
					format: (_, id) => match(id),
				},
				{ option: 'comment', label: t('qos.comment') },
			]}
			defaults={{ target: 'Normal' }}
			addLabel={t('qos.rule_add')}
			editTitle={t('qos.rule')}
			empty={t('qos.rules_empty')}
			editor={rule}
		/>
	</Section>
{/if}

{#snippet iface(id: string)}
	{@const at = `qos.${id}`}
	<Fields>
		<Toggle
			label={t('qos.enabled')}
			uci="{at}.enabled"
			default={true}
			testid="qos-iface-enabled"
		/>
		<Select
			label={t('qos.classgroup')}
			uci="{at}.classgroup"
			options={groups}
			placeholder="Default"
		/>
		<TextField
			label={t('qos.download')}
			description={t('qos.speed_help')}
			uci="{at}.download"
			validate={speed}
			testid="qos-iface-down"
		/>
		<TextField
			label={t('qos.upload')}
			description={t('qos.speed_help')}
			uci="{at}.upload"
			placeholder="128"
			validate={speed}
			testid="qos-iface-up"
		/>
		<Toggle
			label={t('qos.overhead')}
			description={t('qos.overhead_help')}
			uci="{at}.overhead"
		/>
		<!-- The generator treats any value as set, also 0: off removes the option. -->
		<Toggle
			label={t('qos.halfduplex')}
			description={t('qos.halfduplex_help')}
			uci="{at}.halfduplex"
			off=""
			testid="qos-iface-halfduplex"
		/>
	</Fields>
{/snippet}

{#snippet rule(id: string)}
	{@const at = `qos.${id}`}
	<Fields>
		<Select
			label={t('qos.target')}
			description={t('qos.target_help')}
			uci="{at}.target"
			options={classes}
			validate={validators.required}
			testid="qos-rule-target"
		/>
		<Select
			label={t('qos.proto')}
			uci="{at}.proto"
			options={[
				{ value: '', label: t('qos.any') },
				{ value: 'tcp', label: 'TCP' },
				{ value: 'udp', label: 'UDP' },
				{ value: 'icmp', label: 'ICMP' },
				{ value: 'esp', label: 'ESP' },
				{ value: 'gre', label: 'GRE' },
			]}
			testid="qos-rule-proto"
		/>
		<TextField
			label={t('qos.srchost')}
			uci="{at}.srchost"
			placeholder="192.168.1.50"
			suggestions={hosts}
			validate={validators.ipOrCidr}
			testid="qos-rule-src"
		/>
		<TextField
			label={t('qos.dsthost')}
			uci="{at}.dsthost"
			placeholder="203.0.113.0/24"
			suggestions={hosts}
			validate={validators.ipOrCidr}
			testid="qos-rule-dst"
		/>
		<TextField
			label={t('qos.ports')}
			description={t('qos.ports_help')}
			uci="{at}.ports"
			placeholder="22,53,5000-6000"
			validate={portsFor(text(id, 'proto'))}
			testid="qos-rule-ports"
		/>
		<TextField
			label={t('qos.connbytes')}
			description={t('qos.connbytes_help')}
			uci="{at}.connbytes"
			placeholder="0-1000000"
			validate={connbytes}
			testid="qos-rule-bytes"
		/>
		<TextField
			label={t('qos.comment')}
			uci="{at}.comment"
			validate={comment}
			testid="qos-rule-comment"
		/>
	</Fields>
{/snippet}
