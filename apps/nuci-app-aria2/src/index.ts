// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-aria2: Aria2 (services/aria2).

import { registerSveltePage } from '@nuci/app-kit';
import Aria2 from './Aria2.svelte';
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
	id: 'aria2',
	path: 'services/aria2',
	title: 'Aria2',
	titleKey: 'aria2.nav',
	component: Aria2,
	css,
	messages,
});
