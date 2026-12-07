// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-olsr: OLSR mesh routing (network/olsr).

import { registerSveltePage } from '@nuci/app-kit';
import Olsr from './Olsr.svelte';
import css from './app.css?inline';
import en from './en.json';

const locales = import.meta.glob<Record<string, string>>('./locales/*.json', {
	eager: true,
	import: 'default',
});
const messages: Record<string, Record<string, string>> = { en };
for (const [path, catalog] of Object.entries(locales))
	messages[path.replace(/^.*\/(.+)\.json$/, '$1')] = catalog;

registerSveltePage({
	id: 'olsr',
	path: 'network/olsr',
	title: 'OLSR',
	titleKey: 'olsr.nav',
	component: Olsr,
	css,
	messages,
});
