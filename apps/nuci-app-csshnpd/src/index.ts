// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-csshnpd: Csshnpd (network/csshnpd).

import { registerSveltePage } from '@nuci/app-kit';
import Csshnpd from './Csshnpd.svelte';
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
	id: 'csshnpd',
	path: 'network/csshnpd',
	title: 'NoPorts',
	titleKey: 'csshnpd.nav',
	component: Csshnpd,
	css,
	messages,
});
