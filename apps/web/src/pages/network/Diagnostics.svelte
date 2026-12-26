<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Diagnostics: ping, traceroute, nslookup (nuci.diag jobs, polled output). -->
<script lang="ts">
	import { Play } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { isRpcError, type JobStatus } from '@nuci/rpc';
	import {
		Alert,
		Badge,
		Button,
		errorText,
		Fields,
		Output,
		Page,
		Section,
		Select,
		TextField,
		validators,
	} from '@nuci/ui';
	import { rpc } from '../../lib/services';
	import { session } from '../../lib/session.svelte';
	import { hostOrAddress } from '../../lib/validate';

	let tool = $state<'ping' | 'traceroute' | 'nslookup'>('ping');
	let host = $state('openwrt.org');
	let family = $state('');
	let server = $state('');
	let job = $state<JobStatus | null>(null);
	let error = $state('');
	let running = $state(false);

	const hostError = $derived(host === '' ? 'validate.required' : hostOrAddress(host));

	async function run(e: SubmitEvent) {
		e.preventDefault();
		if (hostError) return;
		error = '';
		running = true;
		const fam = family === '4' ? 4 : family === '6' ? 6 : undefined;
		try {
			job =
				tool === 'ping'
					? await rpc.nuci.diag.ping(host, 4, fam)
					: tool === 'traceroute'
						? await rpc.nuci.diag.traceroute(host, fam)
						: await rpc.nuci.diag.nslookup(host, server || undefined);
			while (job.running) {
				await new Promise((r) => setTimeout(r, 1000));
				job = await rpc.nuci.diag.status();
			}
		} catch (err) {
			error = isRpcError(err) && err.code === 6 ? t('diag.busy') : errorText(err);
		} finally {
			running = false;
		}
	}
</script>

<Page title={t('diag.title')} description={t('diag.description')}>
	<Section>
		<form class="flex flex-col gap-3" onsubmit={run} data-testid="diag-form">
			<Fields columns={3}>
				<Select
					label={t('diag.tool')}
					bind:value={tool}
					options={['ping', 'traceroute', 'nslookup'].map((x) => ({
						value: x,
						label: t(`diag.tools.${x}`),
					}))}
					testid="diag-tool"
				/>
				<TextField
					label={t('diag.host')}
					bind:value={host}
					validate={() => hostError}
					testid="diag-host"
				/>
				{#if tool === 'nslookup'}
					<TextField
						label={t('diag.server')}
						bind:value={server}
						validate={validators.ipaddr}
						placeholder={t('diag.server_default')}
					/>
				{:else}
					<Select
						label={t('diag.family')}
						bind:value={family}
						options={[
							{ value: '', label: t('diag.auto') },
							{ value: '4', label: 'IPv4' },
							{ value: '6', label: 'IPv6' },
						]}
					/>
				{/if}
			</Fields>
			<div>
				<Button
					kind="primary"
					type="submit"
					icon={Play}
					busy={running}
					disabled={!!hostError ||
						(tool === 'nslookup' && !!validators.ipaddr(server)) ||
						!session.acl.canCall('nuci.diag', tool)}
					testid="diag-run">{t('diag.run')}</Button
				>
			</div>
		</form>
		{#if error}<Alert kind="error">{error}</Alert>{/if}
		{#if job}
			<div class="flex flex-col gap-2" aria-live="polite">
				<Output text={job.log || '…'} label={t('diag.output')} testid="diag-output" />
				{#if !job.running && job.rc != null}
					<div>
						<Badge kind={job.rc === 0 ? 'success' : 'warning'}
							>{t('diag.exit', { rc: job.rc })}</Badge
						>
					</div>
				{/if}
			</div>
		{/if}
	</Section>
</Page>
