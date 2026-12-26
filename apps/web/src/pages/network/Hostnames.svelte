<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Network → Hostnames: local DNS records (dhcp `domain` sections). -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import {
		Alert,
		errorText,
		Fields,
		Loading,
		Page,
		Section,
		SectionList,
		TextField,
		validators,
	} from '@nuci/ui';
	import { onMount } from 'svelte';
	import { uci } from '../../lib/services';
	import { session } from '../../lib/session.svelte';

	let error = $state('');
	onMount(() => {
		uci.load('dhcp').catch((e) => (error = errorText(e)));
	});
</script>

<Page
	title={t('hostnames.title')}
	description={t('hostnames.description')}
	readonly={!session.canWriteUci('dhcp')}
>
	{#if error}<Alert kind="error">{error}</Alert>{/if}
	{#if uci.isLoaded('dhcp')}
		<Section>
			<SectionList
				config="dhcp"
				type="domain"
				testid="hostnames"
				addLabel={t('hostnames.add')}
				editTitle={t('hostnames.entry')}
				columns={[
					{ option: 'name', label: t('overview.col.hostname') },
					{ option: 'ip', mono: true, label: t('overview.col.address') },
				]}
			>
				{#snippet editor(s)}
					<Fields>
						<TextField
							label={t('overview.col.hostname')}
							uci="dhcp.{s}.name"
							validate={validators.all(validators.required, validators.hostname)}
							testid="hostname-name"
						/>
						<TextField
							label={t('overview.col.address')}
							uci="dhcp.{s}.ip"
							validate={validators.all(validators.required, validators.ipaddr)}
							testid="hostname-ip"
						/>
					</Fields>
				{/snippet}
			</SectionList>
		</Section>
	{:else if !error}
		<Loading />
	{/if}
</Page>
