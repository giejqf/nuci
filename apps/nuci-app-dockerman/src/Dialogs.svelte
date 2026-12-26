<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The operation dialog and the terminal. Loaded with their first use. -->
<script lang="ts">
	import type { dockerApi, Resource, Status } from './api';
	import Console from './Console.svelte';
	import type { Jobs } from './jobs.svelte';
	import OperationDialog from './OperationDialog.svelte';
	import type { Model, Operation } from './operations';

	interface Props {
		api: ReturnType<typeof dockerApi>;
		jobs: Jobs;
		inventory: Status | null;
		ondone: () => void;
	}
	let { api, jobs, inventory, ondone }: Props = $props();

	let dialog = $state<OperationDialog>();
	let terminal = $state<Console>();

	export function show(op: Operation, row: Resource | null = null, preset?: Model): void {
		dialog?.show(op, row, preset);
	}
	export function start(row: Resource, command: string[], user: string): void {
		void terminal?.start(row, command, user);
	}
</script>

<OperationDialog bind:this={dialog} {jobs} {inventory} {ondone} onconsole={start} />
<Console bind:this={terminal} {api} />
