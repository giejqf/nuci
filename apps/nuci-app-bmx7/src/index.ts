// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-bmx7: BMX7 (network/bmx7).

import { registerSveltePage } from '@nuci/app-kit';
import BMX7 from './BMX7.svelte';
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
	id: 'bmx7',
	path: 'network/bmx7',
	title: 'BMX7',
	titleKey: 'bmx7.nav',
	component: BMX7,
	css,
	messages,
});
