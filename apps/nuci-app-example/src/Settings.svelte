<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
	Settings: `uci="config.section.option"` binds a field. Changes are staged
	and the host's "Save & Apply" writes them, with rollback. Fields are
	read-only for users who may not write, and never stage invalid text.
-->
<script lang="ts">
	import type { HostContext } from '@nuci/app-sdk';
	import { t } from '@nuci/i18n';
	import {
		DynamicList,
		Fields,
		FileField,
		ListField,
		Section,
		Select,
		TextArea,
		TextField,
		Toggle,
	} from '@nuci/ui';
	import { tag } from './validate';

	let { host }: { host: HostContext } = $props();
	let fileError = $state<string | null>(null);

	async function readNotes(files: File[]) {
		const file = files[0];
		if (!file) return;
		fileError = file.size > 4096 ? t('example.notes_size') : null;
		// Fields without `uci` bind to a value; staging it is one call.
		if (!fileError) host.uci.set('nuci_example', 'settings', 'notes', await file.text());
	}
</script>

<Section title={t('example.general')} description={t('example.general_help')}>
	<Fields>
		<TextField
			label={t('example.name')}
			uci="nuci_example.settings.name"
			maxlength={64}
			testid="example-name"
		/>
		<Toggle
			label={t('example.enabled')}
			uci="nuci_example.settings.enabled"
			testid="example-enabled"
		/>
		<Select
			label={t('example.colour')}
			uci="nuci_example.settings.colour"
			default="blue"
			options={['blue', 'green', 'red'].map((value) => ({
				value,
				label: t(`example.colours.${value}`),
			}))}
			testid="example-colour"
		/>
		<TextField
			label={t('example.password')}
			description={t('example.password_help')}
			uci="nuci_example.settings.password"
			type="password"
			autocomplete="new-password"
			testid="example-password"
		/>
		<ListField
			label={t('example.days')}
			uci="nuci_example.settings.days"
			options={['mon', 'wed', 'fri'].map((value) => ({
				value,
				label: t(`example.weekdays.${value}`),
			}))}
		/>
		<DynamicList
			label={t('example.tags')}
			uci="nuci_example.settings.tags"
			placeholder="floor-2"
			validate={tag}
			testid="example-tags"
		/>
	</Fields>
</Section>

<Section title={t('example.notes')}>
	<TextArea
		label={t('example.text')}
		uci="nuci_example.settings.notes"
		rows={4}
		maxlength={4096}
		testid="example-notes"
	/>
	<FileField
		label={t('example.notes_file')}
		accept="text/plain"
		error={fileError}
		disabled={!host.uci.canWrite('nuci_example')}
		onfiles={(files) => void readNotes(files)}
		testid="example-notes-file"
	/>
</Section>
