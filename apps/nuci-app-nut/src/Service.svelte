<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The card of one of NUT's three init scripts. -->
<script lang="ts">
	import { t } from '@nuci/i18n';
	import { Section, ServiceControls } from '@nuci/ui';
	import type { Snippet } from 'svelte';
	import type { Services, Status, Target } from './api';

	interface Props {
		target: Target;
		status: Status;
		services: Services;
		running: boolean;
		enabled: boolean;
		description: string;
		/** Why the service would not start. */
		blocked?: boolean;
		children?: Snippet;
	}
	let { target, status, services, running, enabled, description, blocked, children }: Props =
		$props();

	const mine = $derived(status.job.command?.includes(`nut-${target} `) ?? false);
</script>

<Section title={t('ui.service.title')} {description}>
	<ServiceControls
		testid="nut-{target}"
		{running}
		{enabled}
		{blocked}
		canControl={services.canControl}
		busy={services.busy}
		rc={mine ? status.job.rc : null}
		onaction={(action) => services.run(target, action)}
		{children}
	/>
</Section>
