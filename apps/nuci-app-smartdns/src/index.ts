// SPDX-License-Identifier: Apache-2.0
//
// nuci-app-smartdns: SmartDNS local DNS server (services/smartdns).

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
	id: 'smartdns',
	path: 'services/smartdns',
	title: 'SmartDNS',
	titleKey: 'app.smartdns.nav',
	component: Page,
	css,
	messages,
});
