<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Alert, Fields, getNuciContext, Select, validators } from '@nuci/ui';
	import {
		AEAD,
		CIPHERS,
		GROUPS,
		HASHES,
		isAead,
		isInsecure,
		missingPackages,
		PRFS,
	} from './algorithms';
	import { algorithms, proposalOf } from './settings';

	let { id, plugins }: { id: string; plugins: string[] } = $props();
	const uci = getNuciContext().uci;
	const proposal = $derived(proposalOf(uci, id));
	const aead = $derived(isAead(proposal.encryption));
	const missing = $derived(missingPackages(proposal, plugins));
	const insecure = $derived(
		[proposal.encryption, proposal.hash, proposal.group, proposal.prf].some(isInsecure),
	);

	/** The service does not start when a cipher with a built-in check also has a hash. */
	function cipher(name: string) {
		if (isAead(name)) uci.set('ipsec', id, 'hash_algorithm', null);
		else if (!proposal.hash) uci.set('ipsec', id, 'hash_algorithm', 'sha256');
	}
</script>

<div class="flex flex-col gap-3">
	<Fields>
		<Select
			label={t('app.strongswan.used_for')}
			description={t('app.strongswan.used_for_help')}
			uci="ipsec.{id}.is_esp"
			options={[
				{ value: '0', label: t('app.strongswan.for_ike') },
				{ value: '1', label: t('app.strongswan.for_esp') },
			]}
			testid="strongswan-proposal-use"
		/>
		<Select
			label={t('app.strongswan.encryption')}
			uci="ipsec.{id}.encryption_algorithm"
			options={algorithms([...AEAD, ...CIPHERS])}
			validate={validators.required}
			onchange={cipher}
			testid="strongswan-proposal-encryption"
		/>
		{#if !aead || proposal.hash}
			<Select
				label={t('app.strongswan.hash')}
				description={t('app.strongswan.hash_help')}
				uci="ipsec.{id}.hash_algorithm"
				options={[{ value: '', label: t('app.strongswan.none') }, ...algorithms(HASHES)]}
				validate={(v) =>
					aead && v
						? 'app.strongswan.err_hash_aead'
						: !aead && !v
							? 'validate.required'
							: null}
				testid="strongswan-proposal-hash"
			/>
		{/if}
		{#if !proposal.esp}
			<Select
				label={t('app.strongswan.prf')}
				description={t('app.strongswan.prf_help')}
				uci="ipsec.{id}.prf_algorithm"
				options={[
					...(aead ? [] : [{ value: '', label: t('app.strongswan.prf_same') }]),
					...algorithms(PRFS),
				]}
				validate={aead ? validators.required : undefined}
				testid="strongswan-proposal-prf"
			/>
		{/if}
		<Select
			label={t('app.strongswan.group')}
			description={proposal.esp ? t('app.strongswan.group_help') : undefined}
			uci="ipsec.{id}.dh_group"
			options={[
				...(proposal.esp ? [{ value: '', label: t('app.strongswan.none') }] : []),
				...algorithms(GROUPS),
			]}
			validate={proposal.esp ? undefined : validators.required}
			testid="strongswan-proposal-group"
		/>
	</Fields>
	{#if insecure}<Alert kind="warning">{t('app.strongswan.insecure_help')}</Alert>{/if}
	{#if missing.length}
		<Alert kind="warning">{t('app.strongswan.packages', { names: missing.join(', ') })}</Alert>
	{/if}
</div>
