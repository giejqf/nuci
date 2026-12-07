// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-antiblock: AntiBlock (network/antiblock).

import { registerSveltePage } from '@nuci/app-kit';
import Antiblock from './Antiblock.svelte';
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
	id: 'antiblock',
	path: 'network/antiblock',
	title: 'AntiBlock',
	titleKey: 'antiblock.nav',
	component: Antiblock,
	css,
	messages,
});
