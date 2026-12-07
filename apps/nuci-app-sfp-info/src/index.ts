// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-sfp-info: SFP/QSFP Optical Transceiver Diagnostics (status/sfp-info).

import { registerSveltePage } from '@nuci/app-kit';
import Page from './Page.svelte';
import css from './app.css?inline';
import en from './en.json';

const locales = import.meta.glob<Record<string, string>>('./locales/*.json', {
	eager: true,
	import: 'default',
});
const messages: Record<string, Record<string, string>> = { en };
for (const [path, catalog] of Object.entries(locales))
	messages[path.replace(/^.*\/(.+)\.json$/, '$1')] = catalog;

registerSveltePage({
	id: 'sfp-info',
	path: 'status/sfp-info',
	title: 'SFP Diagnostics',
	titleKey: 'app.sfp.nav',
	component: Page,
	css,
	messages,
});
