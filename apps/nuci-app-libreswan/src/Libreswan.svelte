<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Libreswan IPsec: engine, tunnels and proposals (uci libreswan). -->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import { Play, Plus, Square } from '@lucide/svelte';
	import {
		Alert,
		asList,
		asString,
		Badge,
		Button,
		DataTable,
		Fields,
		formatBytes,
		formatDuration,
		getNuciContext,
		Loading,
		Modal,
		poll,
		Rule,
		Section,
		SectionList,
		type ServiceAction,
		ServiceControls,
		Tabs,
		toasts,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { libreswanApi, type Status, type Tunnel } from './api';
	import Setting from './Setting.svelte';
	import {
		conflict,
		flag,
		LIMITS,
		nameOk,
		rowOf,
		schema,
		valueOf,
		words,
		type Group,
		type Row,
	} from './validate';

	let { host }: { host: HostContext } = $props();
	const uci = getNuciContext().uci;
	const api = $derived(libreswanApi(host));
	const C = 'libreswan';
	const canEdit = $derived(host.uci.canWrite(C));
	const canRun = $derived(host.hasAccess('nuci-app-libreswan', 'write'));

	let status = $state<Status | null>(null);
	let error = $state('');
	let loadError = $state('');
	let busy = $state(false);
	let tab = $state('status');
	let leaving = $state('');
	let confirmOpen = $state(false);

	const loaded = $derived(uci.isLoaded(C));
	const working = $derived(busy || uci.busy || !!status?.job.running);
	const proposals = $derived(uci.sections(C, 'crypto_proposal').map((s) => s['.name']));
	const bindings = $derived((status?.bindings ?? []).map((b) => b.name));
	const saved = $derived(new Set((status?.tunnels ?? []).map((r) => r.id)));

	const message = (e: unknown) => String((e as Error).message ?? e);

	async function refresh() {
		try {
			status = await api.status();
			error = '';
		} catch (e) {
			error = message(e);
		}
	}

	onMount(() => {
		host.uci.load(C).catch((e: unknown) => (loadError = message(e)));
		// Each status runs two commands inside rpcd, which serves every other page too.
		return poll(refresh, 5000);
	});

	async function act(call: () => Promise<unknown>) {
		busy = true;
		try {
			await call();
			await refresh();
		} catch (e) {
			toasts.error(message(e));
		} finally {
			busy = false;
		}
	}
	const run = (action: ServiceAction) => act(() => api.service(action));

	function disconnect() {
		confirmOpen = false;
		void act(() => api.tunnel(leaving, 'down'));
	}

	/** A section as the rules see it: with the defaults of what is not set. */
	const rowFor = (group: Group, id: string): Row =>
		rowOf(
			id,
			group,
			Object.fromEntries(
				schema
					.filter((f) => f.group === group)
					.map((f) => [f.key, valueOf(f, uci.get(C, id, f.key))]),
			),
		);
	const rows = $derived([
		...proposals.map((id) => rowFor('crypto_proposal', id)),
		...uci.sections(C, 'tunnel').map((s) => rowFor('tunnel', s['.name'])),
	]);
	const value = (group: Group, id: string, key: string) =>
		asString(rowFor(group, id).values[key]);

	/** Options that have no effect with the others as they are stay out of the way. */
	function applies(id: string, key: string): boolean {
		const at = (k: string) => value('tunnel', id, k);
		if (key === 'psk') return at('authby') === 'secret';
		if (key === 'left') return !at('left_interface');
		if (key === 'rekeymargin') return flag(at('rekey')) === '1';
		if (key === 'dpdaction') return at('dpddelay') !== '0';
		if (key === 'dpdtimeout') return at('dpddelay') !== '0' && flag(at('ikev2')) !== '1';
		if (key === 'interface') return !!at('interface') || bindings.length > 0;
		if (key === 'update_peeraddr') return !!at('interface');
		return true;
	}
	const namesFor = (kind: string) =>
		kind === 'references'
			? proposals
			: kind === 'binding'
				? bindings
				: (status?.networks ?? []);

	const nameRule = (group: 'tunnel' | 'crypto_proposal') => (v: string) =>
		uci.sections(C, group).length >= LIMITS[group]
			? 'lswan.limit'
			: nameOk(v)
				? null
				: 'lswan.err_name';

	const inUse = (id: string) =>
		uci
			.sections(C, 'tunnel')
			.filter((s) =>
				['ike', 'phase2alg'].some((k) => asList(uci.get(C, s['.name'], k)).includes(id)),
			)
			.map((s) => s['.name']);

	const stateOf = (r: Tunnel) =>
		r.connected ? 'connected' : r.phase1 ? 'negotiating' : 'disconnected';
	const networks = (r: Tunnel) =>
		[r.leftsubnets, r.rightsubnets]
			.map((n) => n.join(', ') || t('lswan.host_only'))
			.join(' → ');
	const algorithms = (id: string) =>
		['encryption_algorithm', 'hash_algorithm', 'dh_group']
			.map((k) => words(value('crypto_proposal', id, k)).join(', ') || '—')
			.join(' / ');
</script>

{#snippet stateBadge(state: string)}
	<Badge
		kind={state === 'connected' ? 'success' : state === 'negotiating' ? 'warning' : 'neutral'}
		>{t(`lswan.state_${state}`)}</Badge
	>
{/snippet}

{#if !canEdit}<Alert>{t('ui.readonly')}</Alert>{/if}
{#if loadError || error}<Alert kind="error">{loadError || error}</Alert>{/if}

<Section title={t('ui.service.title')} description={t('lswan.help')}>
	{#if status}
		<ServiceControls
			testid="lswan"
			running={status.running}
			enabled={status.boot}
			canControl={canRun}
			busy={working}
			blocked={status.issues.length > 0}
			rc={status.job.rc}
			onaction={run}
		/>
		{#if status.native_running && !status.running}
			<Alert testid="lswan-native">{t('lswan.native_running')}</Alert>
		{/if}
		{#if status.issues.length}
			<Alert kind="warning" testid="lswan-issues">
				<p>{t('lswan.issues')}</p>
				<ul class="list-disc pl-5">
					{#each status.issues as issue, i (i)}
						<li>
							{#if issue.id}{issue.id}, {t(`lswan.field_${issue.field}`)}:{/if}
							{t(`lswan.issue_${issue.code}`)}
						</li>
					{/each}
				</ul>
			</Alert>
		{/if}
		{#if status.truncated}<Alert>{t('lswan.truncated')}</Alert>{/if}
	{:else if !error}
		<Loading />
	{/if}
</Section>

<Tabs
	bind:active={tab}
	tabs={['status', 'tunnels', 'proposals', 'globals'].map((id) => ({
		id,
		label: t(`lswan.tab_${id}`),
	}))}
>
	{#snippet children(active)}
		{#if active === 'status'}
			<Section title={t('lswan.connections')} description={t('lswan.connections_help')}>
				<DataTable
					testid="lswan-status-table"
					rows={status?.tunnels ?? []}
					rowKey={(r) => r.name}
					empty={t('lswan.no_tunnels')}
					columns={[
						{ key: 'name', label: t('lswan.column_name') },
						{ key: 'state', label: t('lswan.column_state'), value: stateOf },
						{
							key: 'networks',
							label: t('lswan.column_subnets'),
							mono: true,
							value: networks,
						},
						{ key: 'tx', label: t('lswan.column_tx'), align: 'right' },
						{ key: 'rx', label: t('lswan.column_rx'), align: 'right' },
						{ key: 'uptime', label: t('lswan.column_uptime'), align: 'right' },
					]}
				>
					{#snippet cell(r, c)}
						{#if c.key === 'state'}{@render stateBadge(stateOf(r))}
						{:else if c.key === 'networks'}{networks(r)}
						{:else if c.key === 'tx' || c.key === 'rx'}{formatBytes(r[c.key])}
						{:else if c.key === 'uptime'}
							{r.connected ? formatDuration(r.uptime) : '—'}
						{:else}
							{r.name}
							<span class="text-base-content/70 block font-mono text-xs"
								>{r.right}</span
							>
						{/if}
					{/snippet}
				</DataTable>
			</Section>
		{:else if !loaded}
			{#if !loadError}<Section title={t(`lswan.tab_${active}`)}><Loading /></Section>{/if}
		{:else if active === 'tunnels'}
			<Section title={t('lswan.tab_tunnels')} description={t('lswan.tunnels_help')}>
				<SectionList
					config={C}
					type="tunnel"
					testid="lswan-tunnels"
					addLabel={t('lswan.add_tunnel')}
					editTitle={t('lswan.tunnel')}
					empty={t('lswan.no_tunnels')}
					named={{
						label: t('lswan.field_id'),
						description: t('lswan.id_help'),
						validate: nameRule('tunnel'),
					}}
					columns={[
						{ option: '.name', label: t('lswan.field_id') },
						{
							option: 'right',
							label: t('lswan.column_remote'),
							mono: true,
							format: (_, id) => value('tunnel', id, 'right'),
						},
						{
							option: 'auto',
							label: t('lswan.field_auto'),
							format: (_, id) => t(`lswan.option_${value('tunnel', id, 'auto')}`),
						},
						{
							option: 'authby',
							label: t('lswan.field_authby'),
							format: (_, id) => t(`lswan.option_${value('tunnel', id, 'authby')}`),
						},
					]}
				>
					{#snippet rowActions(id)}
						{#if canRun}
							<Button
								kind="ghost"
								size="xs"
								icon={Play}
								label={t('lswan.connect', { name: id })}
								disabled={working ||
									!status?.running ||
									!saved.has(id) ||
									status.issues.length > 0}
								onclick={() => act(() => api.tunnel(id, 'up'))}
								testid="lswan-up-{id}"
							/>
							<Button
								kind="ghost"
								size="xs"
								icon={Square}
								label={t('lswan.disconnect', { name: id })}
								disabled={working || !status?.running || !saved.has(id)}
								onclick={() => {
									leaving = id;
									confirmOpen = true;
								}}
								testid="lswan-down-{id}"
							/>
						{/if}
					{/snippet}
					{#snippet editor(id)}
						<Fields>
							{#each schema.filter((f) => f.group === 'tunnel') as f (f.key)}
								{#if applies(id, f.key)}
									<Setting field={f} section={id} names={namesFor(f.kind)} />
								{/if}
							{/each}
						</Fields>
						<Rule
							error={conflict(rowFor('tunnel', id), rows, bindings)}
							testid="lswan-conflict"
						/>
					{/snippet}
				</SectionList>
			</Section>
		{:else if active === 'proposals'}
			<Section title={t('lswan.tab_proposals')} description={t('lswan.proposals_help')}>
				<SectionList
					config={C}
					type="crypto_proposal"
					testid="lswan-proposals"
					addLabel={t('lswan.add_proposal')}
					editTitle={t('lswan.proposal')}
					empty={t('lswan.no_proposals')}
					named={{
						label: t('lswan.field_id'),
						description: t('lswan.id_help'),
						validate: nameRule('crypto_proposal'),
					}}
					defaults={{
						encryption_algorithm: ['aes128'],
						hash_algorithm: ['sha256'],
						dh_group: ['modp2048'],
					}}
					canRemove={(id) =>
						inUse(id).length
							? t('lswan.in_use', { name: id, tunnels: inUse(id).join(', ') })
							: null}
					columns={[
						{ option: '.name', label: t('lswan.field_id') },
						{
							option: 'encryption_algorithm',
							label: t('lswan.algorithms'),
							mono: true,
							format: (_, id) => algorithms(id),
						},
					]}
				>
					{#snippet editor(id)}
						<Fields>
							{#each schema.filter((f) => f.group === 'crypto_proposal') as f (f.key)}
								<Setting field={f} section={id} />
							{/each}
						</Fields>
						<Rule
							error={conflict(rowFor('crypto_proposal', id), rows, bindings)}
							testid="lswan-conflict"
						/>
					{/snippet}
				</SectionList>
			</Section>
		{:else}
			<Section title={t('lswan.tab_globals')} description={t('lswan.globals_help')}>
				{#if uci.getSection(C, 'globals')}
					<Fields>
						{#each schema.filter((f) => f.group === 'globals') as f (f.key)}
							<Setting field={f} section="globals" names={namesFor(f.kind)} />
						{/each}
					</Fields>
				{:else}
					<Alert>{t('lswan.no_globals')}</Alert>
					{#if canEdit}
						<div>
							<Button
								icon={Plus}
								onclick={() => uci.add(C, 'libreswan', 'globals')}
								testid="lswan-add-globals">{t('lswan.create_globals')}</Button
							>
						</div>
					{/if}
				{/if}
			</Section>
		{/if}
	{/snippet}
</Tabs>

<Modal
	bind:open={confirmOpen}
	title={t('lswan.disconnect', { name: leaving })}
	testid="lswan-confirm"
>
	<p>{t('lswan.disconnect_text')}</p>
	{#snippet actions()}
		<Button kind="ghost" onclick={() => (confirmOpen = false)}>{t('ui.cancel')}</Button>
		<Button kind="danger" onclick={disconnect} testid="lswan-confirm-down"
			>{t('lswan.disconnect_now')}</Button
		>
	{/snippet}
</Modal>
