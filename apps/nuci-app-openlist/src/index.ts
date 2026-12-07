// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-openlist: OpenList (services/openlist).

import { registerSveltePage } from '@nuci/app-kit';
import Openlist from './Openlist.svelte';
import css from './app.css?inline';
import en from './en.json';

// Translations ship with the app (locales/<locale>.json); English is the source.
const locales = import.meta.glob<Record<string, string>>('./locales/*.json', {
	eager: true,
	import: 'default',
});
const messages: Record<string, Record<string, string>> = { en };
for (const [path, catalog] of Object.entries(locales))
	messages[path.replace(/^.*\/(.+)\.json$/, '$1')] = catalog;

registerSveltePage({
	id: 'openlist',
	path: 'services/openlist',
	title: 'OpenList',
	titleKey: 'openlist.nav',
	component: Openlist,
	css,
	messages,
});
