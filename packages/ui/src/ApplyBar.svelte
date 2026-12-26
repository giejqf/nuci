<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Sticky bar for unsaved changes: review, revert, save, save & apply.
	Apply runs the rollback protocol (ADR-0002) and announces progress.
-->
<script lang="ts">
	import { CircleCheck, Clock, Undo2, ListChecks, Save, LoaderCircle } from '@lucide/svelte';
	import { t } from '@nuci/i18n';
	import { applyStaged } from './apply';
	import { errorText } from './errors';
	import ChangeList from './ChangeList.svelte';
	import { getNuciContext, hostStore } from './context';
	import { forms } from './form.svelte';
	import Modal from './Modal.svelte';
	import { toasts } from './toast.svelte';

	const ctx = getNuciContext();
	const uci = hostStore(ctx);
	let reviewing = $state(false);
	let saving = $state(false);

	// The bar outlives pages: a route change (e.g. browser back) closes the review.
	$effect(() => {
		const close = () => (reviewing = false);
		window.addEventListener('hashchange', close);
		return () => window.removeEventListener('hashchange', close);
	});

	const count = $derived(uci.totalChanges);
	const phase = $derived(uci.apply.phase);
	const busy = $derived(uci.busy || saving);
	const visible = $derived(count > 0 || uci.busy);
	const canSave = $derived(forms.valid && !busy);

	const status = $derived.by(() => {
		switch (phase) {
			case 'saving':
				return t('ui.apply.saving');
			case 'applying':
				return t('ui.apply.applying');
			case 'confirming':
				return uci.apply.remaining
					? t('ui.apply.confirming', { seconds: uci.apply.remaining })
					: t('ui.apply.waiting');
			default:
				return '';
		}
	});

	/**
	 * Fields never stage invalid text, but saving the rest would ignore what the
	 * user typed. Looks at the page itself: apps bundle their own form state.
	 */
	function pageValid(): boolean {
		const field = document.querySelector<HTMLElement>('main [data-uci][aria-invalid="true"]');
		if (!field) return true;
		reviewing = false;
		field.focus();
		toasts.error(t('ui.apply.invalid'));
		return false;
	}

	async function save() {
		if (!pageValid()) return;
		saving = true;
		try {
			await uci.save();
			toasts.success(t('ui.apply.saved'));
		} catch (e) {
			toasts.error(t('ui.apply.save_failed', { error: errorText(e) }));
		} finally {
			saving = false;
		}
	}

	async function apply(rollback = true) {
		if (!pageValid()) return;
		reviewing = false;
		await applyStaged(ctx, rollback);
	}

	async function revert() {
		reviewing = false;
		uci.revertLocal();
		try {
			if (uci.pendingCount) await uci.revertPending();
			toasts.info(t('ui.apply.reverted'));
		} catch (e) {
			toasts.error(errorText(e));
		}
	}
</script>

{#if visible}
	<div
		class="bg-base-100 border-base-300 sticky bottom-0 z-30 flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3 py-2 sm:px-4 sm:py-3 lg:px-6"
		data-testid="apply-bar"
	>
		<div
			class="flex min-w-0 grow basis-60 flex-wrap items-center gap-x-3 gap-y-1"
			aria-live="polite"
			aria-atomic="true"
			data-testid="apply-status"
		>
			{#if busy}
				<span class="flex min-w-0 items-start gap-2 text-sm font-medium">
					<LoaderCircle
						size={18}
						class="text-primary mt-px shrink-0 animate-spin"
						aria-hidden="true"
					/>{status}
				</span>
				{#if phase === 'confirming' && uci.apply.remaining}
					<progress
						class="progress progress-primary w-40"
						value={uci.apply.remaining}
						max={ctx.apply?.timeout ?? 90}
					></progress>
				{/if}
			{:else}
				<button
					type="button"
					class="badge badge-warning badge-soft h-auto min-h-7 gap-1 px-2 font-semibold"
					data-testid="apply-review"
					onclick={() => (reviewing = true)}
				>
					<Clock size={12} aria-hidden="true" />{t(
						count === 1 ? 'ui.apply.one' : 'ui.apply.count',
						{ count },
					)}
				</button>
			{/if}
		</div>
		<div
			class="grid w-full grid-cols-2 gap-2 max-sm:[&>.btn]:h-auto max-sm:[&>.btn]:min-h-10 max-sm:[&>.btn]:px-1 max-sm:[&>.btn]:text-xs sm:ml-auto sm:flex sm:w-auto sm:flex-wrap"
		>
			<button
				type="button"
				class="btn btn-ghost"
				disabled={busy}
				data-testid="apply-revert"
				onclick={revert}
			>
				<Undo2 size={16} aria-hidden="true" />{t('ui.apply.revert')}
			</button>
			<button type="button" class="btn" disabled={busy} onclick={() => (reviewing = true)}>
				<ListChecks size={16} aria-hidden="true" />{t('ui.apply.review')}
			</button>
			<button
				type="button"
				class="btn"
				disabled={!canSave || !uci.dirty}
				data-testid="apply-save"
				onclick={save}
			>
				<Save size={16} aria-hidden="true" />{t('ui.apply.save')}
			</button>
			<button
				type="button"
				class="btn btn-primary"
				disabled={!canSave || !ctx.apply}
				data-testid="apply-apply"
				onclick={() => apply(true)}
			>
				<CircleCheck size={16} aria-hidden="true" />{t('ui.apply.apply')}
			</button>
		</div>
	</div>
{/if}

<Modal bind:open={reviewing} title={t('ui.changes.title')} testid="apply-review-modal">
	<ChangeList changes={uci.changes} pending={uci.pending} />
	{#snippet actions()}
		<button type="button" class="btn btn-ghost" onclick={() => (reviewing = false)}
			>{t('ui.close')}</button
		>
		<button
			type="button"
			class="btn btn-warning btn-outline"
			disabled={!canSave}
			data-testid="apply-unchecked"
			onclick={() => apply(false)}
		>
			{t('ui.apply.unchecked')}
		</button>
		<button
			type="button"
			class="btn btn-primary"
			disabled={!canSave || !ctx.apply}
			onclick={() => apply(true)}
		>
			{t('ui.apply.apply')}
		</button>
	{/snippet}
</Modal>
