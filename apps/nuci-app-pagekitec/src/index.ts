// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-pagekitec: PageKite tunnel client (services/pagekitec).

import { registerSveltePage } from '@nuci/app-kit';
import Pagekitec from './Pagekitec.svelte';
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
	id: 'pagekitec',
	path: 'services/pagekitec',
	title: 'PageKite',
	titleKey: 'pagekitec.nav',
	component: Pagekitec,
	css,
	messages,
});
