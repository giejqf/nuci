// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-ser2net: ser2net serial-to-network proxy (services/ser2net).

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
	id: 'ser2net',
	path: 'services/ser2net',
	title: 'ser2net',
	titleKey: 'app.ser2net.nav',
	component: Page,
	css,
	messages,
});
