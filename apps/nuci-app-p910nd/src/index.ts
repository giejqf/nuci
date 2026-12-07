// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-p910nd: p910nd printer server (services/p910nd).

import { registerSveltePage } from '@nuci/app-kit';
import P910nd from './P910nd.svelte';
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
	id: 'p910nd',
	path: 'services/p910nd',
	title: 'p910nd Printer Server',
	titleKey: 'p910nd.nav',
	component: P910nd,
	css,
	messages,
});
