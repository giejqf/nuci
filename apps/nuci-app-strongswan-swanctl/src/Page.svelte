<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → strongSwan IPsec: connections, tunnels and proposals (uci ipsec). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		Alert,
		Badge,
		Button,
		getNuciContext,
		Loading,
		poll,
		Section,
		SectionList,
		ServiceControls,
		Tabs,
		toasts,
		type ServiceAction,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { missingPackages } from './algorithms';
	import { strongswanApi, type StrongSwanStatus } from './api';
	import Connections from './Connections.svelte';
	import General from './General.svelte';
	import ProposalFields from './ProposalFields.svelte';
	import RemoteFields from './RemoteFields.svelte';
	import { list, proposalOf, proposalText } from './settings';
	import TunnelFields from './TunnelFields.svelte';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(strongswanApi(host));

	let status = $state<StrongSwanStatus | null>(null);
	let error = $state('');
	let busy = $state(false);

	const message = (e: unknown) => String((e as Error).message ?? e);
	const text = (id: string, option: string) => String(uci.get('ipsec', id, option) ?? '');
	const isOn = (id: string) =>
		['1', 'yes', 'on', 'true', 'enabled'].includes(text(id, 'enabled'));
	const remotes = $derived(uci.sections('ipsec', 'remote').map((s) => s['.name']));
	const idle = $derived(uci.isLoaded('ipsec') && !remotes.some(isOn));
	const packages = $derived([
		...new Set(
			uci
				.sections('ipsec', 'crypto_proposal')
				.flatMap((s) =>
					missingPackages(proposalOf(uci, s['.name']), status?.plugins ?? []),
				),
		),
	]);

	/** Whether a remote or a tunnel refers to this entry. */
	const inUse = (option: 'tunnel' | 'crypto_proposal', name: string) =>
		['remote', 'tunnel'].some((type) =>
			uci.sections('ipsec', type).some((s) => list(s[option]).includes(name)),
		);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load('ipsec').catch((e) => (error = message(e)));
		return poll(refresh, 4000);
	});

	async function run(action: ServiceAction) {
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

{#if !host.uci.canWrite('ipsec')}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if error}<Alert kind="error">{error}</Alert>{/if}

<Section
	title={t('ui.service.title')}
	description={t('app.strongswan.help')}
	testid={status ? 'strongswan-ready' : undefined}
>
	{#if status}
		<ServiceControls
			testid="strongswan"
			running={status.running}
			enabled={status.enabled}
			installed={status.installed}
			canControl={host.hasAccess('nuci-app-strongswan-swanctl', 'write')}
			busy={busy || uci.busy || status.job.running}
			reload
			rc={status.job.rc}
			onaction={run}
		>
			{#snippet badges()}
				{#if status?.version}<Badge mono testid="strongswan-version"
						>{status.version.daemon} {status.version.version}</Badge
					>{/if}
			{/snippet}
		</ServiceControls>
		{#each status.messages as line (line)}
			<Alert kind={line.startsWith('ERROR') ? 'error' : 'warning'}>{line}</Alert>
		{/each}
		{#if packages.length}
			<Alert kind="warning" testid="strongswan-packages"
				>{t('app.strongswan.packages', { names: packages.join(', ') })}</Alert
			>
		{/if}
		{#if idle}<Alert>{t('app.strongswan.idle')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

{#if status && uci.isLoaded('ipsec')}
	{@const st = status}
	<Tabs
		tabs={['remotes', 'tunnels', 'proposals', 'general', 'status'].map((id) => ({
			id,
			label: t(`app.strongswan.tab_${id}`),
		}))}
	>
		{#snippet children(tab)}
			{#if tab === 'remotes'}
				<Section
					title={t('app.strongswan.remotes')}
					description={t('app.strongswan.remotes_help')}
				>
					<SectionList
						config="ipsec"
						type="remote"
						testid="strongswan-remotes"
						columns={[
							{ option: '.name', label: t('app.strongswan.name') },
							{
								option: 'gateway',
								label: t('app.strongswan.gateway'),
								mono: true,
								format: (v) => String(v ?? '—'),
							},
							{
								option: 'tunnel',
								label: t('app.strongswan.tunnels'),
								format: (v) => list(v).join(', ') || '—',
							},
							{ option: 'enabled', label: t('app.strongswan.state') },
						]}
						named={{ label: t('app.strongswan.name'), placeholder: 'office' }}
						defaults={{
							enabled: '1',
							authentication_method: 'psk',
							keyexchange: 'ikev2',
						}}
						addLabel={t('app.strongswan.remote_add')}
						editor={remoteEditor}
					>
						{#snippet cell(column, id)}
							{#if column.option !== 'enabled'}
								{column.format?.(uci.get('ipsec', id, column.option), id) ?? id}
							{:else if !isOn(id)}
								<Badge>{t('app.strongswan.off')}</Badge>
							{:else if st.sas.some((sa) => sa.name === id && sa.state === 'ESTABLISHED')}
								<Badge kind="success">{t('app.strongswan.connected')}</Badge>
							{:else}
								<Badge>{t('app.strongswan.not_connected')}</Badge>
							{/if}
						{/snippet}
					</SectionList>
				</Section>
			{:else if tab === 'tunnels'}
				<Section
					title={t('app.strongswan.tunnels')}
					description={t('app.strongswan.tunnels_help')}
				>
					<SectionList
						config="ipsec"
						type="tunnel"
						testid="strongswan-tunnels"
						columns={[
							{ option: '.name', label: t('app.strongswan.name') },
							{
								option: 'local_subnet',
								label: t('app.strongswan.local_subnet'),
								mono: true,
								format: (v) => list(v).join(', ') || '—',
							},
							{
								option: 'remote_subnet',
								label: t('app.strongswan.remote_subnet'),
								mono: true,
								format: (v) => list(v).join(', ') || '—',
							},
						]}
						named={{ label: t('app.strongswan.name'), placeholder: 'office_lan' }}
						addLabel={t('app.strongswan.tunnel_add')}
						canRemove={(id) =>
							inUse('tunnel', id) ? t('app.strongswan.in_use') : null}
						editor={tunnelEditor}
					/>
				</Section>
			{:else if tab === 'proposals'}
				<Section
					title={t('app.strongswan.proposals')}
					description={t('app.strongswan.proposals_help')}
				>
					<SectionList
						config="ipsec"
						type="crypto_proposal"
						testid="strongswan-proposals"
						columns={[
							{ option: '.name', label: t('app.strongswan.name') },
							{
								option: 'is_esp',
								label: t('app.strongswan.used_for'),
								format: (v) =>
									t(
										v === '1'
											? 'app.strongswan.for_esp'
											: 'app.strongswan.for_ike',
									),
							},
							{
								option: 'encryption_algorithm',
								label: t('app.strongswan.algorithms'),
								format: (_, id) => proposalText(proposalOf(uci, id)),
							},
						]}
						named={{ label: t('app.strongswan.name'), placeholder: 'ike_modern' }}
						defaults={{
							is_esp: '0',
							encryption_algorithm: 'aes256gcm128',
							prf_algorithm: 'prfsha384',
							dh_group: 'curve25519',
						}}
						addLabel={t('app.strongswan.proposal_add')}
						canRemove={(id) =>
							inUse('crypto_proposal', id) ? t('app.strongswan.in_use') : null}
						editor={proposalEditor}
					/>
				</Section>
			{:else if tab === 'general'}
				{#if uci.sections('ipsec', 'ipsec').length}
					<General networks={st.networks} />
				{:else}
					<Section
						title={t('app.strongswan.general')}
						description={t('app.strongswan.no_general')}
					>
						<div>
							<Button
								disabled={!host.uci.canWrite('ipsec')}
								onclick={() => uci.add('ipsec', 'ipsec')}
								testid="strongswan-general-add"
								>{t('app.strongswan.general_add')}</Button
							>
						</div>
					</Section>
				{/if}
			{:else}
				<Connections status={st} />
			{/if}
		{/snippet}
	</Tabs>
{/if}

{#snippet remoteEditor(id: string)}<RemoteFields {id} />{/snippet}
{#snippet tunnelEditor(id: string)}<TunnelFields {id} />{/snippet}
{#snippet proposalEditor(id: string)}
	<ProposalFields {id} plugins={status?.plugins ?? []} />
{/snippet}
