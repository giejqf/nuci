// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-adblock-fast: Adblock Fast (services/adblock-fast).

import { registerSveltePage } from '@nuci/app-kit';
import AdblockFast from './AdblockFast.svelte';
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
	id: 'adblock-fast',
	path: 'services/adblock-fast',
	title: 'Adblock Fast',
	titleKey: 'adblock-fast.nav',
	component: AdblockFast,
	css,
	messages,
});
