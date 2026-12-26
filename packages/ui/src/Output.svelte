<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Read-only text from the router: command output, generated files, reports. -->
<script lang="ts">
	import { t } from '@nuci/i18n';

	interface Props {
		text: string;
		/** Accessible name of the scrollable region. */
		label: string;
		empty?: string;
		/** Off for tables and other text whose columns matter: scrolls sideways instead. */
		wrap?: boolean;
		testid?: string;
	}
	let { text, label, empty, wrap = true, testid }: Props = $props();
</script>

<!-- Scrollable region: focusable so keyboard users can scroll it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<pre
	class="bg-base-200 rounded-box max-h-[65vh] min-w-0 overflow-auto p-3 font-mono text-xs leading-relaxed {wrap
		? 'wrap-anywhere whitespace-pre-wrap'
		: 'whitespace-pre'}"
	role="region"
	tabindex="0"
	aria-label={label}
	data-testid={testid}>{text || (empty ?? t('ui.table.empty'))}</pre>
