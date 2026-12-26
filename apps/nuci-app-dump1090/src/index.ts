// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-dump1090: ADS-B receiver (services/dump1090).

import { registerSveltePage } from '@nuci/app-kit';
import Dump1090 from './Dump1090.svelte';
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
	id: 'dump1090',
	path: 'services/dump1090',
	title: 'ADS-B receiver',
	titleKey: 'dump1090.nav',
	component: Dump1090,
	css,
	messages,
});
