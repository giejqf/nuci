// SPDX-License-Identifier: Apache-2.0
//
// @nuci/ui — DaisyUI-styled, uci-aware components. Knows nothing about
// page-specific uci layouts (AGENTS.md §10.3).

export { default as Alert } from './Alert.svelte';
export { default as ApplyBar } from './ApplyBar.svelte';
export { applyStaged } from './apply';
export { errorText } from './errors';
export { default as Badge } from './Badge.svelte';
export { default as Button } from './Button.svelte';
export { default as ChangeList } from './ChangeList.svelte';
export { default as DataTable } from './DataTable.svelte';
export { default as DynamicList } from './DynamicList.svelte';
export { default as Field } from './Field.svelte';
export { default as Fields } from './Fields.svelte';
export { default as FileField } from './FileField.svelte';
export { default as Form } from './Form.svelte';
export { default as LineChart } from './charts/LineChart.svelte';
export { compact, niceTicks } from './charts/scale';
export type { Series } from './charts/types';
export { default as ListField } from './ListField.svelte';
export { default as Loading } from './Loading.svelte';
export { default as LogView } from './LogView.svelte';
export { default as Meter } from './Meter.svelte';
export { default as Modal } from './Modal.svelte';
export { default as Output } from './Output.svelte';
export { default as Page } from './Page.svelte';
export { poll } from './poll';
export { default as Section } from './Section.svelte';
export { default as SectionList } from './SectionList.svelte';
export { default as Select } from './Select.svelte';
export { default as ServiceControls } from './ServiceControls.svelte';
export { default as Stat } from './Stat.svelte';
export { default as StatTile } from './StatTile.svelte';
export { default as Tabs } from './Tabs.svelte';
export { default as TextArea } from './TextArea.svelte';
export { default as TextField } from './TextField.svelte';
export { default as ThemeToggle } from './ThemeToggle.svelte';
export { default as Toaster } from './Toaster.svelte';
export { default as Toggle } from './Toggle.svelte';
export { asList, asString, bindUci, type UciBinding } from './binding.svelte';
export {
	getNuciContext,
	hostStore,
	nuciContextMap,
	setNuciContext,
	tryNuciContext,
	type NuciContext,
} from './context';
export { FormState, forms, getFormContext, uid } from './form.svelte';
export * from './format';
export { applyTheme, theme, THEME_STORAGE_KEY } from './theme.svelte';
export type { ResolvedTheme, ThemePreference } from './theme.svelte';
export { toasts, type Toast, type ToastKind } from './toast.svelte';
export type { LogLine, SelectOption, ServiceAction } from './types';
export * as validators from './validators';
export type { Validator } from './validators';
export { default as ResizePanel } from './ResizePanel.svelte';
export { default as Rule } from './Rule.svelte';
export { default as ResizeHeader } from './ResizeHeader.svelte';
