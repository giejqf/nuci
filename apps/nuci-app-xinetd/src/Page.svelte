<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Services → Xinetd: service state and the socket-activated services (uci xinetd). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		asList,
		Badge,
		DynamicList,
		Fields,
		getNuciContext,
		ListField,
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
		type SelectOption,
		type ServiceAction,
		type Validator,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { getStatus, runService, type XinetdStatus } from './api';
	import * as x from './xinetd';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;

	let status = $state<XinetdStatus | null>(null);
	let busy = $state(false);
	let error = $state('');

	const writable = $derived(host.uci.canWrite('xinetd'));
	const { all, required } = validators;

	const options = (values: readonly string[]): SelectOption[] =>
		values.map((v) => ({ value: v, label: v }));
	const get = (id: string, option: string) => String(uci.get('xinetd', id, option) ?? '');
	const flags = (id: string) => asList(uci.get('xinetd', id, 'flags'));

	/** xinetd tells services apart by id, which defaults to the name. */
	const uniqueId =
		(id: string): Validator =>
		(v) => {
			const own = v || get(id, 'name');
			return own &&
				uci
					.sections('xinetd', 'service')
					.some((s) => s['.name'] !== id && (s.id || s.name || s['.name']) === own)
				? 'app.xinetd.id_taken'
				: null;
		};

	async function refresh() {
		try {
			status = await getStatus(host);
			error = '';
		} catch (e) {
			error = String((e as Error).message ?? e);
		}
	}

	onMount(() => {
		host.uci.load('xinetd').catch((e) => (error = String((e as Error).message ?? e)));
		return poll(refresh, 3000);
	});

	async function run(action: ServiceAction) {
		busy = true;
		try {
			await runService(host, action);
			await refresh();
		} catch (e) {
			toasts.error(String((e as Error).message ?? e));
		} finally {
			busy = false;
		}
	}
</script>

{#if !writable}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('app.xinetd.subtitle')}>
	{#if status}
		<ServiceControls
			testid="xinetd"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-xinetd', 'write')}
			busy={busy || uci.busy || status.job.running}
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#each status?.instances ?? [] as inst (inst.name)}
					{#if inst.pid}<Badge mono>{t('app.xinetd.pid', { pid: inst.pid })}</Badge>{/if}
				{/each}
			{/snippet}
		</ServiceControls>
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if uci.isLoaded('xinetd')}
	<Section title={t('app.xinetd.services')} description={t('app.xinetd.services_help')}>
		<SectionList
			config="xinetd"
			type="service"
			testid="xinetd-services"
			columns={[
				{
					option: 'name',
					label: t('app.xinetd.name'),
					format: (name, id) => String(name || id),
				},
				{
					option: 'port',
					label: t('app.xinetd.listens'),
					mono: true,
					format: (port, id) =>
						`${get(id, 'protocol') || 'tcp'} ${x.address(get(id, 'bind'), String(port || get(id, 'name') || id))}`,
				},
				{
					option: 'server',
					label: t('app.xinetd.runs'),
					mono: true,
					format: (server, id) =>
						get(id, 'type').includes('INTERNAL')
							? 'INTERNAL'
							: String(server || get(id, 'redirect') || '—'),
				},
				{
					option: 'disable',
					label: t('app.xinetd.enabled'),
					format: (v) => t(v === 'yes' ? 'app.xinetd.no' : 'app.xinetd.yes'),
				},
			]}
			defaults={{
				disable: 'no',
				type: 'UNLISTED',
				protocol: 'tcp',
				socket_type: 'stream',
				wait: 'no',
				user: 'root',
			}}
			addLabel={t('app.xinetd.add_service')}
			editTitle={t('app.xinetd.edit_service')}
			empty={t('app.xinetd.no_services')}
			editor={service}
		/>
	</Section>
{/if}

{#snippet service(id: string)}
	{@const at = `xinetd.${id}`}
	{@const type = get(id, 'type')}
	<Fields>
		<TextField
			label={t('app.xinetd.name')}
			uci="{at}.name"
			validate={all(required, x.serviceName)}
			description={type === 'INTERNAL' ? t('app.xinetd.name_internal') : undefined}
			testid="xinetd-name"
		/>
		<Toggle
			label={t('app.xinetd.enabled')}
			uci="{at}.disable"
			on="no"
			off="yes"
			default={true}
			testid="xinetd-enabled"
		/>
		<Select
			label={t('app.xinetd.type')}
			uci="{at}.type"
			options={[
				{ value: 'UNLISTED', label: t('app.xinetd.type_unlisted') },
				{ value: '', label: t('app.xinetd.type_listed') },
				{ value: 'INTERNAL', label: t('app.xinetd.type_internal') },
			]}
			testid="xinetd-type"
		/>
		{#if type !== 'INTERNAL'}
			<TextField
				label={t('app.xinetd.port')}
				uci="{at}.port"
				validate={type === 'UNLISTED' ? all(required, validators.port) : validators.port}
				testid="xinetd-port"
			/>
		{/if}
		<TextField
			label={t('app.xinetd.id')}
			uci="{at}.id"
			validate={all(x.serviceName, uniqueId(id))}
			description={t('app.xinetd.id_help')}
			testid="xinetd-id"
		/>
		<Select
			label={t('app.xinetd.protocol')}
			uci="{at}.protocol"
			options={[
				{ value: 'tcp', label: 'TCP' },
				{ value: 'udp', label: 'UDP' },
			]}
			validate={type === 'UNLISTED' ? required : undefined}
		/>
		<Select
			label={t('app.xinetd.socket_type')}
			uci="{at}.socket_type"
			options={options(['stream', 'dgram', 'raw', 'seqpacket'])}
			validate={required}
			description={t('app.xinetd.socket_help')}
		/>
		<TextField
			label={t('app.xinetd.bind')}
			uci="{at}.bind"
			validate={validators.ipaddr}
			placeholder="127.0.0.1"
			testid="xinetd-bind"
		/>
		<Toggle
			label={t('app.xinetd.ipv6')}
			checked={flags(id).includes('IPv6')}
			readonly={!writable}
			onchange={(on) => uci.set('xinetd', id, 'flags', x.withIpv6(flags(id), on))}
			testid="xinetd-ipv6"
		/>
		{#if type !== 'INTERNAL'}
			<TextField
				label={t('app.xinetd.server')}
				uci="{at}.server"
				validate={get(id, 'redirect') ? x.serverPath : all(required, x.serverPath)}
				placeholder="/usr/bin/check_mk_agent"
				testid="xinetd-server"
			/>
			<TextField
				label={t('app.xinetd.server_args')}
				uci="{at}.server_args"
				validate={x.serverArgs}
				testid="xinetd-args"
			/>
			<TextField
				label={t('app.xinetd.redirect')}
				uci="{at}.redirect"
				validate={x.redirect}
				placeholder="127.0.0.1:8080"
				description={t('app.xinetd.redirect_help')}
			/>
		{/if}
		<TextField
			label={t('app.xinetd.user')}
			uci="{at}.user"
			validate={type === 'INTERNAL' ? x.userName : all(required, x.userName)}
			placeholder="nobody"
		/>
		<Select
			label={t('app.xinetd.wait')}
			uci="{at}.wait"
			options={[
				{ value: 'no', label: t('app.xinetd.wait_no') },
				{ value: 'yes', label: t('app.xinetd.wait_yes') },
			]}
			validate={required}
		/>
		<TextField
			label={t('app.xinetd.instances')}
			uci="{at}.instances"
			validate={x.instances}
			placeholder="UNLIMITED"
		/>
		<TextField
			label={t('app.xinetd.cps')}
			uci="{at}.cps"
			validate={x.cps}
			placeholder="50 10"
			description={t('app.xinetd.cps_help')}
		/>
		<DynamicList
			label={t('app.xinetd.only_from')}
			uci="{at}.only_from"
			validate={x.client}
			placeholder="192.168.1.0/24"
			description={t('app.xinetd.only_from_help')}
		/>
		<DynamicList
			label={t('app.xinetd.no_access')}
			uci="{at}.no_access"
			validate={x.client}
			placeholder="192.168.1.66"
		/>
		<TextField
			label={t('app.xinetd.access_times')}
			uci="{at}.access_times"
			validate={x.accessTimes}
			placeholder="08:00-18:00"
			description={t('app.xinetd.access_times_help')}
		/>
		<ListField
			label={t('app.xinetd.log_on_success')}
			uci="{at}.log_on_success"
			options={options(x.LOG_ON_SUCCESS)}
		/>
		<ListField
			label={t('app.xinetd.log_on_failure')}
			uci="{at}.log_on_failure"
			options={options(x.LOG_ON_FAILURE)}
		/>
		<ListField
			label={t('app.xinetd.flags')}
			values={x.otherFlags(flags(id))}
			options={options(x.FLAGS)}
			readonly={!writable}
			onchange={(v) => uci.set('xinetd', id, 'flags', x.withOtherFlags(flags(id), v))}
			testid="xinetd-flags"
		/>
	</Fields>
{/snippet}
