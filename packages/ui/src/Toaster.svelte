<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
	import { X } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { toasts } from './toast.svelte';

	let { avoidBottom = false }: { avoidBottom?: boolean } = $props();

	const cls = {
		info: 'alert-info',
		success: 'alert-success',
		warning: 'alert-warning',
		error: 'alert-error',
	};
</script>

<div
	class="toast toast-end z-50 {avoidBottom ? 'top-16 bottom-auto' : 'toast-bottom'}"
	aria-live="polite"
	aria-atomic="false"
>
	{#each toasts.items as toast (toast.id)}
		<div
			role={toast.kind === 'error' ? 'alert' : 'status'}
			class="alert {cls[toast.kind]} shadow-lg"
			data-testid="toast-{toast.kind}"
		>
			<span class="min-w-0 wrap-anywhere">{toast.message}</span>
			<button
				type="button"
				class="btn btn-ghost btn-circle btn-sm text-inherit"
				aria-label={t('ui.dismiss')}
				onclick={() => toasts.dismiss(toast.id)}
			>
				<X size={14} aria-hidden="true" />
			</button>
		</div>
	{/each}
</div>
