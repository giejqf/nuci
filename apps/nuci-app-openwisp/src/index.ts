// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-openwisp: OpenWISP configuration agent (services/openwisp).

import { registerSveltePage } from '@nuci/app-kit';
import Openwisp from './Openwisp.svelte';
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
	id: 'openwisp',
	path: 'services/openwisp',
	title: 'OpenWISP',
	titleKey: 'openwisp.nav',
	component: Openwisp,
	css,
	messages,
});
