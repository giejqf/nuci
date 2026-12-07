// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-radicale3: Radicale v3 CalDAV/CardDAV server (services/radicale3).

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
	id: 'radicale3',
	path: 'services/radicale3',
	title: 'Radicale3',
	titleKey: 'app.radicale3.nav',
	component: Page,
	css,
	messages,
});
