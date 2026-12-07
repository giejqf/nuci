// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-rp-pppoe-server: Roaring Penguin PPPoE Server & Relay (services/rp-pppoe-server).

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
	id: 'rp-pppoe-server',
	path: 'services/rp-pppoe-server',
	title: 'RP PPPoE Server',
	titleKey: 'app.pppoe.nav',
	component: Page,
	css,
	messages,
});
