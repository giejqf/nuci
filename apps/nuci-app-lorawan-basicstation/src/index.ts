// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-lorawan-basicstation: LoRaWAN Basic Station (services/lorawan-basicstation).

import { registerSveltePage } from '@nuci/app-kit';
import Basicstation from './Basicstation.svelte';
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
	id: 'lorawan-basicstation',
	path: 'services/lorawan-basicstation',
	title: 'LoRaWAN Basic Station',
	titleKey: 'bst.nav',
	component: Basicstation,
	css,
	messages,
});
