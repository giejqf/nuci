// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-mwan3: Multi-WAN (network/mwan3).

import { registerSveltePage } from '@nuci/app-kit';
import Mwan3 from './Mwan3.svelte';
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
	id: 'mwan3',
	path: 'network/mwan3',
	title: 'Multi-WAN',
	titleKey: 'mwan3.nav',
	component: Mwan3,
	css,
	messages,
});
