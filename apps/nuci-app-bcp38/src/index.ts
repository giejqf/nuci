// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-bcp38: BCP38 (network/bcp38).

import { registerSveltePage } from '@nuci/app-kit';
import BCP38 from './BCP38.svelte';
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
	id: 'bcp38',
	path: 'network/bcp38',
	title: 'BCP38 filter',
	titleKey: 'bcp38.nav',
	component: BCP38,
	css,
	messages,
});
