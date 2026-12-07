// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-wifischedule: Wi-Fi Schedule (network/wifischedule).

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
	id: 'wifischedule',
	path: 'network/wifischedule',
	title: 'Wi-Fi Schedule',
	titleKey: 'app.wifischedule.nav',
	component: Page,
	css,
	messages,
});
