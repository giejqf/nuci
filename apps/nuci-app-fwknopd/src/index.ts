// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-fwknopd: Single packet authorization (services/fwknopd).

import { registerSveltePage } from '@nuci/app-kit';
import Fwknopd from './Fwknopd.svelte';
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
	id: 'fwknopd',
	path: 'services/fwknopd',
	title: 'Single packet authorization',
	titleKey: 'fwknopd.nav',
	component: Fwknopd,
	css,
	messages,
});
