// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-tor: Tor onion router & Tor Hidden Services management (services/tor).

import { registerSveltePage } from '@nuci/app-kit';
import Page from './Page.svelte';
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
	id: 'tor',
	path: 'services/tor',
	title: 'Tor',
	titleKey: 'app.tor.nav',
	component: Page,
	css,
	messages,
});
